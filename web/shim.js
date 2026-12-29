// Brücke für eigenständige Konsolen-Spiele: statt eines Node-Servers reden sie direkt mit der Konsole (Eltern-Seite)
(() => {
  const P = window.parent, bus = P.EXT; if (!bus) return;
  Object.defineProperty(window, 'devicePixelRatio', { get: () => P.GFX || 1 }); // schwache Beamer: kleiner rendern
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
