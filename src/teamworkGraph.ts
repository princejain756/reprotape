import api, { route } from "@forge/api";

export interface RelatedItem {
  id: string;
  key?: string;
  title: string;
  status: string;
  kind: "JIRA_WORK_ITEM" | "CONFLUENCE_PAGE";
  url?: string;
}

export interface RegressionContext {
  source: "TEAMWORK_GRAPH" | "TEAMWORK_GRAPH_PLUS_REST" | "JIRA_JQL_FALLBACK";
  summary: string;
  spaceAri?: string;
  projectKey?: string;
  confluenceSpaceKey?: string;
  teams: string[];
  jiraItems: RelatedItem[];
  confluencePages: RelatedItem[];
}

const TWG_QUERY = `
  query reprotape_spaceContext($spaceAri: ID!) {
    jiraSpaceWorkItems(spaceAri: $spaceAri, first: 20) {
      edges {
        node {
          ... on JiraWorkItem {
            id
            key
            summary
            status { name }
          }
        }
      }
    }
    atlassianTeamsBySpace(spaceAri: $spaceAri, first: 10) {
      edges {
        node {
          ... on AtlassianTeam {
            id
            displayName
          }
        }
      }
    }
  }
`;

async function resolveProject(preferredProjectId?: string): Promise<{ projectId?: string; projectKey?: string }> {
  if (preferredProjectId) return { projectId: preferredProjectId };
  for (const client of [api.asApp(), api.asUser()]) {
    try {
      const resp = await client.requestJira(route`/rest/api/3/project/search?maxResults=20`);
      if (resp.ok) {
        const json = (await resp.json()) as any;
        const values: any[] = json?.values ?? [];
        const pick =
          values.find((p) => /DEV|WEB|APP|ENG|FE|BUG|UI|CHECKOUT/i.test(`${p?.key ?? ""} ${p?.name ?? ""}`)) ??
          values[0];
        if (pick?.id) {
          return { projectId: String(pick.id), projectKey: pick.key ? String(pick.key) : undefined };
        }
      }
    } catch {
      // ignore and try next client
    }
  }
  return {};
}

export async function fetchRegressionContext(input: {
  cloudId?: string;
  projectId?: string;
  keyword?: string;
}): Promise<RegressionContext> {
  const { projectId, projectKey } = await resolveProject(input.projectId);
  const spaceAri =
    input.cloudId && projectId
      ? `ari:cloud:jira:${input.cloudId}:project/${projectId}`
      : undefined;

  const jiraMap = new Map<string, RelatedItem>();
  const teams = new Set<string>();
  let twgOk = false;

  if (spaceAri) {
    try {
      const res = await api.asUser().requestTeamworkGraph(TWG_QUERY, { spaceAri });
      if (res.ok) {
        const json = (await res.json()) as any;
        for (const e of json?.data?.jiraSpaceWorkItems?.edges ?? []) {
          const n = e?.node;
          if (!n?.id) continue;
          const title = String(n.summary ?? "Jira work item");
          if (/\[(RecallDrill|ClauseLock)|Amoxicillin|Recall/i.test(title)) continue;
          jiraMap.set(String(n.id), {
            id: String(n.id),
            key: n.key ? String(n.key) : undefined,
            title,
            status: String(n.status?.name ?? "Open"),
            kind: "JIRA_WORK_ITEM",
          });
          twgOk = true;
        }
        for (const t of json?.data?.atlassianTeamsBySpace?.edges ?? []) {
          if (t?.node?.displayName) {
            teams.add(String(t.node.displayName));
            twgOk = true;
          }
        }
      }
    } catch {
      // fall through cleanly to REST fallback
    }
  }

  if (jiraMap.size === 0) {
    try {
      const kw = (input.keyword || "").replace(/[^a-zA-Z0-9 _-]/g, "").trim();
      const jql = projectKey
        ? `project = "${projectKey.replace(/"/g, "")}" ORDER BY updated DESC`
        : kw
          ? `text ~ "${kw}" ORDER BY updated DESC`
          : "created >= -365d ORDER BY updated DESC";
      const resp = await api.asApp().requestJira(route`/rest/api/3/search/jql`, {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({ jql, maxResults: 12, fields: ["summary", "status"] }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as any;
        for (const issue of data?.issues ?? []) {
          const title = String(issue.fields?.summary ?? "Jira issue");
          if (/\[(RecallDrill|ClauseLock)|Amoxicillin|Recall/i.test(title)) continue;
          jiraMap.set(String(issue.id), {
            id: String(issue.id),
            key: String(issue.key),
            title,
            status: String(issue.fields?.status?.name ?? "Open"),
            kind: "JIRA_WORK_ITEM",
          });
        }
      }
    } catch {
      // ignore on empty sites
    }
  }

  const confluencePages: RelatedItem[] = [];
  let confluenceSpaceKey: string | undefined;
  try {
    const spacesResp = await api.asApp().requestConfluence(route`/wiki/api/v2/spaces?limit=15`);
    if (spacesResp.ok) {
      const sJson = (await spacesResp.json()) as any;
      const allSpaces: any[] = sJson?.results ?? [];
      const chosen =
        allSpaces.find((s) => /DEV|ENG|SPEC|PRD|WEB/i.test(`${s.key ?? ""} ${s.name ?? ""}`)) ??
        allSpaces.find((s) => s.type === "global") ??
        allSpaces[0];
      if (chosen?.id) {
        confluenceSpaceKey = chosen.key ? String(chosen.key) : undefined;
        const pResp = await api.asApp().requestConfluence(
          route`/wiki/api/v2/spaces/${String(chosen.id)}/pages?limit=10&sort=-modified-date`,
        );
        if (pResp.ok) {
          const pJson = (await pResp.json()) as any;
          for (const p of pJson?.results ?? []) {
            const title = String(p.title ?? "Confluence page");
            if (/ClauseLock|RecallDrill/i.test(title)) continue;
            confluencePages.push({
              id: String(p.id),
              title,
              status: String(p.status ?? "current"),
              kind: "CONFLUENCE_PAGE",
              url: p._links?.webui ? String(p._links.webui) : undefined,
            });
          }
        }
      }
    }
  } catch {
    // Confluence may not be installed on every test tenant
  }

  const jiraItems = [...jiraMap.values()];
  const source: RegressionContext["source"] = twgOk
    ? confluencePages.length > 0
      ? "TEAMWORK_GRAPH_PLUS_REST"
      : "TEAMWORK_GRAPH"
    : "JIRA_JQL_FALLBACK";

  return {
    source,
    summary: twgOk
      ? `Teamwork Graph resolved ${jiraItems.length} related Jira issues and ${teams.size} teams alongside ${confluencePages.length} Confluence specs.`
      : `Cross-app lookup resolved ${jiraItems.length} Jira issues and ${confluencePages.length} Confluence specs.`,
    spaceAri,
    projectKey,
    confluenceSpaceKey,
    teams: [...teams],
    jiraItems,
    confluencePages,
  };
}
