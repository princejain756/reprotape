export const DEMO_SCENARIOS = {
  checkout: {
    id: "checkout",
    title: "Mobile checkout promo overlaps CTA",
    viewport: { width: 390, height: 680 },
    brokenPath: "/checkout-broken",
    fixedPath: "/checkout-fixed",
    actionSelector: "#complete-order-btn",
    actionLabel: "Click Complete order",
    summary: "Sticky flash-sale banner covers the Complete order button on 390x680 mobile and POST /api/checkout returns HTTP 500.",
  },
  pricing: {
    id: "pricing",
    title: "Pricing overflow and broken badge image",
    viewport: { width: 1280, height: 760 },
    brokenPath: "/pricing-broken",
    fixedPath: "/pricing-fixed",
    actionSelector: "#annual-toggle",
    actionLabel: "Toggle annual billing",
    summary: "Wide comparison table pushes page past 1280px and the Enterprise trust badge image fails to load.",
  },
  settings: {
    id: "settings",
    title: "Maintenance toast blocks Save changes",
    viewport: { width: 1280, height: 760 },
    brokenPath: "/settings-broken",
    fixedPath: "/settings-fixed",
    actionSelector: "#save-settings-btn",
    actionLabel: "Click Save changes",
    summary: "Floating maintenance toast at z-index 999 covers Save changes at z-index 20 and emits a console error.",
  },
};

function renderCheckoutPage(broken) {
  const scriptBody = broken
    ? `document.getElementById('complete-order-btn').addEventListener('click', async () => {
         const res = await fetch('/api/checkout?mode=broken', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sku: 'PRO-YEAR' }) });
         if (!res.ok) {
           console.error('Checkout API failed:', res.status, 'order_service_timeout');
           setTimeout(() => { const payload = undefined; payload.receiptId.toUpperCase(); }, 20);
           const el = document.getElementById('status-msg');
           el.textContent = 'HTTP 500: could not complete checkout.';
           el.style.color = '#C9372C';
         }
       });`
    : `document.getElementById('complete-order-btn').addEventListener('click', async () => {
         const res = await fetch('/api/checkout?mode=fixed', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sku: 'PRO-YEAR' }) });
         const data = await res.json();
         const el = document.getElementById('status-msg');
         el.textContent = 'Order confirmed: ' + data.orderId;
         el.style.color = '#1F8455';
       });`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>ShopFlow Checkout (${broken ? "Broken" : "Fixed"})</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:#FFFFFF;color:#0F172A;min-height:100vh}
  .topbar{display:flex;justify-content:space-between;align-items:center;padding:12px 16px;border-bottom:1px solid #E2E8F0;background:#FFFFFF}
  .logo{font-weight:700;font-size:15px;letter-spacing:-0.02em;color:#0F172A}
  .ver{font-size:11px;font-weight:600;padding:2px 8px;border-radius:4px;border:1px solid ${broken ? "#FECACA" : "#BBF7D0"};background:${broken ? "#FFECEB" : "#E3FCEF"};color:${broken ? "#C9372C" : "#1F8455"}}
  .wrap{padding:14px 16px 24px}
  .card{background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;padding:12px 14px;margin-bottom:12px}
  .card-title{font-size:12px;font-weight:600;color:#0F172A;margin:0 0 8px}
  .row{display:flex;justify-content:space-between;margin:5px 0;font-size:12.5px;color:#475569;font-variant-numeric:tabular-nums}
  .row .amt{color:#0F172A;font-weight:500}
  .row .disc{color:#1F8455;font-weight:600}
  .total{display:flex;justify-content:space-between;border-top:1px solid #CBD5E1;margin-top:8px;padding-top:8px;font-weight:700;font-size:14px;color:#0F172A;font-variant-numeric:tabular-nums}
  .form-card{background:#FFFFFF;border:1px solid #E2E8F0;border-radius:8px;padding:12px 14px;margin-bottom:12px}
  label{display:block;font-size:11.5px;font-weight:600;color:#334155;margin-bottom:3px}
  input{width:100%;padding:8px 10px;border-radius:6px;border:1px solid #CBD5E1;background:#FFFFFF;color:#0F172A;font-size:13px;margin-bottom:8px}
  input:last-child{margin-bottom:0}
  .cta{width:100%;padding:13px 16px;border:0;border-radius:6px;background:#4F46E5;color:#FFFFFF;font-size:14px;font-weight:600;cursor:pointer}
  #status-msg{margin-top:8px;font-size:12px;font-weight:600;min-height:16px}
  .promo-inline{margin-top:10px;background:#F1F5F9;border:1px solid #CBD5E1;border-radius:6px;padding:10px 12px;display:flex;justify-content:space-between;align-items:center;font-size:12px;color:#334155}
  .promo-inline strong{color:#0F172A}
  .promo-sticky{position:fixed;left:0;right:0;bottom:0;height:112px;z-index:999;background:#DC2626;color:#FFFFFF;padding:12px 16px;border-top:2px solid #991B1B}
  .promo-title{font-weight:700;font-size:14px;margin:0}
  .promo-copy{font-size:12px;margin:3px 0 8px;color:#FEE2E2}
  .promo-btn{background:#FFFFFF;color:#991B1B;border:0;border-radius:5px;padding:6px 12px;font-weight:700;font-size:12px}
</style>
</head>
<body>
  <div class="topbar">
    <div class="logo">ShopFlow Checkout</div>
    <span class="ver">${broken ? "Build 412" : "Build 418"}</span>
  </div>
  <div class="wrap">
    <div class="card">
      <div class="card-title">Order summary</div>
      <div class="row"><span>Cloud Storage Pro (Annual)</span><span class="amt">$180.00</span></div>
      <div class="row"><span>Priority Support Add-on</span><span class="amt">$40.00</span></div>
      <div class="row"><span>Discount (WINTER15)</span><span class="disc">-$33.00</span></div>
      <div class="row"><span>Estimated tax</span><span class="amt">$14.96</span></div>
      <div class="total"><span>Total due</span><span>$201.96</span></div>
    </div>
    <div class="form-card">
      <label for="card-name">Cardholder name</label>
      <input id="card-name" value="Asha Kulkarni" />
      <label for="email">Receipt email</label>
      <input id="email" value="asha@northstar.io" />
      <label for="zip">Billing postal code</label>
      <input id="zip" value="94107" />
    </div>
    <div>
      <button id="complete-order-btn" class="cta" type="button" style="${broken ? "position:fixed;left:16px;right:16px;bottom:34px;z-index:20;width:calc(100% - 32px);" : ""}">Complete order ($201.96)</button>
      <div id="status-msg"></div>
    </div>
    ${broken ? "" : `<div class="promo-inline"><span><strong>Winter promo applied</strong> &nbsp;15% off subtotal</span><span style="color:#1F8455;font-weight:600">Saved $33</span></div>`}
  </div>
  ${broken ? `<div id="sticky-promo-banner" class="promo-sticky">
    <div class="promo-title">Flash sale: Save 20% today only</div>
    <div class="promo-copy">Upgrade your workspace bundle before midnight UTC.</div>
    <button id="promo-claim-btn" class="promo-btn" type="button">Claim promo code</button>
  </div>` : ""}
  <script>${scriptBody}</script>
</body>
</html>`;
}

function renderPricingPage(broken) {
  const wrapWidth = broken ? "width:1620px;" : "width:100%;max-width:1160px;";
  const gridCols = broken ? "grid-template-columns:repeat(3,510px);" : "grid-template-columns:repeat(3,1fr);";
  const badgeHtml = broken
    ? `<img id="enterprise-badge" src="/missing-badge-v2.png" alt="Enterprise badge" width="128" height="32" style="display:block;border:1px solid #C9372C;border-radius:4px;background:#FFECEB;color:#C9372C;font-size:11px" />`
    : `<span id="enterprise-badge" style="display:inline-flex;align-items:center;height:32px;padding:0 10px;border-radius:4px;border:1px solid #BBF7D0;background:#E3FCEF;color:#1F8455;font-size:12px;font-weight:600">SOC 2 Verified</span>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>GridPlan Pricing (${broken ? "Broken" : "Fixed"})</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:#FFFFFF;color:#0F172A}
  .nav{border-bottom:1px solid #E2E8F0;padding:14px 32px;display:flex;justify-content:space-between;align-items:center;background:#F8FAFC}
  .brand{font-weight:700;font-size:16px;letter-spacing:-0.02em;color:#0F172A}
  .nav-links{display:flex;gap:24px;font-size:13px;color:#475569}
  .container{${wrapWidth}margin:0 auto;padding:28px 32px 36px}
  .top{display:flex;justify-content:space-between;align-items:flex-end;margin-bottom:24px;gap:16px}
  h1{margin:0;font-size:28px;letter-spacing:-0.03em;color:#0F172A}
  .sub{margin:6px 0 0;font-size:14px;color:#475569}
  .hdr-left{display:flex;align-items:center;gap:16px}
  .toggle{background:#0C66E4;color:#FFFFFF;border:0;border-radius:6px;padding:9px 14px;font-size:13px;font-weight:600;cursor:pointer;white-space:nowrap}
  .plans{display:grid;${gridCols}gap:18px;margin-bottom:24px}
  .plan{background:#FFFFFF;border:1px solid #CBD5E1;border-radius:8px;padding:20px}
  .plan.featured{border:2px solid #0C66E4;background:#F8FBFF}
  .plan-head{display:flex;justify-content:space-between;align-items:center}
  .plan h3{margin:0;font-size:16px;color:#0F172A}
  .pop{font-size:11px;font-weight:600;background:#E9F2FF;color:#0C66E4;padding:2px 8px;border-radius:4px}
  .price{font-size:36px;font-weight:700;margin:10px 0 4px;font-variant-numeric:tabular-nums;color:#0F172A}
  .price span{font-size:13px;font-weight:500;color:#64748B}
  .plan p{margin:0 0 12px;font-size:13px;color:#475569}
  ul{margin:0;padding:0;list-style:none;border-top:1px solid #E2E8F0;padding-top:12px}
  li{font-size:12.5px;color:#334155;padding:4px 0}
  table{width:100%;border-collapse:collapse;border:1px solid #E2E8F0;border-radius:8px;font-size:13px}
  th,td{padding:10px 14px;text-align:left;border-bottom:1px solid #E2E8F0}
  th{background:#F8FAFC;font-weight:600;color:#334155;font-size:12px}
  td{color:#475569}
  tr:last-child td{border-bottom:0}
</style>
</head>
<body>
  <div class="nav">
    <div class="brand">GridPlan</div>
    <div class="nav-links"><span>Product</span><span>Pricing</span><span>Security</span><span>Docs</span></div>
  </div>
  <div class="container">
    <div class="top">
      <div class="hdr-left">
        <div>
          <h1>GridPlan Pricing</h1>
          <p class="sub">Predictable seat pricing for engineering organizations.</p>
        </div>
        ${badgeHtml}
      </div>
      <button id="annual-toggle" class="toggle" type="button">Billing: Monthly</button>
    </div>
    <div class="plans">
      <div class="plan">
        <div class="plan-head"><h3>Starter</h3></div>
        <div class="price">$19<span> / seat</span></div>
        <p>For small teams shipping their first CI checks.</p>
        <ul><li>Up to 5 seats</li><li>1,000 build minutes / mo</li><li>Standard email support</li></ul>
      </div>
      <div class="plan featured">
        <div class="plan-head"><h3>Growth</h3><span class="pop">Most popular</span></div>
        <div class="price">$49<span> / seat</span></div>
        <p>Unlimited repositories, SSO, and priority support.</p>
        <ul><li>Up to 50 seats</li><li>10,000 build minutes / mo</li><li>SAML SSO and audit logs</li></ul>
      </div>
      <div class="plan">
        <div class="plan-head"><h3>Enterprise</h3></div>
        <div class="price">$129<span> / seat</span></div>
        <p>Dedicated VPC runners and uptime SLA guarantees.</p>
        <ul><li>Unlimited seats</li><li>Dedicated Linux runners</li><li>99.95% SLA and SOC 2</li></ul>
      </div>
    </div>
    <table>
      <thead><tr><th>Capability</th><th>Starter</th><th>Growth</th><th>Enterprise</th></tr></thead>
      <tbody>
        <tr><td>Audit log retention</td><td>30 days</td><td>1 year</td><td>7 years</td></tr>
        <tr><td>Concurrent Chromium jobs</td><td>2</td><td>10</td><td>Unlimited</td></tr>
        <tr><td>Role-based access controls</td><td>Basic</td><td>Custom roles</td><td>SCIM + custom</td></tr>
      </tbody>
    </table>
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
    ? `<div id="blocking-toast" style="position:fixed;left:256px;bottom:24px;width:360px;height:86px;z-index:999;background:#FFF7D6;color:#172B4D;border:2px solid #D97706;border-radius:8px;padding:12px 14px">
         <div style="font-weight:700;font-size:13px;color:#974F0C">Maintenance notice</div>
         <div style="font-size:12px;margin-top:3px;color:#44546F">Read-only window scheduled Sunday 02:00 UTC.</div>
       </div>`
    : `<div id="nonblocking-toast" style="position:fixed;right:24px;top:72px;width:320px;z-index:10;background:#E3FCEF;color:#172B4D;border:1px solid #1F8455;border-radius:8px;padding:10px 14px;font-size:12.5px">
         <strong style="color:#1F8455">All changes saved</strong><span style="color:#44546F"> &nbsp;Synced cleanly.</span>
       </div>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>TeamSpace Settings (${broken ? "Broken" : "Fixed"})</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:#F7F8FA;color:#172B4D;min-height:100vh}
  .top{height:52px;background:#FFFFFF;border-bottom:1px solid #D9DEE6;display:flex;align-items:center;justify-content:space-between;padding:0 24px}
  .brand{font-weight:700;font-size:15px;color:#172B4D}
  .shell{display:grid;grid-template-columns:220px 1fr;min-height:calc(100vh - 52px)}
  .nav{background:#F1F5F9;border-right:1px solid #D9DEE6;padding:16px 12px}
  .nav-item{padding:8px 10px;border-radius:6px;font-size:13px;color:#44546F;margin-bottom:4px;font-weight:500}
  .nav-item.active{background:#FFFFFF;color:#0C66E4;font-weight:600;border:1px solid #D9DEE6}
  .main{padding:28px 36px 96px;max-width:760px}
  h1{margin:0 0 4px;font-size:22px;letter-spacing:-0.02em}
  .sub{margin:0 0 22px;font-size:13px;color:#6B778C}
  .card{background:#FFFFFF;border:1px solid #D9DEE6;border-radius:8px;padding:20px 22px}
  label{display:block;font-size:12px;font-weight:600;color:#172B4D;margin-bottom:4px}
  input{width:100%;padding:9px 11px;border-radius:6px;border:1px solid #B8C2D1;background:#FFFFFF;color:#172B4D;font-size:13px;margin-bottom:16px}
  #save-status{margin-top:8px;font-size:13px;font-weight:600;color:#1F8455;min-height:18px}
  #save-settings-btn{position:fixed;left:280px;bottom:48px;z-index:20;padding:11px 22px;border:0;border-radius:6px;background:#0C66E4;color:#FFFFFF;font-weight:600;font-size:13.5px;cursor:pointer}
</style>
</head>
<body>
  <div class="top">
    <div class="brand">TeamSpace</div>
    <span style="font-size:12px;color:#6B778C">Northstar Engineering</span>
  </div>
  <div class="shell">
    <aside class="nav">
      <div class="nav-item active">General</div>
      <div class="nav-item">Webhooks</div>
      <div class="nav-item">Alert channels</div>
      <div class="nav-item">Retention policy</div>
      <div class="nav-item">Audit logs</div>
    </aside>
    <main class="main">
      <h1>Workspace settings</h1>
      <p class="sub">Manage deployment webhooks, retention rules, and release notifications.</p>
      <div class="card">
        <label for="ws-name">Workspace name</label>
        <input id="ws-name" value="Northstar Checkout Platform" />
        <label for="ws-hook">Webhook endpoint</label>
        <input id="ws-hook" value="https://hooks.northstar.io/releases" />
        <label for="ws-chan">Alert channel</label>
        <input id="ws-chan" value="#checkout-deploys" />
        <label for="ws-ret">Retention window</label>
        <input id="ws-ret" value="90 days (EU + US)" />
        <div id="save-status"></div>
      </div>
    </main>
  </div>
  <button id="save-settings-btn" type="button">Save changes</button>
  ${toastHtml}
  <script>
    document.getElementById('save-settings-btn').addEventListener('click', () => {
      ${broken ? "console.error('Save blocked or aborted: stale z-index state');" : "document.getElementById('save-status').textContent = 'All changes saved cleanly.';"}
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
