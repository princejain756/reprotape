import React, { useEffect, useState } from "react";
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

const SCENARIOS = [
  { id: "checkout", label: "Checkout Mobile" },
  { id: "pricing", label: "Pricing Desktop" },
  { id: "settings", label: "Settings Overlay" },
] as const;

const SCENARIO_SLIDER: Record<string, number> = {
  checkout: 62,
  pricing: 52,
  settings: 56,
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
    twgSummary: "Pricing layout bug tied to desktop grid update and asset CDN migration.",
  },
  settings: {
    key: "DEV-27",
    summary: "Maintenance toast blocks Save Changes",
    twgSummary: "Settings z-index clash linked to notification banner rollout.",
  },
};

export function App() {
  const [scenarioId, setScenarioId] = useState<string>("checkout");
  const [dual, setDual] = useState<DualResult | null>(null);
  const [customReport, setCustomReport] = useState<ReproReport | null>(null);
  const [twg, setTwg] = useState<TwgContext | null>(null);
  const [issueKey, setIssueKey] = useState<string | null>(null);
  const [issueSummary, setIssueSummary] = useState<string>("");
  const [customUrl, setCustomUrl] = useState<string>("https://demo.reprotape.prince.sh/checkout-broken");
  const [slider, setSlider] = useState<number>(62);
  const [activeFrameIdx, setActiveFrameIdx] = useState<number>(2);
  const [selectedDefectIdx, setSelectedDefectIdx] = useState<number>(0);
  const [busy, setBusy] = useState<boolean>(false);
  const [viewState, setViewState] = useState<"dual" | "fixed" | "custom">("dual");
  const [selfTest, setSelfTest] = useState<any>(null);
  const [statusMsg, setStatusMsg] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [copied, setCopied] = useState<boolean>(false);

  useEffect(() => {
    let cancel = false;
    (async () => {
      setBusy(true);
      try {
        const res: any = await invoke("bootstrap", {});
        if (cancel) return;
        setScenarioId(res.inferredScenario || "checkout");
        setSlider(SCENARIO_SLIDER[res.inferredScenario || "checkout"] ?? 62);
        setDual(res.dual);
        setTwg(res.twgContext);
        setIssueKey(res.issueKey || null);
        setIssueSummary(res.issueSummary || "");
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
      setStatusMsg(`Captured ${res.dual.scenario.title} live in headless Chrome.`);
    } catch (err: any) {
      setErrorMsg(err?.message || String(err));
    } finally {
      setBusy(false);
    }
  };

  const runCustomCapture = async (mode: "broken" | "fixed", urlOverride?: string) => {
    setBusy(true);
    setErrorMsg("");
    setStatusMsg("");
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
      setStatusMsg(
        res.status === "OK"
          ? `${res.verdict} in ${res.elapsedMs} ms (${res.defects?.length ?? 0} defects).`
          : `${res.status}: ${res.error || res.reason}`,
      );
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
      setStatusMsg(`Live Self-Test: ${(res as any).passed}/${(res as any).total} checks passed.`);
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
        topDefect: active.defects?.[0]?.message || "Clean pass",
      });
      setStatusMsg(res.ok ? `Posted proof comment to ${res.issueKey}.` : res.message);
    } catch (err: any) {
      setErrorMsg(err?.message || String(err));
    } finally {
      setBusy(false);
    }
  };

  const activeReport: ReproReport | null =
    viewState === "custom" ? customReport : viewState === "fixed" ? dual?.fixed ?? null : dual?.broken ?? null;
  const brokenReport = viewState === "custom" ? customReport : dual?.broken ?? null;
  const fixedReport = dual?.fixed ?? null;
  const vp = activeReport?.viewport || dual?.scenario.viewport || { width: 390, height: 844 };
  const isMobile = vp.width < 600;
  const defects = activeReport?.defects || [];
  const boxedDefects = defects.filter((d) => d.rect && d.rect.width > 0 && d.rect.height > 0);
  const filmstrip = activeReport?.filmstrip || [];
  const activeFrameImg =
    filmstrip[activeFrameIdx]?.imageDataUrl || activeReport?.imageDataUrl || brokenReport?.imageDataUrl;

  const copySpec = async () => {
    if (!activeReport?.playwrightSpec) return;
    try {
      await navigator.clipboard.writeText(activeReport.playwrightSpec);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setStatusMsg("Select and copy the Playwright spec below.");
    }
  };

  return (
    <div className="studio">
      <header className="header">
        <div className="brand">
          <span className="rec-dot" />
          <div>
            <div className="brand-name">ReproTape</div>
            <div className="brand-tag">
              {issueKey ? `${issueKey}: ${issueSummary}` : "Autonomous Headless Chromium Bug Reproducer"}
            </div>
          </div>
        </div>
        <div className="scenario-pills">
          {SCENARIOS.map((sc) => (
            <button
              key={sc.id}
              disabled={busy}
              className={`pill-btn ${scenarioId === sc.id && viewState !== "custom" ? "active" : ""}`}
              onClick={() => switchScenario(sc.id)}
            >
              {sc.label}
            </button>
          ))}
        </div>
      </header>

      <div className="workspace">
        <main className="stage-col">
          <div className="stage-head">
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span
                className={`verdict-chip ${
                  !activeReport
                    ? "warn"
                    : activeReport.status !== "OK"
                      ? "warn"
                      : activeReport.verdict === "VERIFIED_CLEAN"
                        ? "clean"
                        : "broken"
                }`}
              >
                {busy
                  ? "RUNNING CHROMIUM..."
                  : !activeReport
                    ? "INITIALIZING"
                    : activeReport.status !== "OK"
                      ? activeReport.status
                      : `${activeReport.verdict} (${activeReport.elapsedMs} ms)`}
              </span>
              <span className="mono muted" style={{ fontSize: 11 }}>
                {vp.width}x{vp.height} · {defects.length} finding{defects.length === 1 ? "" : "s"}
              </span>
            </div>
            {statusMsg ? (
              <span className="mono" style={{ fontSize: 11, color: "var(--cyan)" }}>
                {statusMsg}
              </span>
            ) : null}
          </div>

          {errorMsg ? (
            <div style={{ padding: "8px 11px", borderRadius: 7, background: "var(--red-soft)", color: "var(--red)", border: "1px solid rgba(248,113,113,.35)" }}>
              {errorMsg}
            </div>
          ) : null}

          <div className="curtain-shell">
            {!dual && !customReport ? (
              <div className="muted mono">Launching warm headless Chromium capture on reprotape.prince.sh...</div>
            ) : activeReport?.status !== "OK" ? (
              <div style={{ maxWidth: 460, textAlign: "center" }}>
                <div className="verdict-chip warn" style={{ marginBottom: 8 }}>
                  {activeReport?.status}
                </div>
                <p style={{ margin: "0 0 10px" }}>{activeReport?.reason || activeReport?.error}</p>
                {activeReport?.partialScreenshot ? (
                  <img src={activeReport.partialScreenshot} alt="Partial capture" style={{ maxWidth: "100%", borderRadius: 8, border: "1px solid var(--border)" }} />
                ) : null}
              </div>
            ) : (
              <div className="curtain-stack">
                {viewState === "dual" ? (
                  <div className="curtain-bar">
                    <span className="side-label left">BROKEN BUILD</span>
                    <span className="side-label right">FIXED BUILD</span>
                  </div>
                ) : null}
                <div className={`curtain-frame ${isMobile ? "mobile" : "desktop"}`}>
                  {/* Base layer: Fixed clean build */}
                  {viewState === "dual" && fixedReport?.imageDataUrl ? (
                    <img className="curtain-img" src={fixedReport.imageDataUrl} alt="Fixed build" />
                  ) : (
                    <img className="curtain-img" src={activeFrameImg} alt="Captured build" />
                  )}

                  {/* Clipped overlay: Broken build */}
                  {viewState === "dual" && brokenReport?.imageDataUrl ? (
                    <div
                      className="curtain-overlay"
                      style={{ clipPath: `inset(0 ${100 - slider}% 0 0)` }}
                    >
                      <img className="curtain-img" src={brokenReport.imageDataUrl} alt="Broken build" />
                      {boxedDefects.map((d, idx) => {
                        const r = d.rect!;
                        const left = (r.x / vp.width) * 100;
                        const top = (r.y / vp.height) * 100;
                        const width = (r.width / vp.width) * 100;
                        const height = (r.height / vp.height) * 100;
                        const isOverflow = d.kind === "HORIZONTAL_OVERFLOW";
                        const isBrokenImg = d.kind === "BROKEN_IMAGE";
                        const isOverlap = d.kind === "INTERACTIVE_OVERLAP";
                        const overflowMatch = isOverflow ? d.message.match(/by (\d+px)/) : null;
                        const tagLabel = isOverlap
                          ? `BLOCKED ${d.overlapAreaPx}px²`
                          : isOverflow
                            ? overflowMatch
                              ? `HORIZONTAL OVERFLOW (+${overflowMatch[1]})`
                              : "HORIZONTAL OVERFLOW"
                            : d.kind;
                        return (
                          <div
                            key={idx}
                            className={`defect-box ${selectedDefectIdx === idx ? "selected" : ""}`}
                            style={
                              isOverflow
                                ? { left: "12px", top: "auto", bottom: "12px", width: "auto", height: "auto", border: "0", background: "transparent" }
                                : { left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` }
                            }
                            onClick={() => setSelectedDefectIdx(idx)}
                            title={d.message}
                          >
                            <span
                              className={`defect-tag ${isOverflow ? "tag-static" : isBrokenImg ? "tag-below" : ""}`}
                            >
                              {tagLabel}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  ) : null}

                  {viewState === "dual" ? (
                    <div className="curtain-handle" style={{ left: `${slider}%` }}>
                      <div className="curtain-knob">↔</div>
                    </div>
                  ) : null}
                </div>
              </div>
            )}
          </div>

          {viewState === "dual" && dual ? (
            <div className="slider-row">
              <span>BROKEN</span>
              <input
                type="range"
                min={0}
                max={100}
                value={slider}
                onChange={(e) => setSlider(Number(e.target.value))}
                aria-label="Before and after visual diff slider"
              />
              <span>FIXED</span>
            </div>
          ) : null}

          {filmstrip.length > 0 ? (
            <div className="filmstrip">
              {filmstrip.map((fr, idx) => (
                <button
                  key={fr.step}
                  className={`frame-card ${activeFrameIdx === idx ? "active" : ""}`}
                  onClick={() => {
                    setActiveFrameIdx(idx);
                    if (viewState === "dual" && idx !== 2) setViewState("fixed");
                  }}
                >
                  <img
                    src={fr.imageDataUrl}
                    alt={fr.label}
                    className={isMobile ? "frame-img-mobile" : "frame-img-desktop"}
                  />
                  <div className="frame-meta">
                    <span>0{fr.step} {fr.label}</span>
                    <span>{fr.tsMs}ms</span>
                  </div>
                </button>
              ))}
            </div>
          ) : null}

          {activeReport?.playwrightSpec ? (
            <div>
              <div className="rail-title" style={{ marginBottom: 6 }}>
                <span>Generated Playwright Repro (.spec.ts)</span>
                <button className="pill-btn" onClick={copySpec}>
                  {copied ? "Copied!" : "Copy Spec"}
                </button>
              </div>
              <pre className="code-box" style={{ margin: 0 }}>{activeReport.playwrightSpec}</pre>
            </div>
          ) : null}
        </main>

        <aside className="rail">
          <div className="rail-sec">
            <h3 className="rail-title">
              <span>Proof Triad</span>
              <span className="mono" style={{ color: "var(--cyan)" }}>A2A 1.0</span>
            </h3>
            <div className="btn-row">
              <button className="btn bad" disabled={busy} onClick={() => runCustomCapture("broken")}>
                Reproduce Bug (Broken Build)
              </button>
              <button className="btn good" disabled={busy} onClick={() => runCustomCapture("fixed")}>
                Verify Fix (Clean Pass)
              </button>
              <button className="btn" disabled={busy} onClick={handleSelfTest}>
                Live Hop-by-Hop Self-Test
              </button>
            </div>
            {selfTest ? (
              <div style={{ marginTop: 9, fontSize: 11 }}>
                {selfTest.checks?.map((c: any) => (
                  <div key={c.id} className="link-row">
                    <span>{c.label}</span>
                    <span className="mono nowrap" style={{ color: c.ok ? "var(--green)" : "var(--red)" }}>
                      {c.ok ? `PASS ${c.ms}ms` : "FAIL"}
                    </span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>

          <div className="rail-sec">
            <h3 className="rail-title">Custom Public URL</h3>
            <input
              className="url-input"
              value={customUrl}
              onChange={(e) => setCustomUrl(e.target.value)}
              placeholder="https://staging.example.com"
            />
            <button
              className="btn primary"
              disabled={busy || !customUrl.trim()}
              onClick={() => runCustomCapture("broken", customUrl.trim())}
            >
              Capture Live URL in Chrome
            </button>
          </div>

          <div className="rail-sec">
            <h3 className="rail-title">
              <span>Deterministic Findings</span>
              <span>{defects.length}</span>
            </h3>
            {defects.length === 0 ? (
              <div className="muted" style={{ fontSize: 11.5 }}>
                0 visual overlaps, 0 HTTP errors, 0 console errors.
              </div>
            ) : (
              defects.map((d, idx) => (
                <div
                  key={idx}
                  className={`defect-item ${selectedDefectIdx === idx ? "selected" : ""}`}
                  onClick={() => setSelectedDefectIdx(idx)}
                >
                  <div className="mono" style={{ fontSize: 10, color: "var(--amber)", marginBottom: 2 }}>
                    {d.kind} · {d.severity}
                    {d.confidence === "VERIFIED_HIT_TEST" ? " · VERIFIED HIT-TEST" : ""}
                  </div>
                  <div>{d.message}</div>
                </div>
              ))
            )}
            {issueKey ? (
              <button className="btn" style={{ marginTop: 6 }} disabled={busy} onClick={handlePostComment}>
                Post Proof Comment to {issueKey}
              </button>
            ) : null}
          </div>

          <div className="rail-sec">
            <h3 className="rail-title">
              <span>Teamwork Graph & Specs</span>
              <span className="mono">{twg?.projectKey || "Jira"}</span>
            </h3>
            <p className="muted" style={{ margin: "0 0 6px", fontSize: 11.5 }}>
              {SCENARIO_META[scenarioId]?.twgSummary || twg?.summary || "Loading related Jira issues and Confluence specs..."}
            </p>
            {(twg?.jiraItems || []).slice(0, 4).map((it) => (
              <div key={it.id} className="link-row">
                <span className="mono nowrap" style={{ color: "var(--cyan)" }}>{it.key}</span>
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{it.title}</span>
              </div>
            ))}
            {(twg?.confluencePages || []).slice(0, 3).map((pg) => (
              <div key={pg.id} className="link-row">
                <span className="mono muted" style={{ flexShrink: 0 }}>DOC</span>
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{pg.title}</span>
              </div>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}
export default App;
