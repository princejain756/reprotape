import http from "node:http";
import crypto from "node:crypto";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { DEMO_SCENARIOS, handleDemoRoute } from "./demo-apps.mjs";
import { getRunnerStats, getWarmBrowser, runDualCapture, runReproduction } from "./repro-runner.mjs";
import { validateTargetUrl } from "./ssrf.mjs";

const PORT = Number(process.env.PORT || 4390);
const FORGE_APP_ID = process.env.FORGE_APP_ID || "";
const SHARED_SECRET = process.env.REPROTAPE_API_SECRET || "";
const JWKS_URL = "https://forge.cdn.prod.atlassian-dev.net/.well-known/jwks.json";
const JWKS = createRemoteJWKSet(new URL(JWKS_URL));
const STARTED_AT = Date.now();
const tasks = new Map();

function sendJson(res, status, obj) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-ReproTape-Key",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  });
  res.end(JSON.stringify(obj));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > 2_000_000) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

async function verifyFitJwt(authHeader) {
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return { ok: false, reason: "Missing Bearer FIT token" };
  }
  const token = authHeader.slice(7).trim();
  try {
    const opts = FORGE_APP_ID ? { audience: FORGE_APP_ID } : {};
    const { payload } = await jwtVerify(token, JWKS, opts);
    return { ok: true, payload };
  } catch (err) {
    return { ok: false, reason: `FIT verification failed: ${err.message}` };
  }
}

async function checkApiAuth(req) {
  const apiKey = req.headers["x-reprotape-key"];
  if (SHARED_SECRET && apiKey === SHARED_SECRET) {
    return { ok: true, via: "shared-secret" };
  }
  const fit = await verifyFitJwt(req.headers.authorization);
  if (fit.ok) return { ok: true, via: "forge-fit", payload: fit.payload };
  return { ok: false, reason: fit.reason };
}

function extractUrlFromText(text) {
  const m = String(text || "").match(/https?:\/\/[^\s)>"']+/i);
  return m ? m[0] : "";
}

function detectScenarioFromText(text) {
  const low = String(text || "").toLowerCase();
  if (low.includes("pricing") || low.includes("overflow") || low.includes("badge")) return "pricing";
  if (low.includes("setting") || low.includes("toast") || low.includes("save changes")) return "settings";
  return "checkout";
}

function formatA2AResultText(report) {
  if (report.status !== "OK") {
    return `ReproTape status: ${report.status}. ${report.error || report.reason || "Unable to complete capture."}`;
  }
  const lines = [
    `ReproTape verdict: ${report.verdict} (${report.elapsedMs} ms, ${report.viewport.width}x${report.viewport.height})`,
    `Target: ${report.targetUrl}`,
    `Defects found: ${report.defects.length}`,
  ];
  for (const d of report.defects.slice(0, 5)) {
    lines.push(`- [${d.severity}/${d.confidence}] ${d.kind}: ${d.message}`);
  }
  lines.push("", "Playwright Repro:", "```ts", report.playwrightSpec, "```");
  return lines.join("\n");
}

const server = http.createServer(async (req, res) => {
  try {
    const host = String(req.headers.host || "").toLowerCase().split(":")[0];
    const urlObj = new URL(req.url || "/", `http://${host || "localhost"}`);
    const pathname = urlObj.pathname;

    if (req.method === "OPTIONS") {
      sendJson(res, 200, { ok: true });
      return;
    }

    // Demo target apps served on demo.reprotape.prince.sh (or directly on /checkout-* etc.)
    if (handleDemoRoute(pathname, urlObj.searchParams, req.method, res)) {
      return;
    }

    if (pathname === "/favicon.ico" && (req.method === "GET" || req.method === "HEAD")) {
      res.writeHead(200, { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=86400" });
      if (req.method === "HEAD") { res.end(); return; }
      res.end(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#0b0f17"/><circle cx="16" cy="16" r="7" fill="#ef4444"/><rect x="15" y="4" width="2" height="24" fill="#38bdf8" opacity="0.9"/></svg>`);
      return;
    }

    if (pathname === "/health" && req.method === "GET") {
      const t0 = Date.now();
      let chromeReady = false;
      try {
        const b = await getWarmBrowser();
        chromeReady = b.isConnected();
      } catch {}
      sendJson(res, 200, {
        ok: true,
        service: "reprotape",
        chromeReady,
        latencyMs: Date.now() - t0,
        uptimeSec: Math.round((Date.now() - STARTED_AT) / 1000),
        ...getRunnerStats(),
      });
      return;
    }

    if (pathname === "/api/scenarios" && req.method === "GET") {
      sendJson(res, 200, { scenarios: Object.values(DEMO_SCENARIOS) });
      return;
    }

    if (pathname === "/api/selftest" && req.method === "GET") {
      const checks = [];
      const tChrome = Date.now();
      try {
        const b = await getWarmBrowser();
        checks.push({ id: "chromium", label: "Warm Google Chrome Process", ok: b.isConnected(), ms: Date.now() - tChrome });
      } catch (err) {
        checks.push({ id: "chromium", label: "Warm Google Chrome Process", ok: false, ms: Date.now() - tChrome, detail: err.message });
      }
      const ssrfCheck = await validateTargetUrl("http://169.254.169.254/latest/meta-data/");
      checks.push({ id: "ssrf", label: "SSRF Metadata IP Guard", ok: !ssrfCheck.ok, ms: 1, detail: ssrfCheck.reason });
      const tRepro = Date.now();
      const broken = await runReproduction({ scenarioId: "checkout", mode: "broken" });
      checks.push({
        id: "oracle-positive",
        label: "Positive Oracle (/checkout-broken)",
        ok: broken.verdict === "DEFECT_REPRODUCED" && broken.defects.length >= 2,
        ms: Date.now() - tRepro,
        detail: `${broken.defects.length} defects detected`,
      });
      const tFix = Date.now();
      const fixed = await runReproduction({ scenarioId: "checkout", mode: "fixed" });
      checks.push({
        id: "oracle-negative",
        label: "False-Alarm Check (/checkout-fixed)",
        ok: fixed.verdict === "VERIFIED_CLEAN" && fixed.defects.length === 0,
        ms: Date.now() - tFix,
        detail: `${fixed.defects.length} defects detected`,
      });
      sendJson(res, 200, {
        ok: checks.every((c) => c.ok),
        passed: checks.filter((c) => c.ok).length,
        total: checks.length,
        fitConfigured: Boolean(FORGE_APP_ID),
        checks,
      });
      return;
    }

    if (pathname === "/api/repro" && req.method === "POST") {
      const auth = await checkApiAuth(req);
      // Allow public read-only demo captures if SHARED_SECRET not passed? Require auth only if configured AND non-demo URL
      const body = JSON.parse((await readBody(req)) || "{}");
      if (!auth.ok && body.customUrl) {
        sendJson(res, 401, { error: "Unauthorized custom URL capture", detail: auth.reason });
        return;
      }
      const result = await runReproduction({
        scenarioId: body.scenarioId,
        mode: body.mode || "broken",
        customUrl: body.customUrl,
        viewport: body.viewport,
      });
      sendJson(res, 200, result);
      return;
    }

    if (pathname === "/api/dual" && req.method === "POST") {
      const body = JSON.parse((await readBody(req)) || "{}");
      const result = await runDualCapture(body.scenarioId || "checkout");
      sendJson(res, 200, result);
      return;
    }

    if (pathname === "/api/verify-fix" && req.method === "POST") {
      const body = JSON.parse((await readBody(req)) || "{}");
      const result = await runReproduction({
        scenarioId: body.scenarioId || "checkout",
        mode: "fixed",
        customUrl: body.customUrl,
        viewport: body.viewport,
      });
      sendJson(res, 200, result);
      return;
    }

    // Atlassian Forge Remote Agent A2A 1.0 JSON-RPC endpoint
    if (pathname === "/a2a/json-rpc" && req.method === "POST") {
      const auth = await verifyFitJwt(req.headers.authorization);
      if (!auth.ok && !req.headers["x-reprotape-key"]) {
        sendJson(res, 401, {
          jsonrpc: "2.0",
          id: null,
          error: { code: -32001, message: auth.reason },
        });
        return;
      }
      const rpc = JSON.parse((await readBody(req)) || "{}");
      const id = rpc.id ?? null;
      const method = String(rpc.method || "");
      const params = rpc.params || {};

      if (method === "GetTask") {
        const t = tasks.get(params.id);
        if (!t) {
          sendJson(res, 200, { jsonrpc: "2.0", id, error: { code: -32002, message: "Task not found" } });
          return;
        }
        sendJson(res, 200, { jsonrpc: "2.0", id, result: t });
        return;
      }

      if (method === "CancelTask") {
        const t = tasks.get(params.id);
        if (t) t.status = { state: "canceled" };
        sendJson(res, 200, { jsonrpc: "2.0", id, result: t || { id: params.id, status: { state: "canceled" } } });
        return;
      }

      if (method === "SendMessage" || method === "SendStreamingMessage") {
        const textParts = (params.message?.parts || []).filter((p) => p.kind === "text" || p.text).map((p) => p.text || "");
        const promptText = textParts.join("\n");
        const foundUrl = extractUrlFromText(promptText);
        const scenarioId = foundUrl ? null : detectScenarioFromText(promptText);
        const taskId = `rt-${crypto.randomUUID().slice(0, 8)}`;

        const report = await runReproduction({
          scenarioId,
          mode: promptText.toLowerCase().includes("fixed") ? "fixed" : "broken",
          customUrl: foundUrl || undefined,
        });
        const replyText = formatA2AResultText(report);
        const taskObj = {
          id: taskId,
          status: { state: "completed" },
          artifacts: [
            {
              artifactId: `art-${taskId}`,
              name: "ReproTape Evidence",
              parts: [{ kind: "text", text: replyText }],
            },
          ],
          history: [{ role: "agent", parts: [{ kind: "text", text: replyText }] }],
        };
        tasks.set(taskId, taskObj);

        if (method === "SendStreamingMessage") {
          res.writeHead(200, {
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-cache",
            Connection: "keep-alive",
          });
          res.write(`data: ${JSON.stringify({ jsonrpc: "2.0", id, result: { id: taskId, status: { state: "working" } } })}\n\n`);
          res.write(`data: ${JSON.stringify({ jsonrpc: "2.0", id, result: taskObj })}\n\n`);
          res.end();
          return;
        }

        sendJson(res, 200, { jsonrpc: "2.0", id, result: taskObj });
        return;
      }

      sendJson(res, 200, { jsonrpc: "2.0", id, error: { code: -32601, message: `Unsupported method: ${method}` } });
      return;
    }

    // Simple root landing page for human visitors checking reprotape.prince.sh
    if (pathname === "/" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(`<!doctype html><html><head><title>ReproTape Remote Agent</title></head><body style="font-family:Inter,sans-serif;background:#0b0f17;color:#e2e8f0;padding:48px"><h1>ReproTape Remote Agent</h1><p>A2A 1.0 JSON-RPC + headless Chromium reproduction engine for Atlassian Forge (Codegeist 2026).</p><ul><li><a style="color:#38bdf8" href="/health">/health</a></li><li><a style="color:#38bdf8" href="/api/selftest">/api/selftest</a></li><li><a style="color:#38bdf8" href="https://demo.reprotape.prince.sh/checkout-broken">Demo: Checkout Broken</a> | <a style="color:#34d399" href="https://demo.reprotape.prince.sh/checkout-fixed">Fixed</a></li><li><a style="color:#38bdf8" href="https://demo.reprotape.prince.sh/pricing-broken">Demo: Pricing Broken</a> | <a style="color:#34d399" href="https://demo.reprotape.prince.sh/pricing-fixed">Fixed</a></li><li><a style="color:#38bdf8" href="https://demo.reprotape.prince.sh/settings-broken">Demo: Settings Broken</a> | <a style="color:#34d399" href="https://demo.reprotape.prince.sh/settings-fixed">Fixed</a></li></ul></body></html>`);
      return;
    }

    sendJson(res, 404, { error: "Not found", path: pathname });
  } catch (err) {
    console.error("Server error:", err);
    sendJson(res, 500, { error: err.message || "Internal server error" });
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`ReproTape listening on http://127.0.0.1:${PORT}`);
  // Pre-warm Chrome asynchronously on startup
  getWarmBrowser().then(() => console.log("Warm Google Chrome ready")).catch((e) => console.error("Chrome warmup error:", e.message));
});
