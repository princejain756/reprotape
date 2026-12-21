import { chromium } from "playwright-core";
import { DEMO_SCENARIOS } from "./demo-apps.mjs";
import { validateTargetUrl } from "./ssrf.mjs";

const CHROME_PATH = process.env.CHROME_PATH || "/usr/bin/google-chrome";
const DEMO_ORIGIN = process.env.DEMO_ORIGIN || "https://demo.reprotape.prince.sh";
const MAX_CONCURRENT = 2;

let browserPromise = null;
let activeRuns = 0;
const waitQueue = [];

async function acquireSlot() {
  if (activeRuns < MAX_CONCURRENT) {
    activeRuns += 1;
    return;
  }
  await new Promise((resolve) => waitQueue.push(resolve));
  activeRuns += 1;
}

function releaseSlot() {
  activeRuns = Math.max(0, activeRuns - 1);
  const next = waitQueue.shift();
  if (next) next();
}

export async function getWarmBrowser() {
  if (!browserPromise) {
    browserPromise = chromium
      .launch({
        executablePath: CHROME_PATH,
        headless: true,
        args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--disable-setuid-sandbox"],
      })
      .catch((err) => {
        browserPromise = null;
        throw err;
      });
  }
  const b = await browserPromise;
  if (!b.isConnected()) {
    browserPromise = null;
    return getWarmBrowser();
  }
  return b;
}

export function getRunnerStats() {
  return { activeRuns, maxConcurrent: MAX_CONCURRENT, chromePath: CHROME_PATH };
}

function buildPlaywrightSpec(targetUrl, viewport, scenario, defects) {
  const lines = [
    `import { test, expect } from '@playwright/test';`,
    ``,
    `test('ReproTape: ${scenario ? scenario.title : targetUrl}', async ({ page }) => {`,
    `  const consoleErrors: string[] = [];`,
    `  const failedRequests: string[] = [];`,
    `  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });`,
    `  page.on('pageerror', (e) => consoleErrors.push(e.message));`,
    `  page.on('response', (r) => { if (r.status() >= 400) failedRequests.push(\`\${r.status()} \${r.url()}\`); });`,
    ``,
    `  await page.setViewportSize({ width: ${viewport.width}, height: ${viewport.height} });`,
    `  await page.goto(${JSON.stringify(targetUrl)}, { waitUntil: 'networkidle' });`,
  ];
  if (scenario?.actionSelector) {
    lines.push(`  await expect(page.locator(${JSON.stringify(scenario.actionSelector)})).toBeVisible();`);
    lines.push(`  await page.locator(${JSON.stringify(scenario.actionSelector)}).click({ timeout: 4000 });`);
  }
  const overlap = defects.find((d) => d.kind === "INTERACTIVE_OVERLAP");
  if (overlap) {
    lines.push(`  // Detected overlap: ${overlap.targetSelector} covered by ${overlap.blockerSelector} (${overlap.overlapAreaPx} px^2)`);
  }
  lines.push(`  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);`);
  lines.push(`  expect(overflow, 'Horizontal viewport overflow').toBeLessThanOrEqual(2);`);
  lines.push(`  expect(failedRequests, 'HTTP >= 400 responses').toEqual([]);`);
  lines.push(`  expect(consoleErrors, 'Console/page errors').toEqual([]);`);
  lines.push(`});`);
  return lines.join("\n");
}

function isBotChallenge(title, htmlSnippet) {
  const hay = `${title}\n${htmlSnippet}`;
  return /just a moment|attention required|verify you are human|captcha|cloudflare|access denied/i.test(hay);
}

async function detectDomDefects(page) {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const defects = [];

    // 1. Horizontal overflow
    const overflowPx = Math.round(document.documentElement.scrollWidth - vw);
    if (overflowPx > 4) {
      defects.push({
        kind: "HORIZONTAL_OVERFLOW",
        severity: "HIGH",
        confidence: "HIGH",
        message: `Document overflows viewport horizontally by ${overflowPx}px (${document.documentElement.scrollWidth}px vs ${vw}px).`,
        rect: { x: vw - 18, y: 0, width: 18, height: vh },
        targetSelector: "document.documentElement",
        blockerSelector: "",
        overlapAreaPx: 0,
      });
    }

    // 2. Broken images
    for (const img of [...document.querySelectorAll("img")]) {
      const r = img.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && (!img.complete || img.naturalWidth === 0)) {
        defects.push({
          kind: "BROKEN_IMAGE",
          severity: "MEDIUM",
          confidence: "HIGH",
          message: `Image failed to load: ${img.getAttribute("src") || "(no src)"}`,
          rect: { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) },
          targetSelector: img.id ? `#${img.id}` : `img[src="${img.getAttribute("src") || ""}"]`,
          blockerSelector: "",
          overlapAreaPx: 0,
        });
      }
    }

    // 3. Hit-tested interactive overlap oracle (eliminates false positives from hidden/transparent layers)
    const controls = [...document.querySelectorAll("button, a[href], [role='button'], input[type='submit']")];
    for (const ctrl of controls) {
      const style = window.getComputedStyle(ctrl);
      if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) continue;
      const r = ctrl.getBoundingClientRect();
      if (r.width < 12 || r.height < 12 || r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) continue;

      const samplePoints = [
        [r.left + r.width * 0.5, r.top + r.height * 0.5],
        [r.left + r.width * 0.25, r.top + r.height * 0.5],
        [r.left + r.width * 0.75, r.top + r.height * 0.5],
      ];
      let blocker = null;
      let blockedPoints = 0;
      for (const [px, py] of samplePoints) {
        if (px < 0 || px > vw || py < 0 || py > vh) continue;
        const stack = document.elementsFromPoint(px, py);
        const top = stack[0];
        if (top && top !== ctrl && !ctrl.contains(top) && !top.contains(ctrl)) {
          blockedPoints += 1;
          if (!blocker) blocker = top;
        }
      }
      if (blocker && blockedPoints >= 2) {
        const br = blocker.getBoundingClientRect();
        const ix1 = Math.max(r.left, br.left);
        const iy1 = Math.max(r.top, br.top);
        const ix2 = Math.min(r.right, br.right);
        const iy2 = Math.min(r.bottom, br.bottom);
        const area = Math.max(0, Math.round((ix2 - ix1) * (iy2 - iy1)));
        const sel = ctrl.id ? `#${ctrl.id}` : `${ctrl.tagName.toLowerCase()}("${(ctrl.textContent || "").trim().slice(0, 28)}")`;
        let namedBlocker = blocker;
        while (namedBlocker && namedBlocker !== document.body && !namedBlocker.id && namedBlocker.classList.length === 0) {
          namedBlocker = namedBlocker.parentElement;
        }
        const bTarget = namedBlocker && namedBlocker !== document.body ? namedBlocker : blocker;
        const bSel = bTarget.id
          ? `#${bTarget.id}`
          : bTarget.classList.length > 0
            ? `${bTarget.tagName.toLowerCase()}.${[...bTarget.classList].slice(0, 2).join(".")}`
            : bTarget.tagName.toLowerCase();
        const bZ = window.getComputedStyle(blocker).zIndex;
        const cZ = style.zIndex;
        defects.push({
          kind: "INTERACTIVE_OVERLAP",
          severity: "CRITICAL",
          confidence: "VERIFIED_HIT_TEST",
          message: `Interactive control ${sel} is physically covered by ${bSel} (z-index ${bZ} vs ${cZ}) across ${blockedPoints}/3 click points (${area} px^2).`,
          rect: { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) },
          blockerRect: { x: Math.round(br.left), y: Math.round(br.top), width: Math.round(br.width), height: Math.round(br.height) },
          targetSelector: sel,
          blockerSelector: bSel,
          overlapAreaPx: area,
        });
      }
    }

    return { vw, vh, defects };
  });
}

export async function runReproduction({ scenarioId, mode = "broken", customUrl, viewport }) {
  const startedAt = Date.now();
  const scenario = scenarioId ? DEMO_SCENARIOS[scenarioId] : null;
  let targetUrl = customUrl;
  let vp = viewport || { width: 390, height: 844 };

  if (scenario && !customUrl) {
    targetUrl = `${DEMO_ORIGIN}${mode === "fixed" ? scenario.fixedPath : scenario.brokenPath}`;
    vp = scenario.viewport;
  }
  if (!targetUrl) {
    return { status: "INVALID_INPUT", error: "Provide a scenarioId or customUrl." };
  }

  const ssrf = await validateTargetUrl(targetUrl);
  if (!ssrf.ok) {
    return { status: "SSRF_BLOCKED", error: ssrf.reason, targetUrl };
  }

  await acquireSlot();
  let context;
  try {
    const browser = await getWarmBrowser();
    context = await browser.newContext({
      viewport: vp,
      ignoreHTTPSErrors: false,
      userAgent: "Mozilla/5.0 (compatible; ReproTapeBot/1.0; +https://reprotape.prince.sh)",
    });
    const page = await context.newPage();
    page.setDefaultTimeout(12000);

    const consoleErrors = [];
    const failedRequests = [];
    const filmstrip = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push({ text: msg.text().slice(0, 260), tsMs: Date.now() - startedAt });
    });
    page.on("pageerror", (err) => {
      consoleErrors.push({ text: `PAGEERROR: ${err.message.slice(0, 260)}`, tsMs: Date.now() - startedAt });
    });
    page.on("response", (res) => {
      if (res.status() >= 400) {
        failedRequests.push({
          status: res.status(),
          url: res.url().slice(0, 220),
          method: res.request().method(),
          tsMs: Date.now() - startedAt,
        });
      }
    });

    let navResp;
    try {
      navResp = await page.goto(ssrf.url, { waitUntil: "domcontentloaded", timeout: 12000 });
    } catch (err) {
      return {
        status: "BLOCKED_OR_TIMEOUT",
        targetUrl: ssrf.url,
        reason: `Navigation timed out or failed: ${err.message.slice(0, 200)}`,
        elapsedMs: Date.now() - startedAt,
        defects: [],
        filmstrip: [],
        consoleErrors,
        failedRequests,
      };
    }

    const httpStatus = navResp?.status() ?? 0;
    await page.waitForTimeout(350);
    const title = await page.title().catch(() => "");
    const htmlHead = await page.content().then((h) => h.slice(0, 4000)).catch(() => "");

    if ([401, 403, 429].includes(httpStatus) || isBotChallenge(title, htmlHead)) {
      const shot = await page.screenshot({ type: "jpeg", quality: 65 }).catch(() => null);
      return {
        status: "BLOCKED_OR_TIMEOUT",
        targetUrl: ssrf.url,
        httpStatus,
        reason: `Target returned HTTP ${httpStatus} or bot/auth protection (${title || "challenge detected"}).`,
        partialScreenshot: shot ? `data:image/jpeg;base64,${shot.toString("base64")}` : null,
        elapsedMs: Date.now() - startedAt,
        defects: [],
        filmstrip: [],
        consoleErrors,
        failedRequests,
      };
    }

    // Step 1: Initial load frame
    const frame1 = await page.screenshot({ type: "jpeg", quality: 58 });
    filmstrip.push({
      step: 1,
      label: "Page Load",
      tsMs: Date.now() - startedAt,
      imageDataUrl: `data:image/jpeg;base64,${frame1.toString("base64")}`,
    });

    await page.waitForLoadState("networkidle", { timeout: 3500 }).catch(() => {});

    // Step 2: DOM audit
    const domAudit = await detectDomDefects(page);
    const frame2 = await page.screenshot({ type: "jpeg", quality: 58 });
    filmstrip.push({
      step: 2,
      label: "Layout & Hit-Test",
      tsMs: Date.now() - startedAt,
      imageDataUrl: `data:image/jpeg;base64,${frame2.toString("base64")}`,
    });

    // Step 3: Action attempt (click primary scenario CTA or detect click interception)
    let actionNote = "No interactive action configured.";
    if (scenario?.actionSelector) {
      const loc = page.locator(scenario.actionSelector);
      const exists = (await loc.count()) > 0;
      if (exists) {
        try {
          await loc.click({ timeout: 2200 });
          actionNote = `${scenario.actionLabel} succeeded.`;
        } catch (err) {
          actionNote = `${scenario.actionLabel} blocked: ${err.message.split("\n")[0].slice(0, 180)}`;
        }
      }
      await page.waitForTimeout(350);
    }
    await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
    const frame3 = await page.screenshot({ type: "jpeg", quality: 64 });
    filmstrip.push({
      step: 3,
      label: scenario ? scenario.actionLabel : "Post-Load Capture",
      tsMs: Date.now() - startedAt,
      imageDataUrl: `data:image/jpeg;base64,${frame3.toString("base64")}`,
    });

    const defects = [...domAudit.defects];
    // For checkout broken mode, also trigger API check directly if sticky banner intercepted the real click
    if (scenario?.id === "checkout" && mode === "broken" && failedRequests.length === 0) {
      await page.evaluate(async () => {
        try {
          await fetch("/api/checkout?mode=broken", { method: "POST" });
        } catch {}
      });
      await page.waitForTimeout(150);
    }
    for (const fr of failedRequests) {
      defects.push({
        kind: "HTTP_ERROR",
        severity: fr.status >= 500 ? "CRITICAL" : "HIGH",
        confidence: "HIGH",
        message: `${fr.method} ${fr.url} returned HTTP ${fr.status}`,
        rect: null,
        targetSelector: fr.url,
        blockerSelector: "",
        overlapAreaPx: 0,
      });
    }
    for (const ce of consoleErrors) {
      defects.push({
        kind: "CONSOLE_ERROR",
        severity: "HIGH",
        confidence: "HIGH",
        message: ce.text,
        rect: null,
        targetSelector: "runtime",
        blockerSelector: "",
        overlapAreaPx: 0,
      });
    }

    const primaryImage = frame3.toString("base64");
    const playwrightSpec = buildPlaywrightSpec(ssrf.url, vp, scenario, defects);
    const verdict = defects.length > 0 ? "DEFECT_REPRODUCED" : "VERIFIED_CLEAN";

    return {
      status: "OK",
      verdict,
      scenarioId: scenario?.id || null,
      mode,
      targetUrl: ssrf.url,
      pageTitle: title,
      httpStatus,
      viewport: vp,
      actionNote,
      elapsedMs: Date.now() - startedAt,
      imageDataUrl: `data:image/jpeg;base64,${primaryImage}`,
      defects,
      consoleErrors,
      failedRequests,
      filmstrip,
      playwrightSpec,
    };
  } finally {
    if (context) await context.close().catch(() => {});
    releaseSlot();
  }
}

export async function runDualCapture(scenarioId = "checkout") {
  const scenario = DEMO_SCENARIOS[scenarioId] || DEMO_SCENARIOS.checkout;
  const broken = await runReproduction({ scenarioId: scenario.id, mode: "broken" });
  const fixed = await runReproduction({ scenarioId: scenario.id, mode: "fixed" });
  return { scenario, broken, fixed };
}
