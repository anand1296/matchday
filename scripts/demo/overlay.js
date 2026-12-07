// Injected into every page load while filming: a cursor, tap ripples, and a caption pill.
(() => {
  const css = `
    [data-testid="local-mode"]{display:none!important}
    #demo-cursor{position:fixed;z-index:2147483647;left:0;top:0;width:22px;height:22px;pointer-events:none;
      transform:translate(-3px,-2px);transition:transform .05s linear;filter:drop-shadow(0 1px 2px rgba(0,0,0,.35))}
    .demo-ripple{position:fixed;z-index:2147483646;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;
      background:rgba(79,70,229,.35);border:2px solid rgba(79,70,229,.7);pointer-events:none;animation:demoRipple .55s ease-out forwards}
    @keyframes demoRipple{from{transform:scale(.3);opacity:1}to{transform:scale(1.4);opacity:0}}
    #demo-caption{position:fixed;z-index:2147483645;left:0;right:0;margin:0 auto;width:fit-content;bottom:22px;transform:translateY(8px);
      max-width:min(92vw,760px);padding:10px 18px;border-radius:999px;background:rgba(15,23,42,.88);color:#fff;
      font:600 16px/1.35 system-ui,-apple-system,Segoe UI,sans-serif;text-align:center;pointer-events:none;
      opacity:0;transition:opacity .3s,transform .3s;box-shadow:0 6px 24px rgba(0,0,0,.25);border:1px solid rgba(255,255,255,.18)}
    #demo-caption.on{opacity:1;transform:translateY(0)}
    @media (max-width:500px){#demo-caption{font-size:14px;bottom:16px;border-radius:16px;padding:9px 14px;max-width:calc(100vw - 24px)}
      body:has([role="dialog"]) #demo-caption{top:12px;bottom:auto}}`;
  const boot = () => {
    if (document.getElementById("demo-style")) return;
    const style = document.createElement("style"); style.id = "demo-style"; style.textContent = css; document.head.appendChild(style);
    const caption = document.createElement("div"); caption.id = "demo-caption"; document.body.appendChild(caption);
    const text = sessionStorage.getItem("demo-caption"); if (text) { caption.textContent = text; caption.classList.add("on"); }
    if (!window.__demoTouch) {
      const cursor = document.createElement("div"); cursor.id = "demo-cursor";
      cursor.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M4 2l15 11-6.5 1.2L16 21l-3 1.4-3.4-6.8L4 20z" fill="#111" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg>';
      const pos = sessionStorage.getItem("demo-cursor"); if (pos) { const [x, y] = JSON.parse(pos); cursor.style.left = x + "px"; cursor.style.top = y + "px"; }
      document.body.appendChild(cursor);
      addEventListener("mousemove", (e) => { cursor.style.left = e.clientX + "px"; cursor.style.top = e.clientY + "px"; sessionStorage.setItem("demo-cursor", JSON.stringify([e.clientX, e.clientY])); }, true);
    }
    addEventListener("pointerdown", (e) => {
      const r = document.createElement("div"); r.className = "demo-ripple"; r.style.left = e.clientX + "px"; r.style.top = e.clientY + "px";
      document.body.appendChild(r); setTimeout(() => r.remove(), 600);
    }, true);
  };
  window.__demoCaption = (text) => {
    sessionStorage.setItem("demo-caption", text || "");
    const el = document.getElementById("demo-caption"); if (!el) return;
    if (!text) { el.classList.remove("on"); return; }
    el.classList.remove("on");
    setTimeout(() => { el.textContent = text; el.classList.add("on"); }, text && el.textContent ? 180 : 0);
  };
  if (document.readyState === "loading") addEventListener("DOMContentLoaded", boot); else boot();
})();
