import dns from "node:dns/promises";
import net from "node:net";

const ALLOWED_LOCAL_DEMO_HOSTS = new Set(["demo.reprotape.prince.sh"]);

function isPrivateIPv4(ip) {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateIPv6(ip) {
  const low = ip.toLowerCase();
  if (low === "::1" || low === "::" || low.startsWith("fc") || low.startsWith("fd") || low.startsWith("fe80")) {
    return true;
  }
  if (low.startsWith("::ffff:")) {
    return isPrivateIPv4(low.slice(7));
  }
  return false;
}

export function isBlockedIp(ip) {
  const kind = net.isIP(ip);
  if (kind === 4) return isPrivateIPv4(ip);
  if (kind === 6) return isPrivateIPv6(ip);
  return true;
}

export async function validateTargetUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || "").trim());
  } catch {
    return { ok: false, reason: "Invalid URL format." };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, reason: "Only https:// or http:// URLs are allowed." };
  }
  const host = parsed.hostname.toLowerCase();
  if (ALLOWED_LOCAL_DEMO_HOSTS.has(host)) {
    return { ok: true, url: parsed.toString(), isDemo: true, host };
  }
  if (parsed.protocol !== "https:") {
    return { ok: false, reason: "External URLs must use https://." };
  }
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
    return { ok: false, reason: "Local/internal hostnames are blocked by SSRF policy." };
  }
  if (net.isIP(host)) {
    if (isBlockedIp(host)) {
      return { ok: false, reason: "Private or loopback IP addresses are blocked by SSRF policy." };
    }
    return { ok: true, url: parsed.toString(), isDemo: false, host };
  }
  try {
    const records = await dns.lookup(host, { all: true, verbatim: true });
    if (!records.length) {
      return { ok: false, reason: `DNS lookup returned no addresses for ${host}.` };
    }
    for (const rec of records) {
      if (isBlockedIp(rec.address)) {
        return { ok: false, reason: `Resolved IP ${rec.address} for ${host} is blocked by SSRF policy.` };
      }
    }
    return { ok: true, url: parsed.toString(), isDemo: false, host };
  } catch (err) {
    return { ok: false, reason: `DNS resolution failed for ${host}: ${err.message}` };
  }
}
