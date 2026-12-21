import React, { useEffect, useRef, useState } from "react";
import { invoke } from "@forge/bridge";

interface Defect {
  kind: string;
  severity: string;
  confidence: string;
  message: string;
  rect: { x: number; y: number; width: number; height: number } | null;
  targetSelector: string;
  blockerSelector: string;
  overlapAreaPx: number;
}

interface FilmFrame {
  step: number;
  label: string;
  tsMs: number;
  imageDataUrl: string;
}

interface ReproReport {
  status: string;
  verdict?: string;
  scenarioId?: string | null;
  mode?: string;
  targetUrl?: string;
  httpStatus?: number;
  reason?: string;
  error?: string;
  viewport?: { width: number; height: number };
  actionNote?: string;
  elapsedMs?: number;
  imageDataUrl?: string;
  partialScreenshot?: string | null;
  defects?: Defect[];
  filmstrip?: FilmFrame[];
  playwrightSpec?: string;
}

interface DualResult {
  scenario: { id: string; title: string; summary: string; viewport: { width: number; height: number } };
  broken: ReproReport;
  fixed: ReproReport;
}

interface RelatedItem {
  id: string;
  key?: string;
  title: string;
  status: string;
  kind: string;
}

interface TwgContext {
  source: string;
  summary: string;
  projectKey?: string;
  confluenceSpaceKey?: string;
  teams: string[];
  jiraItems: RelatedItem[];
  confluencePages: RelatedItem[];
}

type BottomTab = "steps" | "spec" | "logs" | "selftest";

const SCENARIOS = [
  { id: "checkout", label: "Checkout mobile" },
  { id: "pricing", label: "Pricing desktop" },
  { id: "settings", label: "Settings overlay" },
] as const;

const SCENARIO_SLIDER: Record<string, number> = {
  checkout: 62,
  pricing: 56,
  settings: 60,
};

const SCENARIO_META: Record<string, { key: string; summary: string; twgSummary: string }> = {
  checkout: {
    key: "DEV-21",
    summary: "Mobile checkout promo overlaps CTA",
    twgSummary: "Checkout regression linked to release sprint and mobile QA spec.",
  },
  pricing: {
    key: "DEV-24",
    summary: "Pricing overflow and broken badge image",
    twgSummary: "Pricing layout bug tied to desktop grid update and badge CDN migration.",
  },
  settings: {
    key: "DEV-27",
    summary: "Maintenance toast blocks Save changes",
    twgSummary: "Settings z-index clash linked to notification banner rollout.",
  },
};

function fmtSec(ms?: number): string {
  if (!ms || !Number.isFinite(ms)) return "0.00s";
  return `${(ms / 1000).toFixed(2)}s`;
}

function humanTitle(d: Defect): string {
  switch (d.kind) {
    case "INTERACTIVE_OVERLAP":
      return "Button blocked by overlay";
    case "HORIZONTAL_OVERFLOW":
      return "Page scrolls sideways";
    case "BROKEN_IMAGE":
      return "Image failed to load";
    case "HTTP_ERROR":
      return "Request failed";
    case "CONSOLE_ERROR":
      return "Console error";
    default:
      return "Layout issue detected";
  }
}

function humanSeverity(d: Defect): { label: string; cls: "block" | "high" | "med" } {
  if (d.kind === "INTERACTIVE_OVERLAP") return { label: "Blocks action", cls: "block" };
  if (d.kind === "HTTP_ERROR") {
    const st = d.message.match(/HTTP (\d+)/);
    const code = st ? Number(st[1]) : 500;
    if (code >= 500) return { label: "Critical", cls: "block" };
    return { label: "Medium", cls: "med" };
  }
  if (d.severity === "CRITICAL") return { label: "Critical", cls: "block" };
  if (d.kind === "HORIZONTAL_OVERFLOW") return { label: "High", cls: "high" };
  if (d.kind === "CONSOLE_ERROR") return { label: "Medium", cls: "med" };
  return { label: "Medium", cls: "med" };
}

function humanConsequence(d: Defect): string {
  if (d.kind === "INTERACTIVE_OVERLAP") {
    return `Clicks on ${d.targetSelector} are intercepted by ${d.blockerSelector}.`;
  }
  if (d.kind === "HORIZONTAL_OVERFLOW") {
    const m = d.message.match(/by (\d+px)/);
    return m ? `Content pushes ${m[1]} past the right edge of the viewport.` : "Content extends beyond the viewport width.";
  }
  if (d.kind === "BROKEN_IMAGE") {
    return `Asset ${d.targetSelector} rendered with zero width after loading failed.`;
  }
  if (d.kind === "HTTP_ERROR") {
    const cleaned = d.message.replace(/^([A-Z]+)\s+https?:\/\/[^/]+/, "$1 ");
    return cleaned.trim();
  }
  return d.message.replace(/^PAGEERROR:\s*/i, "Uncaught exception: ");
}

function deduplicateDefects(list: Defect[]): Defect[] {
  const hasHttp500 = list.some((d) => d.kind === "HTTP_ERROR" && /HTTP 5\d\d/.test(d.message));
  const hasHttp404 = list.some((d) => d.kind === "HTTP_ERROR" && /HTTP 404/.test(d.message));
  const hasBrokenImg = list.some((d) => d.kind === "BROKEN_IMAGE");
  const seen = new Set<string>();
  return list.filter((d) => {
    if (d.kind === "CONSOLE_ERROR") {
      if (hasHttp500 && /status of 5\d\d/i.test(d.message)) return false;
      if (hasHttp404 && /status of 404/i.test(d.message)) return false;
      if (/Checkout API failed: 500/i.test(d.message) && hasHttp500) return false;
    }
    if (d.kind === "HTTP_ERROR" && hasBrokenImg && /missing-badge|HTTP 404/i.test(d.message)) {
      return false;
    }
    const key = `${d.kind}|${d.targetSelector}|${d.message.slice(0, 60)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function humanDetail(d: Defect): string {
  if (d.kind === "INTERACTIVE_OVERLAP") {
    const area = d.overlapAreaPx.toLocaleString("en-US");
    return `${d.targetSelector} covered by ${d.blockerSelector} (${area} px²). Confirmed across 3 click points.`;
  }
  return d.message;
}

export function App() {
  const [scenarioId, setScenarioId] = useState<string>("checkout");
  const [dual, setDual] = useState<DualResult | null>(null);
  const [customReport, setCustomReport] = useState<ReproReport | null>(null);
  const [twg, setTwg] = useState<TwgContext | null>(null);
  const [issueKey, setIssueKey] = useState<string>("DEV-21");
  const [issueSummary, setIssueSummary] = useState<string>("Mobile checkout promo overlaps CTA");
  const [customUrl, setCustomUrl] = useState<string>("https://demo.reprotape.prince.sh/checkout-broken");
  const [urlOpen, setUrlOpen] = useState<boolean>(false);
  const [slider, setSlider] = useState<number>(62);
  const [activeFrameIdx, setActiveFrameIdx] = useState<number>(2);
  const [selectedDefectIdx, setSelectedDefectIdx] = useState<number>(0);
  const [bottomTab, setBottomTab] = useState<BottomTab>("steps");
  const [relatedOpen, setRelatedOpen] = useState<boolean>(true);
  const [busy, setBusy] = useState<boolean>(false);
  const [viewState, setViewState] = useState<"dual" | "fixed" | "custom">("dual");
  const [selfTest, setSelfTest] = useState<any>(null);
  const [statusMsg, setStatusMsg] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [copied, setCopied] = useState<boolean>(false);
  const [dragging, setDragging] = useState<boolean>(false);
  const [compareMode, setCompareMode] = useState<"side" | "curtain">("side");
  const frameRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let cancel = false;
    (async () => {
      setBusy(true);
      try {
        const res: any = await invoke("bootstrap", {});
        if (cancel) return;
        const sc = res.inferredScenario || "checkout";
        setScenarioId(sc);
        setSlider(SCENARIO_SLIDER[sc] ?? 62);
        setDual(res.dual);
        setTwg(res.twgContext);
        if (res.issueKey) setIssueKey(res.issueKey);
        if (res.issueSummary) setIssueSummary(res.issueSummary);
        if (res.detectedUrl) setCustomUrl(res.detectedUrl);
      } catch (err: any) {
        if (!cancel) setErrorMsg(err?.message || String(err));
      } finally {
        if (!cancel) setBusy(false);
      }
    })();
    return () => {
      cancel = true;
    };
  }, []);

  const updateSliderFromClientX = (clientX: number) => {
    const el = frameRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pct = Math.max(4, Math.min(96, ((clientX - rect.left) / rect.width) * 100));
    setSlider(pct);
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDragging(true);
    updateSliderFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragging) return;
    updateSliderFromClientX(e.clientX);
  };

  const handlePointerUp = () => {
    setDragging(false);
  };

  const switchScenario = async (nextId: string) => {
    setBusy(true);
    setErrorMsg("");
    setStatusMsg("");
    setScenarioId(nextId);
    setSlider(SCENARIO_SLIDER[nextId] ?? 56);
    setViewState("dual");
    setCustomReport(null);
    setSelectedDefectIdx(0);
    setActiveFrameIdx(2);
    setBottomTab("steps");
    try {
      const res: any = await invoke("runScenario", { scenarioId: nextId });
      setDual(res.dual);
      setTwg(res.twgContext);
      const scMeta = SCENARIO_META[nextId];
      if (scMeta) {
        setIssueKey(scMeta.key);
        setIssueSummary(scMeta.summary);
      }
      setCustomUrl(`https://demo.reprotape.prince.sh/${nextId}-broken`);
    } catch (err: any) {
      setErrorMsg(err?.message || String(err));
    } finally {
      setBusy(false);
    }
  };

  const runCapture = async (mode: "broken" | "fixed", urlOverride?: string) => {
    setBusy(true);
    setErrorMsg("");
    setStatusMsg("");
    setUrlOpen(false);
    try {
      const res: ReproReport = await invoke("runRepro", {
        scenarioId,
        mode,
        customUrl: urlOverride,
      });
      if (urlOverride) {
        setCustomReport(res);
        setViewState("custom");
      } else if (mode === "fixed") {
        setViewState("fixed");
        setSlider(0);
        setCustomUrl(`https://demo.reprotape.prince.sh/${scenarioId}-fixed`);
        if (dual) setDual({ ...dual, fixed: res });
      } else {
        setViewState("dual");
        setSlider(SCENARIO_SLIDER[scenarioId] ?? 56);
        setCustomUrl(`https://demo.reprotape.prince.sh/${scenarioId}-broken`);
        if (dual) setDual({ ...dual, broken: res });
      }
      setSelectedDefectIdx(0);
    } catch (err: any) {
      setErrorMsg(err?.message || String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSelfTest = async () => {
    setBusy(true);
    setErrorMsg("");
    try {
      const res = await invoke("runSelfTest", {});
      setSelfTest(res);
      setBottomTab("selftest");
      setStatusMsg(`Self-test passed ${(res as any).passed}/${(res as any).total}`);
    } catch (err: any) {
      setErrorMsg(err?.message || String(err));
    } finally {
      setBusy(false);
    }
  };

  const handlePostComment = async () => {
    const active = viewState === "custom" ? customReport : viewState === "fixed" ? dual?.fixed : dual?.broken;
    if (!active) return;
    setBusy(true);
    setErrorMsg("");
    try {
      const res: any = await invoke("postProofComment", {
        issueKey,
        verdict: active.verdict || active.status,
        targetUrl: active.targetUrl || customUrl,
        elapsedMs: active.elapsedMs || 0,
        defectCount: active.defects?.length ?? 0,
        topDefect: active.defects?.[0] ? humanTitle(active.defects[0]) : "Fix verified clean",
      });
      setStatusMsg(res.ok ? `Proof added to ${res.issueKey}` : res.message);
    } catch (err: any) {
      setErrorMsg(err?.message || String(err));
    } finally {
      setBusy(false);
    }
  };

  const copySpec = async (spec?: string) => {
    if (!spec) return;
    try {
      await navigator.clipboard.writeText(spec);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setStatusMsg("Select and copy the test code.");
    }
  };

  const activeReport: ReproReport | null =
    viewState === "custom" ? customReport : viewState === "fixed" ? dual?.fixed ?? null : dual?.broken ?? null;
  const brokenReport = viewState === "custom" ? customReport : dual?.broken ?? null;
  const fixedReport = dual?.fixed ?? null;
  const vp = activeReport?.viewport || dual?.scenario.viewport || { width: 390, height: 680 };
  const isMobile = vp.width < 600;
  const defects = deduplicateDefects(activeReport?.defects || []);
  const boxedDefects = defects
    .map((d, idx) => ({ d, idx }))
    .filter(({ d }) => d.kind !== "HORIZONTAL_OVERFLOW" && d.rect && d.rect.width > 0 && d.rect.height > 0);
  const overflowDefect = defects.find((d) => d.kind === "HORIZONTAL_OVERFLOW");
  const overflowMatch = overflowDefect?.message.match(/by (\d+)px \((\d+)px vs (\d+)px\)/);
  const overflowPx = overflowMatch ? Number(overflowMatch[1]) : 0;
  const contentPx = overflowMatch ? Number(overflowMatch[2]) : vp.width;
  const filmstrip = activeReport?.filmstrip || [];
  const activeFrameImg =
    filmstrip[activeFrameIdx]?.imageDataUrl || activeReport?.imageDataUrl || brokenReport?.imageDataUrl;
  const logItems = defects.filter((d) => d.kind === "HTTP_ERROR" || d.kind === "CONSOLE_ERROR");

  const isClean = activeReport?.status === "OK" && activeReport.verdict === "VERIFIED_CLEAN";
  const statusPillText = busy
    ? "Running Chromium..."
    : !activeReport
      ? "Initializing"
      : activeReport.status !== "OK"
        ? "Capture blocked"
        : isClean
          ? `Fix verified in ${fmtSec(activeReport.elapsedMs)}`
          : `Bug reproduced in ${fmtSec(activeReport.elapsedMs)}`;

  const statusPillCls = !activeReport || activeReport.status !== "OK" ? "warn" : isClean ? "clean" : "broken";

  return (
    <div className="shell">
      {/* 48px Header */}
      <header className="header">
        <div className="header-left">
          <span className="brand-mark" aria-hidden="true" />
          <span className="brand-name">ReproTape</span>
          <span className="hdr-divider" aria-hidden="true" />
          <span className="issue-title">
            <span className="issue-key">{issueKey}</span>
            {issueSummary}
          </span>
          <span className={`status-pill ${statusPillCls}`}>{statusPillText}</span>
        </div>

        <div className="segmented" role="tablist" aria-label="Demo scenario">
          {SCENARIOS.map((sc) => (
            <button
              key={sc.id}
              type="button"
              role="tab"
              aria-selected={scenarioId === sc.id && viewState !== "custom"}
              disabled={busy}
              className={`seg-btn ${scenarioId === sc.id && viewState !== "custom" ? "active" : ""}`}
              onClick={() => switchScenario(sc.id)}
            >
              {sc.label}
            </button>
          ))}
        </div>
      </header>

      {/* 40px Proof Bar */}
      <div className="proof-bar">
        <div className="steps-seq">
          <span className={`step-node ${dual ? "done" : "active"}`}>
            <span className="step-badge">{dual ? "✓" : "1"}</span>
            Reproduce
          </span>
          <span className={`step-node ${isClean ? "done" : dual ? "active" : ""}`}>
            <span className="step-badge">{isClean ? "✓" : "2"}</span>
            Verify fix
          </span>
          <span className={`step-node ${selfTest?.ok ? "done" : ""}`}>
            <span className="step-badge">{selfTest?.ok ? "✓" : "3"}</span>
            Self-test
          </span>
          {statusMsg ? <span className="bar-msg">{statusMsg}</span> : null}
        </div>

        <div className="proof-actions">
          <button
            type="button"
            className="btn ghost"
            disabled={busy}
            onClick={() => setUrlOpen((o) => !o)}
          >
            Capture URL
          </button>
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={handleSelfTest}
          >
            Run self-test
          </button>
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => runCapture("broken")}
          >
            Reproduce
          </button>
          <button
            type="button"
            className={`btn ${isClean ? "" : "primary"}`}
            disabled={busy}
            onClick={() => runCapture("fixed")}
          >
            Verify fix
          </button>
        </div>

        {urlOpen ? (
          <div className="url-popover" role="dialog" aria-label="Capture custom HTTPS URL">
            <div className="url-popover-label">Capture public HTTPS URL</div>
            <div className="url-popover-row">
              <input
                className="url-input"
                value={customUrl}
                onChange={(e) => setCustomUrl(e.target.value)}
                placeholder="https://staging.yourapp.com"
              />
              <button
                type="button"
                className="btn primary"
                disabled={busy || !customUrl.trim()}
                onClick={() => runCapture("broken", customUrl.trim())}
              >
                Capture
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {/* Main 768px Row */}
      <div className="main-row">
        <div className="left-col">
          {/* Hero Visual Diff Stage */}
          <section className="stage" aria-label="Visual comparison stage">
            {errorMsg ? <div className="stage-error">{errorMsg}</div> : null}

            {!dual && !customReport ? (
              <div className="stage-empty">Launching headless Chromium capture on reprotape.prince.sh...</div>
            ) : activeReport?.status !== "OK" ? (
              <div style={{ maxWidth: 440, textAlign: "center" }}>
                <div className="status-pill warn" style={{ marginBottom: 8 }}>Capture blocked</div>
                <p style={{ margin: "0 0 10px", color: "var(--ink-secondary)" }}>
                  {activeReport?.reason || activeReport?.error}
                </p>
                {activeReport?.partialScreenshot ? (
                  <img
                    src={activeReport.partialScreenshot}
                    alt="Partial capture"
                    style={{ maxWidth: "100%", borderRadius: 6, border: "1px solid var(--border-strong)" }}
                  />
                ) : null}
              </div>
            ) : (
              <div className="specimen-wrap">
                {viewState === "dual" ? (
                  <div className="specimen-caption-bar">
                    <span className="cap-tag left">Broken build</span>
                    <div className="mode-toggle" role="tablist" aria-label="Comparison mode">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={compareMode === "side"}
                        className={`mode-btn ${compareMode === "side" ? "active" : ""}`}
                        onClick={() => setCompareMode("side")}
                      >
                        Side by side
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={compareMode === "curtain"}
                        className={`mode-btn ${compareMode === "curtain" ? "active" : ""}`}
                        onClick={() => setCompareMode("curtain")}
                      >
                        Curtain slider
                      </button>
                    </div>
                    <span className="cap-tag right">Fixed build</span>
                  </div>
                ) : null}

                {viewState === "dual" && compareMode === "side" ? (
                  <div className={`side-grid ${isMobile ? "mobile" : "desktop"}`}>
                    <div className={`specimen-frame side-card ${isMobile ? "mobile-side" : "desktop-side"}`}>
                      {brokenReport?.imageDataUrl ? (
                        <img className="specimen-img" src={brokenReport.imageDataUrl} alt="Broken build" />
                      ) : null}
                      {boxedDefects.map(({ d, idx }) => {
                        const r = d.rect!;
                        const left = (r.x / vp.width) * 100;
                        const top = (r.y / vp.height) * 100;
                        const width = (r.width / vp.width) * 100;
                        const height = (r.height / vp.height) * 100;
                        const pinBelow = top < 6;
                        return (
                          <div
                            key={idx}
                            className={`defect-outline ${selectedDefectIdx === idx ? "selected" : ""}`}
                            style={{ left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` }}
                            onClick={() => setSelectedDefectIdx(idx)}
                            title={humanTitle(d)}
                          >
                            <span className={`pin-badge ${pinBelow ? "below-pin" : ""}`}>
                              {idx + 1}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                    <div className={`specimen-frame side-card ${isMobile ? "mobile-side" : "desktop-side"}`}>
                      {fixedReport?.imageDataUrl ? (
                        <img className="specimen-img" src={fixedReport.imageDataUrl} alt="Fixed build" />
                      ) : null}
                    </div>
                  </div>
                ) : (
                  <div
                    ref={frameRef}
                    className={`specimen-frame ${isMobile ? "mobile" : "desktop"}`}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onPointerCancel={handlePointerUp}
                  >
                    {/* Fixed clean base layer */}
                    {viewState === "dual" && fixedReport?.imageDataUrl ? (
                      <img className="specimen-img" src={fixedReport.imageDataUrl} alt="Fixed build" />
                    ) : (
                      <img className="specimen-img" src={activeFrameImg} alt="Captured build" />
                    )}

                    {/* Broken overlay clipped by curtain slider */}
                    {viewState === "dual" && brokenReport?.imageDataUrl ? (
                      <div
                        className="curtain-overlay"
                        style={{ clipPath: `inset(0 ${100 - slider}% 0 0)` }}
                      >
                        <img className="specimen-img" src={brokenReport.imageDataUrl} alt="Broken build" />
                        {boxedDefects.map(({ d, idx }) => {
                          const r = d.rect!;
                          const left = (r.x / vp.width) * 100;
                          const top = (r.y / vp.height) * 100;
                          const width = (r.width / vp.width) * 100;
                          const height = (r.height / vp.height) * 100;
                          const pinBelow = top < 6;
                          return (
                            <div
                              key={idx}
                              className={`defect-outline ${selectedDefectIdx === idx ? "selected" : ""}`}
                              style={{ left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` }}
                              onClick={() => setSelectedDefectIdx(idx)}
                              title={humanTitle(d)}
                            >
                              <span className={`pin-badge ${pinBelow ? "below-pin" : ""}`}>
                                {idx + 1}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    ) : null}

                    {viewState === "dual" ? (
                      <div
                        className="curtain-line"
                        style={{ left: `${slider}%` }}
                        role="slider"
                        tabIndex={0}
                        aria-label="Drag to compare broken and fixed builds"
                        aria-valuemin={4}
                        aria-valuemax={96}
                        aria-valuenow={Math.round(slider)}
                        onPointerDown={handlePointerDown}
                        onKeyDown={(e) => {
                          if (e.key === "ArrowLeft") setSlider((v) => Math.max(4, v - 4));
                          if (e.key === "ArrowRight") setSlider((v) => Math.min(96, v + 4));
                        }}
                      >
                        <div className="curtain-handle" title="Drag to compare">↔</div>
                      </div>
                    ) : null}
                  </div>
                )}

                {viewState === "dual" && overflowDefect && overflowPx > 0 ? (
                  <div className="overflow-ruler">
                    <span>Content {contentPx}px</span>
                    <div className="overflow-ruler-bar" aria-hidden="true">
                      <div
                        className="overflow-ruler-vp"
                        style={{ width: `${(vp.width / contentPx) * 100}%` }}
                      />
                      <div
                        className="overflow-ruler-extra"
                        style={{ width: `${(overflowPx / contentPx) * 100}%` }}
                      />
                    </div>
                    <span>Viewport {vp.width}px</span>
                    <span style={{ color: "var(--red)", fontWeight: 700 }}>Overflow +{overflowPx}px</span>
                  </div>
                ) : null}
              </div>
            )}
          </section>

          {/* 152px Tabbed Bottom Strip */}
          <section className="bottom-strip" aria-label="Capture evidence">
            <div className="strip-tabs">
              <div className="strip-tab-list" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={bottomTab === "steps"}
                  className={`strip-tab ${bottomTab === "steps" ? "active" : ""}`}
                  onClick={() => setBottomTab("steps")}
                >
                  Steps
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={bottomTab === "spec"}
                  className={`strip-tab ${bottomTab === "spec" ? "active" : ""}`}
                  onClick={() => setBottomTab("spec")}
                >
                  Playwright test
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={bottomTab === "logs"}
                  className={`strip-tab ${bottomTab === "logs" ? "active" : ""}`}
                  onClick={() => setBottomTab("logs")}
                >
                  Network &amp; console ({logItems.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={bottomTab === "selftest"}
                  className={`strip-tab ${bottomTab === "selftest" ? "active" : ""}`}
                  onClick={() => setBottomTab("selftest")}
                >
                  Self-test{selfTest ? ` (${selfTest.passed}/${selfTest.total})` : ""}
                </button>
              </div>
              {bottomTab === "spec" && activeReport?.playwrightSpec ? (
                <button
                  type="button"
                  className="btn"
                  style={{ height: 24, padding: "0 9px", fontSize: 11.5 }}
                  onClick={() => copySpec(activeReport.playwrightSpec)}
                >
                  {copied ? "Copied" : "Copy"}
                </button>
              ) : (
                <span className="mono tabular" style={{ fontSize: 11, color: "var(--ink-muted)" }}>
                  {vp.width}×{vp.height}
                </span>
              )}
            </div>

            <div className="strip-body">
              {bottomTab === "steps" ? (
                <div className="filmstrip">
                  {filmstrip.map((fr, idx) => (
                    <button
                      key={fr.step}
                      type="button"
                      className={`frame-card ${activeFrameIdx === idx ? "active" : ""}`}
                      onClick={() => {
                        setActiveFrameIdx(idx);
                        if (viewState === "dual" && idx !== 2) setViewState("fixed");
                      }}
                    >
                      <img
                        className={`frame-thumb ${isMobile ? "mobile" : ""}`}
                        src={fr.imageDataUrl}
                        alt={fr.label}
                      />
                      <div className="frame-info">
                        <div className="frame-step">{fr.step}. {fr.label}</div>
                        <div className="frame-time">{fmtSec(fr.tsMs)}</div>
                      </div>
                    </button>
                  ))}
                </div>
              ) : null}

              {bottomTab === "spec" ? (
                <pre className="code-pane">
                  {activeReport?.playwrightSpec || "// Run a capture to generate a Playwright regression test."}
                </pre>
              ) : null}

              {bottomTab === "logs" ? (
                logItems.length === 0 ? (
                  <div style={{ color: "var(--green)", fontSize: 12.5, paddingTop: 18 }}>
                    Zero failed HTTP requests and zero console errors recorded.
                  </div>
                ) : (
                  <table className="log-table">
                    <tbody>
                      {logItems.map((item, idx) => (
                        <tr key={idx}>
                          <td style={{ width: 130, fontWeight: 600, color: item.kind === "HTTP_ERROR" ? "var(--red)" : "var(--amber)" }}>
                            {humanTitle(item)}
                          </td>
                          <td className="mono" style={{ fontSize: 11.5, color: "var(--ink)" }}>
                            {item.message}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )
              ) : null}

              {bottomTab === "selftest" ? (
                selfTest?.checks ? (
                  <div className="selftest-grid">
                    {selfTest.checks.map((c: any) => (
                      <div key={c.id} className="selftest-card">
                        <div className="selftest-label">{c.label}</div>
                        <div className={`selftest-res ${c.ok ? "pass" : "fail"}`}>
                          {c.ok ? `Pass · ${c.ms === 0 ? "<1" : c.ms} ms` : "Fail"}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div style={{ color: "var(--ink-muted)", fontSize: 12.5, paddingTop: 18 }}>
                    Click &ldquo;Run self-test&rdquo; above to verify warm Chrome readiness, SSRF protection, and both oracles.
                  </div>
                )
              ) : null}
            </div>
          </section>
        </div>

        {/* 376px Right Inspector Rail */}
        <aside className="rail" aria-label="Findings inspector">
          <div className="rail-header">
            <span className="rail-title">Findings</span>
            <span className="count-chip">{defects.length}</span>
          </div>

          <div className="rail-scroll">
            {defects.length === 0 ? (
              <div className="clean-state">
                <strong>No defects detected</strong>
                Zero interactive overlaps, zero failed requests, and zero console errors on this build.
              </div>
            ) : (
              defects.map((d, idx) => {
                const sev = humanSeverity(d);
                const selected = selectedDefectIdx === idx;
                const hasPin = d.kind !== "HORIZONTAL_OVERFLOW" && d.rect && d.rect.width > 0;
                return (
                  <div
                    key={idx}
                    className={`finding-row sev-${sev.cls} ${selected ? "selected" : ""}`}
                    onClick={() => setSelectedDefectIdx(idx)}
                  >
                    <div className="finding-top">
                      <div className="finding-title-wrap">
                        <span className={`finding-num ${hasPin ? "" : "muted"}`}>{idx + 1}</span>
                        <span className="finding-name">{humanTitle(d)}</span>
                      </div>
                      <span className={`sev-tag ${sev.cls}`}>{sev.label}</span>
                    </div>
                    <p className="finding-desc">{humanConsequence(d)}</p>
                    {selected ? (
                      <div className="finding-tech">{humanDetail(d)}</div>
                    ) : null}
                  </div>
                );
              })
            )}
          </div>

          {/* Collapsible Related work accordion */}
          <button
            type="button"
            className="accordion-head"
            aria-expanded={relatedOpen}
            onClick={() => setRelatedOpen((o) => !o)}
          >
            <span>Related work ({(twg?.jiraItems?.length || 0) + (twg?.confluencePages?.length || 0)})</span>
            <span style={{ color: "var(--ink-muted)" }}>{relatedOpen ? "Hide" : "Show"}</span>
          </button>
          {relatedOpen ? (
            <div className="accordion-body">
              <div style={{ fontSize: 11.5, color: "var(--ink-muted)", marginBottom: 6 }}>
                {SCENARIO_META[scenarioId]?.twgSummary || twg?.summary}
              </div>
              {(twg?.jiraItems || []).slice(0, 4).map((it) => (
                <div key={it.id} className="rel-row">
                  <span className="rel-key">{it.key}</span>
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{it.title}</span>
                </div>
              ))}
              {(twg?.confluencePages || []).slice(0, 3).map((pg) => (
                <div key={pg.id} className="rel-row">
                  <span className="rel-key" style={{ color: "var(--ink-muted)" }}>Doc</span>
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{pg.title}</span>
                </div>
              ))}
            </div>
          ) : null}

          <div className="rail-footer">
            <button
              type="button"
              className={`btn full ${isClean ? "primary" : ""}`}
              disabled={busy || !activeReport}
              onClick={handlePostComment}
            >
              Add proof to {issueKey}
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}

export default App;
