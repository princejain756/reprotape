export const DEMO_SCENARIOS = {
  checkout: {
    id: "checkout",
    title: "Mobile Checkout Promo Overlap + HTTP 500",
    viewport: { width: 390, height: 844 },
    brokenPath: "/checkout-broken",
    fixedPath: "/checkout-fixed",
    actionSelector: "#complete-order-btn",
    actionLabel: "Click Complete Order",
    summary: "Sticky promo footer overlaps the Complete Order button on 390x844 mobile and POST /api/checkout returns HTTP 500 with an uncaught TypeError.",
  },
  pricing: {
    id: "pricing",
    title: "Desktop Pricing Overflow + Broken Badge Asset",
    viewport: { width: 1280, height: 800 },
    brokenPath: "/pricing-broken",
    fixedPath: "/pricing-fixed",
    actionSelector: "#annual-toggle",
    actionLabel: "Toggle Annual Billing",
    summary: "Oversized comparison bar causes horizontal viewport overflow and the Enterprise badge image fails to load (naturalWidth === 0).",
  },
  settings: {
    id: "settings",
    title: "Toast Overlay Intercepts Save Changes CTA",
    viewport: { width: 1280, height: 760 },
    brokenPath: "/settings-broken",
    fixedPath: "/settings-fixed",
    actionSelector: "#save-settings-btn",
    actionLabel: "Click Save Changes",
    summary: "A floating notification toast sits at z-index 999 directly on top of the Save Changes button, blocking clicks and emitting a console error.",
  },
};

function renderCheckoutPage(broken) {
  const bannerStyle = broken
    ? "position:fixed;left:0;right:0;bottom:0;height:132px;z-index:999;background:linear-gradient(135deg,#dc2626,#991b1b);color:#fff;padding:16px 18px;box-shadow:0 -10px 30px rgba(0,0,0,.4);"
    : "background:#1e293b;border:1px solid #334155;color:#e2e8f0;padding:12px 14px;border-radius:10px;margin-bottom:14px;";
  const footerSpacer = broken ? "padding-bottom:16px;" : "padding-bottom:32px;";
  const scriptBody = broken
    ? `document.getElementById('complete-order-btn').addEventListener('click', async () => {
         const res = await fetch('/api/checkout?mode=broken', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sku: 'PRO-YEAR' }) });
         if (!res.ok) {
           console.error('Checkout API failed:', res.status, 'order_service_timeout');
           setTimeout(() => { const payload = undefined; payload.receiptId.toUpperCase(); }, 20);
           document.getElementById('status-msg').textContent = 'Error 500: could not complete checkout.';
           document.getElementById('status-msg').style.color = '#f87171';
         }
       });`
    : `document.getElementById('complete-order-btn').addEventListener('click', async () => {
         const res = await fetch('/api/checkout?mode=fixed', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sku: 'PRO-YEAR' }) });
         const data = await res.json();
         document.getElementById('status-msg').textContent = 'Order confirmed: ' + data.orderId;
         document.getElementById('status-msg').style.color = '#34d399';
       });`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>ShopFlow Checkout (${broken ? "Broken Build" : "Patched Build"})</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;font-family:Inter,-apple-system,sans-serif;background:#0f172a;color:#f1f5f9;min-height:100vh;${footerSpacer}}
  .wrap{max-width:420px;margin:0 auto;padding:18px 16px}
  .brand{display:flex;justify-content:space-between;align-items:center;margin-bottom:16px}
  .logo{font-weight:800;font-size:17px;letter-spacing:-.02em}
  .badge{font-size:11px;padding:3px 9px;border-radius:99px;background:${broken ? "#450a0a" : "#064e3b"};color:${broken ? "#fca5a5" : "#6ee7b7"};border:1px solid ${broken ? "#7f1d1d" : "#065f46"}}
  .card{background:#111827;border:1px solid #1f2937;border-radius:14px;padding:16px;margin-bottom:14px}
  .row{display:flex;justify-content:space-between;margin:8px 0;font-size:13px;color:#cbd5e1}
  .total{display:flex;justify-content:space-between;border-top:1px solid #1f2937;margin-top:10px;padding-top:10px;font-weight:700;font-size:16px}
  label{display:block;font-size:12px;color:#94a3b8;margin-bottom:4px}
  input{width:100%;padding:10px 12px;border-radius:8px;border:1px solid #334155;background:#0b1220;color:#fff;font-size:14px;margin-bottom:10px}
  .cta{width:100%;padding:15px;border:0;border-radius:10px;background:#38bdf8;color:#082f49;font-size:15px;font-weight:800;cursor:pointer}
  .promo-cta{margin-top:8px;background:#fff;color:#991b1b;border:0;border-radius:8px;padding:7px 12px;font-weight:700;font-size:12px}
  #status-msg{margin-top:10px;font-size:13px;min-height:18px}
</style>
</head>
<body>
  <div class="wrap">
    <div class="brand">
      <div class="logo">ShopFlow Checkout</div>
      <span class="badge">${broken ? "Build #412 (Broken)" : "Build #418 (Fixed)"}</span>
    </div>
    <div class="card">
      <div style="font-weight:700;margin-bottom:8px">Order Summary</div>
      <div class="row"><span>Cloud Storage Pro (Annual)</span><span>$180.00</span></div>
      <div class="row"><span>Priority Support Add-on</span><span>$40.00</span></div>
      <div class="row"><span>Discount (WINTER15)</span><span style="color:#34d399">-$33.00</span></div>
      <div class="row"><span>Estimated Tax</span><span>$14.96</span></div>
      <div class="total"><span>Total Due</span><span>$201.96</span></div>
    </div>
    <div class="card">
      <label for="card-name">Cardholder Name</label>
      <input id="card-name" value="Asha Kulkarni" />
      <label for="email">Receipt Email</label>
      <input id="email" value="asha@example.com" />
      <label for="zip">Billing ZIP / Postal</label>
      <input id="zip" value="94107" />
    </div>
    <div class="card" style="padding:14px">
      <button id="complete-order-btn" class="cta" type="button" style="${broken ? "position:fixed;left:16px;right:16px;bottom:34px;z-index:20;width:calc(100% - 32px);" : ""}">Complete Order ($201.96)</button>
      <div id="status-msg"></div>
    </div>
    ${broken ? "" : `<div style="${bannerStyle}"><strong>Winter Promo Applied:</strong> 15% discount included in subtotal.</div>`}
  </div>
  ${broken ? `<div id="sticky-promo-banner" style="${bannerStyle}">
    <div style="font-weight:800;font-size:15px">Flash Sale: Save 20% Today Only</div>
    <div style="font-size:12px;opacity:.92;margin-top:4px">Upgrade your workspace bundle before midnight UTC.</div>
    <button id="promo-claim-btn" class="promo-cta" type="button">Claim Promo Code</button>
  </div>` : ""}
  <script>${scriptBody}</script>
</body>
</html>`;
}

function renderPricingPage(broken) {
  const wideStyle = broken ? "width:1620px;" : "width:100%;max-width:1120px;";
  const badImg = broken
    ? `<img id="enterprise-badge" src="/missing-badge-v2.png" alt="Enterprise Certified Badge" width="120" height="28" style="border:1px dashed #ef4444;border-radius:6px" />`
    : `<span id="enterprise-badge" style="display:inline-flex;align-items:center;padding:4px 10px;border-radius:6px;background:#064e3b;color:#6ee7b7;font-size:12px;font-weight:700">SOC2 Verified</span>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>GridPlan Pricing (${broken ? "Broken Build" : "Patched Build"})</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;font-family:Inter,-apple-system,sans-serif;background:#0f172a;color:#f1f5f9;padding:32px}
  .container{${wideStyle}margin:0 auto}
  .top{display:flex;justify-content:space-between;align-items:center;margin-bottom:28px}
  .plans{display:grid;grid-template-columns:repeat(3,${broken ? "510px" : "1fr"});gap:18px}
  .plan{background:#111827;border:1px solid #1f2937;border-radius:14px;padding:24px}
  .price{font-size:38px;font-weight:800;margin:10px 0}
  button{background:#38bdf8;color:#082f49;border:0;border-radius:8px;padding:10px 16px;font-weight:700;cursor:pointer}
</style>
</head>
<body>
  <div class="container">
    <div class="top">
      <div style="display:flex;align-items:center;gap:14px">
        <div><h1 style="margin:0;font-size:28px">GridPlan Pricing</h1><p style="margin:6px 0 0;color:#94a3b8">Transparent seat pricing for engineering teams.</p></div>
        ${badImg}
      </div>
      <div style="display:flex;align-items:center;gap:12px">
        <button id="annual-toggle" type="button">Billing: Monthly</button>
      </div>
    </div>
    <div class="plans">
      <div class="plan"><h3>Starter</h3><div class="price">$19</div><p style="color:#94a3b8">Up to 5 seats and basic CI checks.</p></div>
      <div class="plan" style="border-color:#38bdf8"><h3>Growth</h3><div class="price">$49</div><p style="color:#94a3b8">Unlimited repos, SSO, and priority support.</p></div>
      <div class="plan"><h3>Enterprise</h3><div class="price">$129</div><p style="color:#94a3b8">Dedicated VPC runners and SLA guarantees.</p></div>
    </div>
  </div>
  <script>
    const btn = document.getElementById('annual-toggle');
    let annual = false;
    btn.addEventListener('click', () => {
      annual = !annual;
      btn.textContent = annual ? 'Billing: Annual (-20%)' : 'Billing: Monthly';
      ${broken ? "console.error('Pricing hydration mismatch on annual toggle');" : ""}
    });
  </script>
</body>
</html>`;
}

function renderSettingsPage(broken) {
  const toastHtml = broken
    ? `<div id="blocking-toast" style="position:fixed;left:160px;bottom:24px;width:360px;height:102px;z-index:999;background:#b91c1c;color:#fff;border-radius:12px;padding:14px 16px;box-shadow:0 20px 50px rgba(0,0,0,.55)">
         <div style="font-weight:800">Maintenance Notice</div>
         <div style="font-size:12px;margin-top:3px;opacity:.92">Read-only window scheduled Sunday 02:00 UTC.</div>
       </div>`
    : `<div id="nonblocking-toast" style="position:fixed;right:48px;bottom:36px;width:340px;z-index:10;background:#1e293b;border:1px solid #334155;color:#e2e8f0;border-radius:10px;padding:12px 14px;font-size:12px">
         <strong style="color:#34d399">All set:</strong> Workspace changes save automatically.
       </div>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>TeamSpace Settings (${broken ? "Broken Build" : "Patched Build"})</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;font-family:Inter,-apple-system,sans-serif;background:#0f172a;color:#f1f5f9;min-height:100vh;padding:32px}
  .panel{max-width:960px;margin:0 auto;background:#111827;border:1px solid #1f2937;border-radius:14px;padding:24px}
  input{width:100%;padding:11px 12px;border-radius:8px;border:1px solid #334155;background:#0b1220;color:#fff;margin:6px 0 14px}
  #save-settings-btn{position:fixed;left:192px;bottom:96px;z-index:20;padding:16px 24px;border:0;border-radius:10px;background:#38bdf8;color:#082f49;font-weight:800;font-size:14px;cursor:pointer}
</style>
</head>
<body>
  <div class="panel">
    <h1 style="margin:0 0 6px;font-size:24px">Workspace Settings</h1>
    <p style="margin:0 0 20px;color:#94a3b8">Manage webhooks, retention policy, and release notifications.</p>
    <label>Workspace Name</label><input value="Northstar Checkout Platform" />
    <label>Webhook Endpoint</label><input value="https://hooks.example.com/releases" />
    <label>Alert Channel</label><input value="#checkout-deploys" />
    <div id="save-status" style="margin-top:8px;font-size:13px;color:#34d399"></div>
  </div>
  <button id="save-settings-btn" type="button">Save Changes</button>
  ${toastHtml}
  <script>
    document.getElementById('save-settings-btn').addEventListener('click', () => {
      ${broken ? "console.error('Save blocked or aborted: stale z-index state');" : "document.getElementById('save-status').textContent = 'Settings saved cleanly.';"}
    });
  </script>
</body>
</html>`;
}

export function handleDemoRoute(pathname, searchParams, method, res) {
  if (pathname === "/checkout-broken") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(renderCheckoutPage(true));
    return true;
  }
  if (pathname === "/checkout-fixed") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(renderCheckoutPage(false));
    return true;
  }
  if (pathname === "/pricing-broken") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(renderPricingPage(true));
    return true;
  }
  if (pathname === "/pricing-fixed") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(renderPricingPage(false));
    return true;
  }
  if (pathname === "/settings-broken") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(renderSettingsPage(true));
    return true;
  }
  if (pathname === "/settings-fixed") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(renderSettingsPage(false));
    return true;
  }
  if (pathname === "/missing-badge-v2.png") {
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("missing badge asset");
    return true;
  }
  if (pathname === "/api/checkout" && method === "POST") {
    const mode = searchParams.get("mode");
    if (mode === "broken") {
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "PAYMENT_GATEWAY_NULL_RECEIPT", message: "Order service threw unhandled exception" }));
    } else {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, orderId: "ORD-2026-9941" }));
    }
    return true;
  }
  return false;
}
