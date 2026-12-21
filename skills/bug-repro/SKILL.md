---
name: bug-repro
description: Reproduce UI bugs in real headless Chromium, detect hit-tested DOM click obstructions, and verify fixes with Playwright specs.
---

# ReproTape Bug Reproduction Skill

1. Call `reproduce-bug` with the Jira issue's staging URL or matching demo scenario (`checkout`, `pricing`, or `settings`).
2. Inspect returned `defects` for `INTERACTIVE_OVERLAP` (`VERIFIED_HIT_TEST`), `HORIZONTAL_OVERFLOW`, `BROKEN_IMAGE`, `HTTP_ERROR`, and `CONSOLE_ERROR`.
3. Call `correlate-regression` to identify related Jira tickets, owning teams, and linked Confluence specs from Atlassian Teamwork Graph.
4. Once patched, call `verify-fix` against the fixed build URL to confirm `VERIFIED_CLEAN` with zero defects before resolving the Jira issue.
