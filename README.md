# ReproTape

Autonomous headless Chromium bug-reproduction, hit-tested visual diff curtain, and Atlassian Forge Assignable Agent (`rovo:agentConnector` A2A 1.0 + `rovo:agent`) for **Codegeist 2026** (`Apps for Software Teams` + `Best Agents - Rovo/Assignable agents`).

![ReproTape Hero Cover](assets/reprotape-cover-16x9.png)

## Why We Built ReproTape

Software teams lose hours every sprint bouncing vague UI bug tickets ("Checkout CTA overlaps on mobile after promo banner") between QA, frontend, and product. Pure serverless extensions cannot launch a real browser, and pure LLM chat guesses at CSS bugs without executing the page.

ReproTape runs a real **Google Chrome / Playwright** engine behind an Atlassian **A2A 1.0 JSON-RPC** (`rovo:agentConnector`) remote agent and **Rovo Agent** (`rovo:agent` + `rovo:skill` + `rovo:action`), returning verifiable visual and runtime evidence straight into Jira:

- **Interactive Before / After Visual Split-Curtain**: Drag the divider comparing real broken vs fixed Chromium captures side-by-side inside the Jira Issue Panel and Global Studio.
- **Hit-Tested Interactive Overlap Oracle**: Uses `document.elementsFromPoint()` at 3 sample coordinates across every visible interactive control (`button`, `a[href]`, `[role="button"]`, `input[type="submit"]`) so only genuine click-blocking overlays trigger `INTERACTIVE_OVERLAP` (`VERIFIED_HIT_TEST`) with exact overlap area in `px²` and `z-index` values.
- **Runtime & Network Proof**: Captures real `pageerror` exceptions, `console.error` messages, horizontal viewport overflow, broken `<img>` assets (`naturalWidth === 0`), and HTTP `>= 400` responses into a clickable 3-step filmstrip.
- **One-Click Playwright Repro (`.spec.ts`)**: Generates a runnable regression test tailored to the captured viewport, selector, and defects.
- **3-Button Proof Triad**:
  1. `Reproduce Bug (Broken Build)` (runs live Chrome on any of 3 self-hosted scenarios: Checkout Mobile, Pricing Desktop, Settings Overlay)
  2. `Verify Fix (Clean Pass)` (proves zero false alarms against the patched build)
  3. `Live Hop-by-Hop Self-Test` (checks warm Chrome process, SSRF metadata IP guard, positive oracle, and negative oracle end-to-end)
- **Teamwork Graph & Confluence Correlation**: Surfaces related Jira tickets and Confluence specs for the active project and posts concise proof comments directly back onto the Jira issue.

## Security & Reliability Guardrails

- **FIT JWT Validation**: `/a2a/json-rpc` validates Atlassian Forge Invocation Tokens against Atlassian's JWKS (`https://forge.cdn.prod.atlassian-dev.net/.well-known/jwks.json`) pinned to `FORGE_APP_ID`.
- **SSRF IP Protection**: `server/ssrf.mjs` resolves DNS and blocks loopback, RFC1918 private networks, link-local cloud metadata (`169.254.169.254`), and private IPv6 ranges.
- **Graceful Bot-Wall / Timeout Handling**: External URLs returning HTTP `401`/`403`/`429`, WAF challenges, or timeouts return a structured `BLOCKED_OR_TIMEOUT` diagnostic card with optional partial screenshot instead of hanging.
- **Bounded Concurrency**: Warm Chrome instance with per-request incognito `BrowserContext` cleanup and max concurrency `2`.

## Live Endpoints & Demo Scenarios

- **Public Demo Video (YouTube)**: [https://www.youtube.com/watch?v=yhU2M5QGsro](https://www.youtube.com/watch?v=yhU2M5QGsro) (`2m 02s`, 1080p interactive walkthrough, voiced by Prince Jain)
- Remote Agent Base URL: `https://reprotape.prince.sh`
- Health Check: `https://reprotape.prince.sh/health`
- Live Self-Test: `https://reprotape.prince.sh/api/selftest`
- A2A 1.0 JSON-RPC Endpoint: `https://reprotape.prince.sh/a2a/json-rpc`
- Self-Hosted Broken vs Fixed Demo Targets:
  - Checkout Mobile (`390x844`): `https://demo.reprotape.prince.sh/checkout-broken` vs `/checkout-fixed`
  - Pricing Desktop (`1280x800`): `https://demo.reprotape.prince.sh/pricing-broken` vs `/pricing-fixed`
  - Settings Overlay (`1280x760`): `https://demo.reprotape.prince.sh/settings-broken` vs `/settings-fixed`

## Gallery

| Checkout Mobile Split Curtain | Pricing Desktop Overflow + Broken Badge |
|---|---|
| ![Checkout Curtain](assets/screen-checkout-curtain.png) | ![Pricing Desktop](assets/screen-pricing-desktop.png) |

| Settings Toast Blocking CTA | Verify Fix + Self-Test 4/4 PASS |
|---|---|
| ![Settings Overlay](assets/screen-settings-overlay.png) | ![Verify Clean](assets/screen-verify-clean.png) |

## Local Verification & Deploy

```bash
npm install
(cd static/studio && npm install)
npm test          # SSRF + live /api/selftest + A2A FIT auth guard
npx tsc --noEmit  # Strict TypeScript check
npm run build:ui  # Vite production build
forge lint
forge deploy -e development
forge deploy -e production
```

Licensed under the Apache License 2.0.
