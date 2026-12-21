---
name: reprotape-mcp-skill
description: Reproduce Jira UI bugs in real headless Chromium via ReproTape and verify visual/network fixes.
---

# ReproTape External Agent Skill

Connect any A2A 1.0 compatible agent to `https://reprotape.prince.sh/a2a/json-rpc` (JSON-RPC 2.0 `SendMessage`, `SendStreamingMessage`, `GetTask`, `CancelTask`).
Use `POST /api/repro` for structured captures (`scenarioId`: `checkout`, `pricing`, `settings`, or a public HTTPS `customUrl`) and `GET /api/selftest` to verify warm Chrome health, SSRF blocking, and positive/negative oracle accuracy.
