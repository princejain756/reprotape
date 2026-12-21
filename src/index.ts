import api, { fetch, route } from "@forge/api";
import Resolver from "@forge/resolver";
import { fetchRegressionContext } from "./teamworkGraph";

const REMOTE_BASE = "https://reprotape.prince.sh";
const resolver = new Resolver();

async function callRemote(path: string, method: "GET" | "POST", body?: unknown): Promise<any> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (process.env.REPROTAPE_API_SECRET) {
    headers["X-ReproTape-Key"] = process.env.REPROTAPE_API_SECRET;
  }
  const resp = await fetch(`${REMOTE_BASE}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await resp.text();
  if (!resp.ok) {
    throw new Error(`ReproTape engine HTTP ${resp.status}: ${text.slice(0, 220)}`);
  }
  return JSON.parse(text);
}

function extractFirstUrl(text: string): string {
  const m = String(text || "").match(/https?:\/\/[^\s)>"']+/i);
  return m ? m[0] : "";
}

function extractPlainTextFromAdf(node: any): string {
  if (!node) return "";
  if (typeof node === "string") return node;
  if (node.text) return String(node.text);
  if (Array.isArray(node.content)) {
    return node.content.map(extractPlainTextFromAdf).join(" ");
  }
  return "";
}

function inferScenarioFromText(text: string): "checkout" | "pricing" | "settings" {
  const low = String(text || "").toLowerCase();
  if (low.includes("pricing") || low.includes("overflow") || low.includes("badge")) return "pricing";
  if (low.includes("setting") || low.includes("toast") || low.includes("save changes")) return "settings";
  return "checkout";
}

resolver.define("bootstrap", async ({ payload, context }: any) => {
  const issueKey = context?.extension?.issue?.key || payload?.issueKey;
  let detectedUrl = "";
  let issueSummary = "";
  let inferredScenario: "checkout" | "pricing" | "settings" = "checkout";

  if (issueKey) {
    try {
      const resp = await api.asApp().requestJira(route`/rest/api/3/issue/${String(issueKey)}?fields=summary,description`);
      if (resp.ok) {
        const issue = (await resp.json()) as any;
        issueSummary = String(issue?.fields?.summary ?? "");
        const descText = extractPlainTextFromAdf(issue?.fields?.description);
        detectedUrl = extractFirstUrl(`${issueSummary} ${descText}`);
        inferredScenario = inferScenarioFromText(`${issueSummary} ${descText}`);
      }
    } catch {
      // gracefully proceed with default scenario
    }
  }

  const [dual, twgContext] = await Promise.all([
    callRemote("/api/dual", "POST", { scenarioId: inferredScenario }),
    fetchRegressionContext({
      cloudId: context?.cloudId,
      projectId: context?.extension?.project?.id,
      keyword: inferredScenario,
    }),
  ]);

  return {
    moduleKey: context?.moduleKey || payload?.moduleKey || "reprotape-studio",
    issueKey: issueKey || null,
    issueSummary,
    detectedUrl,
    inferredScenario,
    dual,
    twgContext,
  };
});

resolver.define("runScenario", async ({ payload, context }: any) => {
  const scenarioId = String(payload?.scenarioId || "checkout");
  const [dual, twgContext] = await Promise.all([
    callRemote("/api/dual", "POST", { scenarioId }),
    fetchRegressionContext({
      cloudId: context?.cloudId,
      projectId: context?.extension?.project?.id,
      keyword: scenarioId,
    }),
  ]);
  return { dual, twgContext };
});

resolver.define("runRepro", async ({ payload }: any) => {
  return callRemote("/api/repro", "POST", {
    scenarioId: payload?.scenarioId || "checkout",
    mode: payload?.mode || "broken",
    customUrl: payload?.customUrl || undefined,
    viewport: payload?.viewport || undefined,
  });
});

resolver.define("runSelfTest", async () => {
  return callRemote("/api/selftest", "GET");
});

resolver.define("postProofComment", async ({ payload, context }: any) => {
  const issueKey = String(payload?.issueKey || context?.extension?.issue?.key || "").trim();
  if (!issueKey) {
    return { ok: false, message: "Open a Jira issue to post visual proof comments." };
  }
  const verdict = String(payload?.verdict || "DEFECT_REPRODUCED");
  const targetUrl = String(payload?.targetUrl || "");
  const elapsedMs = Number(payload?.elapsedMs || 0);
  const defectCount = Number(payload?.defectCount || 0);
  const topDefect = String(payload?.topDefect || "None");

  const commentText =
    `[ReproTape] ${verdict} (${elapsedMs} ms) on ${targetUrl}. ` +
    `Defects found: ${defectCount}. Top finding: ${topDefect}`;

  const resp = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      body: {
        type: "doc",
        version: 1,
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: commentText }],
          },
        ],
      },
    }),
  });
  if (!resp.ok) {
    const err = await resp.text();
    throw new Error(`Failed posting Jira comment (${resp.status}): ${err.slice(0, 180)}`);
  }
  const created = (await resp.json()) as any;
  return { ok: true, issueKey, commentId: String(created.id), commentText };
});

export const resolverHandler = resolver.getDefinitions();

export async function reproduceBugAction(payload: any) {
  const scenarioId = payload?.scenarioId || "checkout";
  const customUrl = payload?.customUrl || undefined;
  const res = await callRemote("/api/repro", "POST", {
    scenarioId: customUrl ? undefined : scenarioId,
    mode: "broken",
    customUrl,
  });
  return {
    status: res.status,
    verdict: res.verdict,
    targetUrl: res.targetUrl,
    elapsedMs: res.elapsedMs,
    defectCount: res.defects?.length ?? 0,
    defects: (res.defects ?? []).slice(0, 6).map((d: any) => ({
      kind: d.kind,
      severity: d.severity,
      confidence: d.confidence,
      message: d.message,
    })),
    playwrightSpec: res.playwrightSpec,
  };
}

export async function verifyFixAction(payload: any) {
  const scenarioId = payload?.scenarioId || "checkout";
  const customUrl = payload?.customUrl || undefined;
  const res = await callRemote("/api/verify-fix", "POST", {
    scenarioId: customUrl ? undefined : scenarioId,
    customUrl,
  });
  return {
    status: res.status,
    verdict: res.verdict,
    targetUrl: res.targetUrl,
    elapsedMs: res.elapsedMs,
    defectCount: res.defects?.length ?? 0,
    defects: res.defects ?? [],
  };
}

export async function correlateRegressionAction(payload: any) {
  return fetchRegressionContext({
    keyword: payload?.query || "checkout",
  });
}
