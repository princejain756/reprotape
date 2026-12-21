# ReproTape Privacy Policy

Last updated: December 21, 2026

ReproTape processes Jira issue metadata (key, summary, description URLs), Confluence page titles, and target URLs submitted explicitly by the user to run ephemeral headless Chromium captures.

- **No persistent storage of target page data**: Each capture runs inside an isolated incognito browser context that is closed immediately after returning screenshot frames, DOM overlap metrics, console errors, and HTTP status metadata.
- **Authentication**: Requests from Atlassian Forge to the A2A 1.0 endpoint (`https://reprotape.prince.sh/a2a/json-rpc`) are authenticated using Atlassian Forge Invocation Tokens (FIT).
- **Network safety**: Private, loopback, and cloud metadata IP ranges are blocked by the server-side SSRF policy.
- **No third-party ad trackers or telemetry**: ReproTape does not sell, share, or train external models on customer Jira or Confluence content.

Contact: `princejain756@gmail.com`
