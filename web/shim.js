// Brücke für eigenständige Konsolen-Spiele: statt eines Node-Servers reden sie direkt mit der Konsole (Eltern-Seite)
(() => {
  const P = window.parent, bus = P.EXT; if (!bus) return;
  let q = P.GFX || 1; const QK = 'kulQ' + location.pathname; if (q < 1) try { q = Math.min(q, +localStorage.getItem(QK) || q); } catch {}
  Object.defineProperty(window, 'devicePixelRatio', { get: () => q }); // schwache Beamer: kleiner rendern
  if (q < 1) { let n = 0, t0 = 0; const tick = t => { if (!document.hidden && ++n === 90) { const ms = (t - t0) / 90; n = 0; t0 = t; if (ms > 38 && t > 9000 && q > .36) { q = Math.max(.36, q * .84); try { localStorage.setItem(QK, q.toFixed(2)); } catch {} dispatchEvent(new Event('resize')); } } requestAnimationFrame(tick); }; requestAnimationFrame(t => { t0 = t; tick(t); }); }
  const rf = window.fetch.bind(window);
  window.fetch = (u, o) => String(u).endsWith('/info') ? Promise.resolve(new Response(JSON.stringify({ url: P.joinUrl || 'http://kein-wlan', qr: P.document.getElementById('qr').innerHTML }))) : rf(u, o);
  window.WebSocket = class {
    constructor() { this.readyState = 0; setTimeout(() => { this.readyState = 1; this.onopen && this.onopen({}); bus.attach(m => { if (m.m && m.m.t === 'start') bots(); this.onmessage && this.onmessage({ data: JSON.stringify(m) }); }); }, 0); }
    send(s) { bus.fromGame(JSON.parse(s)); }
    close() {}
  };
  // HEXFALL startet erst ab 2 Spielern: mit Bots auffüllen
  function bots() {
    const b = document.getElementById('btnBot'), c = document.getElementById('count');
    if (b && c && !document.getElementById('lobby').classList.contains('hidden')) for (let i = 0; i < 4 && parseInt(c.textContent) < 4; i++) b.click();
  }
  addEventListener('load', () => setTimeout(() => dispatchEvent(new Event('pointerdown')), 300)); // Ton freischalten
})();
