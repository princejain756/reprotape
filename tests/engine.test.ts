import test from "node:test";
import assert from "node:assert/strict";
import { isBlockedIp, validateTargetUrl } from "../server/ssrf.mjs";

test("SSRF guard blocks loopback, RFC1918, link-local metadata, and IPv6 private ranges", () => {
  assert.equal(isBlockedIp("127.0.0.1"), true);
  assert.equal(isBlockedIp("10.0.0.5"), true);
  assert.equal(isBlockedIp("172.16.10.2"), true);
  assert.equal(isBlockedIp("192.168.1.1"), true);
  assert.equal(isBlockedIp("169.254.169.254"), true);
  assert.equal(isBlockedIp("::1"), true);
  assert.equal(isBlockedIp("fc00::1"), true);
  assert.equal(isBlockedIp("93.184.216.34"), false);
});

test("validateTargetUrl allows self-hosted demo URLs and rejects metadata/http externals", async () => {
  const demo = await validateTargetUrl("https://demo.reprotape.prince.sh/checkout-broken");
  assert.equal(demo.ok, true);

  const meta = await validateTargetUrl("http://169.254.169.254/latest/meta-data/");
  assert.equal(meta.ok, false);

  const httpExt = await validateTargetUrl("http://example.com/");
  assert.equal(httpExt.ok, false);
});

test("live ReproTape endpoint passes /api/selftest and rejects unauthenticated A2A calls", async () => {
  const selfRes = await fetch("https://reprotape.prince.sh/api/selftest");
  assert.equal(selfRes.status, 200);
  const selfJson: any = await selfRes.json();
  assert.equal(selfJson.ok, true);
  assert.equal(selfJson.passed, 4);

  const a2aRes = await fetch("https://reprotape.prince.sh/a2a/json-rpc", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "GetTask", params: { id: "missing" } }),
  });
  assert.equal(a2aRes.status, 401);
});
