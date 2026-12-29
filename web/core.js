const M={},C={};const require=n=>{n=n.replace('./','');if(!C[n]){const m={exports:{}};C[n]=m;M[n](m,m.exports,require);}return C[n].exports;};
const Buffer={from:a=>({toString:()=>{let s='';for(const v of a)s+=String.fromCharCode(v);return s;}})};
M['bombe']=(module,exports,require)=>{
// Bomben-Fangen: Wer die Bombe hat, gibt sie durch Berühren weiter. Wer sie beim Knall hält, ist raus.
const { vec, move, collide, dashDir, roundOver } = require('./util');

const G = { R: 380, BALL: 26, ACC: 1500, ACC_BOMB: 1800, FRIC: 2.6, DASH: 650, DASH_CD: 2,
            FUSE_MIN: 7, FUSE_MAX: 14, PASS_CD: 0.6 };

module.exports = {
  id: 'bombe', name: 'Bomben-Fangen', icon: '💣', desc: 'Bombe weitergeben – wer sie beim Knall hat, fliegt',
  create(ctx) {
    const pl = new Map();
    let st = 'countdown', t = 0, w = 0, holder = 0, fuse = 0, fuseT = 1, sincePass = 9;
    const alive = () => [...pl.values()].filter(o => o.alive);

    const newBomb = () => {
      const a = alive();
      holder = a.length ? a[Math.floor(Math.random() * a.length)].p.id : 0;
      fuse = 0; fuseT = G.FUSE_MIN + Math.random() * (G.FUSE_MAX - G.FUSE_MIN); sincePass = 9;
    };
    const spawnAll = () => {
      const all = [...pl.values()], off = Math.random() * Math.PI * 2;
      all.forEach((o, i) => {
        const a = off + (i / all.length) * Math.PI * 2;
        Object.assign(o, { x: Math.cos(a) * G.R * 0.6, y: Math.sin(a) * G.R * 0.6, vx: 0, vy: 0, alive: true, cd: 0 });
      });
    };
    const newRound = () => { st = 'countdown'; t = 0; w = 0; holder = 0; spawnAll(); };
    const pass = (from, to) => {
      if (sincePass < G.PASS_CD || !to.alive) return;
      holder = to.p.id; sincePass = 0;
      ctx.ev({ k: 'pass', x: Math.round((from.x + to.x) / 2), y: Math.round((from.y + to.y) / 2) });
    };

    return {
      join(p) {
        pl.set(p.id, { p, x: 0, y: 0, vx: 0, vy: 0, ix: 0, iy: 0, cd: 0, alive: false });
        if (st === 'countdown') spawnAll();
      },
      leave(p) { pl.delete(p.id); },
      input(p, m) {
        const o = pl.get(p.id);
        if (!o) return;
        if (m.t === 'in') [o.ix, o.iy] = vec(m);
        else if (m.t === 'btn' && o.alive && o.cd === 0 && st !== 'countdown') {
          const [ux, uy] = dashDir(o);
          o.vx += ux * G.DASH; o.vy += uy * G.DASH; o.cd = G.DASH_CD;
          ctx.ev({ k: 'dash', x: Math.round(o.x), y: Math.round(o.y), c: o.p.color });
        }
      },
      tick(dt) {
        t += dt; sincePass += dt;
        const all = [...pl.values()];
        if (st === 'countdown') { if (all.length && t >= 3) { st = 'play'; t = 0; newBomb(); ctx.ev({ k: 'go' }); } }
        else if (st === 'play') {
          const h = pl.get(holder);
          if (!h || !h.alive) newBomb();
          fuse += dt;
          if (fuse >= fuseT) {
            const hb = pl.get(holder);
            if (hb) { hb.alive = false; ctx.ev({ k: 'boom', x: Math.round(hb.x), y: Math.round(hb.y), c: hb.p.color }); }
            const a = alive();
            if (roundOver(a.length, all.length)) {
              if (all.length >= 2 && a[0]) { w = a[0].p.id; ctx.star(a[0].p); ctx.ev({ k: 'win' }); }
              st = 'over'; t = 0; holder = 0;
            } else newBomb();
          }
        } else if (st === 'over' && t >= 4) newRound();

        const a = alive();
        for (const o of a) {
          o.cd = Math.max(0, o.cd - dt);
          if (st === 'countdown') { o.vx = o.vy = 0; continue; }
          move(o, dt, o.p.id === holder ? G.ACC_BOMB : G.ACC, G.FRIC);
          const d = Math.hypot(o.x, o.y), max = G.R - G.BALL; // Bande
          if (d > max) {
            const nx = o.x / d, ny = o.y / d, vn = o.vx * nx + o.vy * ny;
            o.x = nx * max; o.y = ny * max;
            if (vn > 0) { o.vx -= 1.6 * vn * nx; o.vy -= 1.6 * vn * ny; }
          }
        }
        collide(a, G.BALL, 90, (x, y, rel) => {
          if (st !== 'play') return;
          if (x.p.id === holder) pass(x, y); else if (y.p.id === holder) pass(y, x);
          if (rel > 200) ctx.ev({ k: 'bump', x: Math.round((x.x + y.x) / 2), y: Math.round((x.y + y.y) / 2), s: Math.round(rel) });
        });
      },
      view() {
        return { st, t: +t.toFixed(2), w, R: G.R, B: G.BALL, holder, f: st === 'play' ? +(fuse / fuseT).toFixed(3) : 0,
          balls: alive().map(o => ({ id: o.p.id, x: Math.round(o.x), y: Math.round(o.y), d: o.cd > 0 ? 0 : 1 })) };
      },
      pad(p) {
        const o = pl.get(p.id), isAlive = !!(o && o.alive), has = st === 'play' && holder === p.id;
        const txt = st === 'countdown' ? `Gleich geht's los: ${Math.max(1, Math.ceil(3 - t))}`
          : st === 'play' ? (has ? '💣 DU HAST DIE BOMBE! Berühr jemanden!' : isAlive ? 'Lauf weg vor der Bombe! 🏃' : '💥 Boom – nächste Runde gleich')
          : (w === p.id ? '🏆 Überlebt! +1 ⭐' : 'Runde vorbei');
        return { lay: 'stick', btn: 'DASH', cd: o ? +(o.cd / G.DASH_CD).toFixed(2) : 0, txt,
                 bg: has ? '#ff3838' : isAlive ? p.color : '#333', flash: has };
      },
    };
  },
};

};
M['farbe']=(module,exports,require)=>{
// Farbchaos (Stroop-Test): Drück die FARBE, in der das Wort geschrieben ist – nicht das, was da steht!
// Ab Runde 4 dreht sich manchmal die Regel: dann zählt das WORT.
// Punkte: richtig +1, schnellste richtige +1 extra (+1 ⭐), falsch −1.
const N = 15, TIME = 4, REVEAL = 1.8, FINAL = 7;
const COLS = [['ROT', '#e74c3c'], ['BLAU', '#3498db'], ['GELB', '#f1c40f'], ['GRÜN', '#2ecc71']]; // = Reihenfolge der Handy-Knöpfe

module.exports = {
  id: 'farbe', name: 'Farbchaos', icon: '🎨', desc: 'Drück die FARBE, nicht das Wort',
  create(ctx) {
    const ps = new Map();
    let st = 'countdown', t = 0, qi = -1, cur = null, askedAt = 0, fastId = 0;

    const start = () => { qi = -1; cur = null; st = 'countdown'; t = 0; for (const o of ps.values()) o.pts = 0; };
    const next = () => {
      qi++; t = 0; fastId = 0;
      if (qi >= N) { st = 'final'; ctx.ev({ k: 'win' }); ctx.flush(); return; }
      const word = Math.floor(Math.random() * 4);
      let ink = Math.floor(Math.random() * 3); if (ink >= word) ink++; // Schriftfarbe ≠ Wort
      const rule = qi >= 3 && Math.random() < 0.3 ? 'wort' : 'farbe';
      cur = { word, ink, rule, ok: rule === 'farbe' ? ink : word };
      st = 'ask'; askedAt = Date.now();
      for (const o of ps.values()) { o.pick = -1; o.at = 0; }
      ctx.ev({ k: 'q' }); ctx.flush();
    };
    const reveal = () => {
      st = 'reveal'; t = 0;
      const right = [...ps.values()].filter(o => o.pick === cur.ok).sort((a, b) => a.at - b.at);
      for (const o of right) o.pts++;
      for (const o of ps.values()) if (o.pick !== -1 && o.pick !== cur.ok) o.pts = Math.max(0, o.pts - 1);
      if (right[0]) { fastId = right[0].p.id; right[0].pts++; ctx.star(right[0].p); }
      ctx.ev({ k: right.length ? 'correct' : 'wrong' }); ctx.flush();
    };
    start();

    return {
      join(p) { ps.set(p.id, { p, pts: 0, pick: -1, at: 0 }); },
      leave(p) { ps.delete(p.id); },
      input(p, m) {
        const o = ps.get(p.id);
        if (!o || m.t !== 'btn' || st !== 'ask' || o.pick !== -1) return;
        const b = Number(m.b);
        if (![0, 1, 2, 3].includes(b)) return;
        o.pick = b; o.at = Date.now() - askedAt; ctx.ev({ k: 'tap' });
      },
      tick(dt) {
        t += dt;
        const all = [...ps.values()];
        if (st === 'countdown') { if (all.length && t >= 3) next(); }
        else if (st === 'ask') { if (t >= TIME || (all.length && all.every(o => o.pick !== -1))) reveal(); }
        else if (st === 'reveal') { if (t >= REVEAL) next(); }
        else if (st === 'final' && t >= FINAL) start();
      },
      view() {
        const v = { st, t: +t.toFixed(2), w: 0, qi, n: N, time: TIME };
        if (cur && (st === 'ask' || st === 'reveal')) Object.assign(v, {
          word: COLS[cur.word][0], ink: COLS[cur.ink][1], rule: cur.rule, ok: st === 'reveal' ? cur.ok : -1,
          okName: COLS[cur.ok][0], okCol: COLS[cur.ok][1], fast: fastId,
          cnt: [...ps.values()].filter(o => o.pick !== -1).length,
          picks: st === 'reveal' ? [...ps.values()].filter(o => o.pick !== -1).map(o => ({ id: o.p.id, b: o.pick })) : [] });
        if (st === 'final') v.rank = [...ps.values()].sort((a, b) => b.pts - a.pts).map(o => ({ id: o.p.id, pts: o.pts }));
        return v;
      },
      pad(p) {
        const o = ps.get(p.id) || { pick: -1, pts: 0 };
        let txt;
        if (st === 'countdown') txt = `Farbchaos startet: ${Math.max(1, Math.ceil(3 - t))}`;
        else if (st === 'ask') txt = o.pick !== -1 ? 'Gedrückt ✔' : cur.rule === 'farbe' ? '🎨 Drück die FARBE der Schrift!' : '⚠️ Drück, was da STEHT!';
        else if (st === 'reveal') txt = o.pick === cur.ok ? (fastId === p.id ? '⚡ Richtig & am schnellsten!' : '✅ Richtig!') : o.pick === -1 ? '⏰ Zu langsam' : '❌ Falsch (−1)';
        else txt = `Vorbei – du hast ${o.pts} Punkte`;
        const show = cur && (st === 'ask' || st === 'reveal');
        return { lay: 'quiz', txt, opts: show ? COLS.map(c => c[0]) : null, pick: o.pick, ok: st === 'reveal' ? cur.ok : -1,
                 lock: st !== 'ask' || o.pick !== -1, bg: '#0b0e1a' };
      },
    };
  },
};

};
M['flappy']=(module,exports,require)=>{
// Flatter-Party: Tippen = flattern. Flieg durch die Röhren-Lücken – wer zuletzt noch fliegt, gewinnt.
const { roundOver } = require('./util');

const H = 300;                              // halbe Welthöhe
const BIRD = { R: 16, X: -260, GRAV: 1500, FLAP: -470 };
const PIPE = { W: 70, GAP0: 190, GAP_MIN: 135, SPACE: 330, SPEED0: 210, SPEED_MAX: 360 };
const RIGHT = 560;                          // Röhren erscheinen rechts

module.exports = {
  id: 'flappy', name: 'Flatter-Party', icon: '🐦', desc: 'Tippen = flattern – durch die Röhren',
  create(ctx) {
    const bs = new Map();
    let pipes = [], st = 'countdown', t = 0, w = 0, dist = 0, nextPipe = 0;
    const speed = () => Math.min(PIPE.SPEED_MAX, PIPE.SPEED0 + t * 4);
    const gap = () => Math.max(PIPE.GAP_MIN, PIPE.GAP0 - t * 1.2);
    const spawnAll = () => {
      [...bs.values()].forEach((o, i) => Object.assign(o, { x: BIRD.X + (i % 5) * 14, y: -40 + (i % 3) * 30, vy: 0, alive: true, s: 0 }));
    };
    const newRound = () => { st = 'countdown'; t = 0; w = 0; pipes = []; dist = 0; nextPipe = 0; spawnAll(); };
    const addPipe = () => {
      const g = gap(), y = (Math.random() * 2 - 1) * (H - g / 2 - 50);
      pipes.push({ x: RIGHT, y, g, passed: new Set() });
    };
    newRound();

    return {
      join(p) { bs.set(p.id, { p, x: BIRD.X, y: 0, vy: 0, alive: st === 'countdown', s: 0 }); if (st === 'countdown') spawnAll(); },
      leave(p) { bs.delete(p.id); },
      input(p, m) {
        const o = bs.get(p.id);
        if (!o || m.t !== 'btn' || !o.alive || st === 'over') return;
        o.vy = BIRD.FLAP;
        if (st === 'play') ctx.ev({ k: 'flap' });
      },
      tick(dt) {
        t += dt;
        const all = [...bs.values()];
        if (st === 'countdown') {
          for (const o of all) { o.y += Math.sin(t * 6 + o.p.id) * 0.6; o.vy = 0; } // schweben
          if (all.length && t >= 3) { st = 'play'; t = 0; ctx.ev({ k: 'go' }); }
          return;
        }
        if (st === 'over') { if (t >= 4) newRound(); return; }
        const v = speed();
        dist += v * dt; nextPipe -= v * dt;
        if (nextPipe <= 0) { addPipe(); nextPipe = PIPE.SPACE; }
        for (const pp of pipes) pp.x -= v * dt;
        pipes = pipes.filter(pp => pp.x > -RIGHT - PIPE.W);
        for (const o of all) {
          if (!o.alive) continue;
          o.vy += BIRD.GRAV * dt; o.y += o.vy * dt;
          let dead = o.y > H - BIRD.R || o.y < -H + BIRD.R;
          for (const pp of pipes) {
            const inX = o.x + BIRD.R * 0.8 > pp.x - PIPE.W / 2 && o.x - BIRD.R * 0.8 < pp.x + PIPE.W / 2;
            if (inX && Math.abs(o.y - pp.y) > pp.g / 2 - BIRD.R * 0.8) dead = true;
            if (!pp.passed.has(o.p.id) && pp.x + PIPE.W / 2 < o.x) { pp.passed.add(o.p.id); o.s++; }
          }
          if (dead) { o.alive = false; ctx.ev({ k: 'out', x: Math.round(o.x), y: Math.round(o.y), c: o.p.color }); }
        }
        const alive = all.filter(o => o.alive);
        if (roundOver(alive.length, all.length)) {
          if (all.length >= 2 && alive[0]) { w = alive[0].p.id; ctx.star(alive[0].p); ctx.ev({ k: 'win' }); }
          st = 'over'; t = 0;
        }
      },
      view() {
        return { st, t: +t.toFixed(2), w, H, BR: BIRD.R, PW: PIPE.W, dist: Math.round(dist),
          b: [...bs.values()].filter(o => o.alive).map(o => ({ id: o.p.id, x: Math.round(o.x), y: Math.round(o.y), vy: Math.round(o.vy) })),
          sc: Object.fromEntries([...bs.values()].map(o => [o.p.id, o.s])),
          pp: pipes.map(pp => [Math.round(pp.x), Math.round(pp.y), Math.round(pp.g)]) };
      },
      pad(p) {
        const o = bs.get(p.id) || { alive: false, s: 0 };
        const txt = st === 'countdown' ? `Gleich geht's los: ${Math.max(1, Math.ceil(3 - t))} – tippen = flattern`
          : st === 'play' ? (o.alive ? `🐦 ${o.s} Röhren geschafft` : `💥 Abgestürzt – ${o.s} Röhren`)
          : (w === p.id ? '🏆 Letzter Vogel in der Luft! +1 ⭐' : `Runde vorbei – ${o.s} Röhren`);
        return { lay: 'tap', btn: 'FLAP!', txt, bg: o.alive ? p.color : '#333' };
      },
    };
  },
};

};
M['fussball']=(module,exports,require)=>{
// Handy-Fussball: Team Rot gegen Team Blau – wer zuerst 5 Tore hat (oder nach 3 Minuten vorne liegt)
const { vec, clamp, move, collide, dashDir } = require('./util');

const F = { W: 500, H: 300, GOAL: 90, NET: 40 };       // halbe Feldbreite/-höhe, halbe Torbreite, Tortiefe
const P = { R: 24, ACC: 1700, FRIC: 3, SPRINT: 520, CD: 1.2 };
const B = { R: 15, FRIC: 0.8, KICK: 950, REACH: 30, MAX: 1400 };
const WIN = 5, MATCH = 180;
const TEAMS = [{ name: 'Rot', c: '#ff4757', e: '🔴' }, { name: 'Blau', c: '#1e90ff', e: '🔵' }];

module.exports = {
  id: 'fussball', name: 'Handy-Fussball', icon: '⚽', desc: 'Team Rot gegen Blau – zuerst 5 Tore',
  create(ctx) {
    const pl = new Map(), ball = { x: 0, y: 0, vx: 0, vy: 0 };
    let st = 'countdown', t = 0, clock = MATCH, score = [0, 0], lastGoal = 0, msg = '', sub = '';
    const team = tm => [...pl.values()].filter(o => o.tm === tm);

    const kickoff = () => {
      Object.assign(ball, { x: 0, y: 0, vx: 0, vy: 0 });
      for (const tm of [0, 1]) {
        const list = team(tm), side = tm ? 1 : -1;
        list.forEach((o, i) => Object.assign(o, {
          x: side * F.W * (i % 2 ? 0.65 : 0.3),
          y: ((i + 1) / (list.length + 1) - 0.5) * F.H * 1.6, vx: 0, vy: 0, cd: 0 }));
      }
      st = 'countdown'; t = 0; msg = ''; sub = '';
    };
    const newMatch = () => { score = [0, 0]; clock = MATCH; kickoff(); };
    const end = () => {
      st = 'over'; t = 0;
      const both = team(0).length && team(1).length;
      const wt = score[0] === score[1] ? -1 : score[0] > score[1] ? 0 : 1;
      if (wt < 0) { msg = 'Unentschieden!'; sub = `${score[0]} : ${score[1]}`; return; }
      msg = `${TEAMS[wt].e} Team ${TEAMS[wt].name} gewinnt!`;
      sub = `${score[0]} : ${score[1]}${both ? ' · +1 ⭐ für jeden im Team' : ''}`;
      if (both) for (const o of team(wt)) ctx.star(o.p);
      ctx.ev({ k: 'win' });
    };
    const goal = tm => { // tm = Team, das getroffen hat
      score[tm]++; lastGoal = tm; st = 'goal'; t = 0;
      msg = `⚽ TOR für ${TEAMS[tm].e} ${TEAMS[tm].name}!`; sub = `${score[0]} : ${score[1]}`;
      ctx.ev({ k: 'goal', x: Math.round(ball.x), y: Math.round(ball.y), c: TEAMS[tm].c });
    };
    kickoff();

    return {
      join(p) {
        const tm = team(0).length <= team(1).length ? 0 : 1;
        pl.set(p.id, { p, tm, x: (tm ? 1 : -1) * F.W * 0.8, y: 0, vx: 0, vy: 0, ix: 0, iy: 0, cd: 0 });
        if (st === 'countdown') kickoff();
      },
      leave(p) { pl.delete(p.id); },
      input(p, m) {
        const o = pl.get(p.id);
        if (!o) return;
        if (m.t === 'in') { [o.ix, o.iy] = vec(m); return; }
        if (m.t !== 'btn' || st !== 'play' || o.cd > 0) return;
        const dx = ball.x - o.x, dy = ball.y - o.y, d = Math.hypot(dx, dy) || 1;
        if (d < P.R + B.R + B.REACH) { // Schuss: Richtung Spieler → Ball, mit Joystick nachgezielt
          let kx = dx / d, ky = dy / d;
          if (Math.hypot(o.ix, o.iy) > 0.3) { kx = kx * 0.5 + o.ix * 0.5; ky = ky * 0.5 + o.iy * 0.5; const l = Math.hypot(kx, ky) || 1; kx /= l; ky /= l; }
          ball.vx = kx * B.KICK + o.vx * 0.3; ball.vy = ky * B.KICK + o.vy * 0.3;
          o.cd = 0.4;
          ctx.ev({ k: 'kick', x: Math.round(ball.x), y: Math.round(ball.y) });
        } else { // kein Ball in der Nähe: Sprint
          const [ux, uy] = dashDir(o);
          o.vx += ux * P.SPRINT; o.vy += uy * P.SPRINT; o.cd = P.CD;
          ctx.ev({ k: 'dash', x: Math.round(o.x), y: Math.round(o.y), c: o.p.color });
        }
      },
      tick(dt) {
        t += dt;
        const all = [...pl.values()];
        if (st === 'countdown') { if (all.length && t >= 3) { st = 'play'; t = 0; ctx.ev({ k: 'go' }); } }
        else if (st === 'play') { clock -= dt; if (clock <= 0) { clock = 0; end(); } }
        else if (st === 'goal') { if (t >= 3) { if (score[lastGoal] >= WIN) end(); else kickoff(); } }
        else if (st === 'over' && t >= 6) newMatch();

        // Spieler
        for (const o of all) {
          o.cd = Math.max(0, o.cd - dt);
          if (st === 'countdown') { o.vx = o.vy = 0; continue; }
          move(o, dt, P.ACC, P.FRIC);
          const cx = clamp(o.x, -F.W + P.R, F.W - P.R), cy = clamp(o.y, -F.H + P.R, F.H - P.R);
          if (cx !== o.x) { o.x = cx; o.vx = 0; }
          if (cy !== o.y) { o.y = cy; o.vy = 0; }
        }
        collide(all, P.R, 60);
        if (st === 'countdown') return;

        // Ball
        const f = Math.exp(-B.FRIC * dt);
        ball.vx *= f; ball.vy *= f;
        const sp = Math.hypot(ball.vx, ball.vy);
        if (sp > B.MAX) { ball.vx *= B.MAX / sp; ball.vy *= B.MAX / sp; }
        ball.x += ball.vx * dt; ball.y += ball.vy * dt;
        for (const o of all) { // Spieler schieben den Ball
          const dx = ball.x - o.x, dy = ball.y - o.y, d = Math.hypot(dx, dy), min = P.R + B.R;
          if (d >= min || d < 1e-3) continue;
          const nx = dx / d, ny = dy / d;
          ball.x = o.x + nx * min; ball.y = o.y + ny * min;
          const rel = (o.vx - ball.vx) * nx + (o.vy - ball.vy) * ny;
          if (rel > 0) { ball.vx += nx * rel * 1.6; ball.vy += ny * rel * 1.6; }
        }
        const ax = Math.abs(ball.x), ay = Math.abs(ball.y), sx = Math.sign(ball.x) || 1, sy = Math.sign(ball.y) || 1;
        if (ax > F.W) { // im Tornetz
          if (ay > F.GOAL - B.R) { ball.y = sy * (F.GOAL - B.R); ball.vy *= -0.8; }
          if (ax > F.W + F.NET - B.R) { ball.x = sx * (F.W + F.NET - B.R); ball.vx *= -0.3; }
          if (st === 'play' && ax > F.W + B.R) goal(sx > 0 ? 0 : 1); // rechts rein = Tor für Rot
        } else {
          if (ay > F.H - B.R) { ball.y = sy * (F.H - B.R); ball.vy *= -0.85; }
          if (ax > F.W - B.R && ay > F.GOAL - B.R * 0.5) { ball.x = sx * (F.W - B.R); ball.vx *= -0.85; }
        }
      },
      view() {
        return { st, t: +t.toFixed(2), w: 0, msg, sub, F, PR: P.R, BR: B.R, score, clock: Math.ceil(clock), teams: TEAMS,
          ball: { x: Math.round(ball.x), y: Math.round(ball.y) },
          pl: [...pl.values()].map(o => ({ id: o.p.id, x: Math.round(o.x), y: Math.round(o.y), tm: o.tm, d: o.cd > 0 ? 0 : 1 })) };
      },
      pad(p) {
        const o = pl.get(p.id), T = TEAMS[o ? o.tm : 0], dir = o && o.tm ? '← nach links' : 'nach rechts →';
        const txt = st === 'countdown' ? `Anstoss in ${Math.max(1, Math.ceil(3 - t))} · du bist ${T.e} ${T.name}`
          : st === 'play' ? `${T.e} ${T.name} · ${dir} · ${score[0]}:${score[1]}` : msg;
        return { lay: 'stick', btn: 'SCHUSS', cd: o ? +Math.min(1, o.cd / P.CD).toFixed(2) : 0, txt, bg: T.c };
      },
    };
  },
};

};
M['huegel']=(module,exports,require)=>{
// Hügel-König: Steh alleine in der leuchtenden Zone, um Punkte zu sammeln. Die Zone wandert!
// Sind mehrere drin, zählt für niemanden etwas – also rausschubsen. Wer zuerst 20 s hat, gewinnt.
const { vec, move, collide, dashDir } = require('./util');

const G = { R: 400, BALL: 24, ACC: 1500, FRIC: 2.6, DASH: 650, DASH_CD: 1.8, ZONE: 85, MOVE_EVERY: 8, GOAL: 20, MAX_T: 150 };

module.exports = {
  id: 'huegel', name: 'Hügel-König', icon: '👑', desc: 'Halte die Zone alleine – zuerst 20 s',
  create(ctx) {
    const pl = new Map();
    let st = 'countdown', t = 0, w = 0, zone = { x: 0, y: 0 }, zt = 0, king = 0, contested = false;
    const spawnAll = () => {
      const all = [...pl.values()], off = Math.random() * Math.PI * 2;
      all.forEach((o, i) => {
        const a = off + (i / all.length) * Math.PI * 2;
        Object.assign(o, { x: Math.cos(a) * G.R * 0.7, y: Math.sin(a) * G.R * 0.7, vx: 0, vy: 0, cd: 0, s: 0 });
      });
    };
    const moveZone = () => {
      const a = Math.random() * Math.PI * 2, r = Math.random() * (G.R - G.ZONE - 40);
      zone = { x: Math.cos(a) * r, y: Math.sin(a) * r }; zt = 0;
      ctx.ev({ k: 'zone' });
    };
    const newRound = () => { st = 'countdown'; t = 0; w = 0; king = 0; zone = { x: 0, y: 0 }; zt = 0; spawnAll(); };
    const finish = o => {
      st = 'over'; t = 0;
      if (o && pl.size >= 2) { w = o.p.id; ctx.star(o.p); ctx.ev({ k: 'win' }); }
      else if (o) w = o.p.id;
    };
    newRound();

    return {
      join(p) { pl.set(p.id, { p, x: 0, y: 0, vx: 0, vy: 0, ix: 0, iy: 0, cd: 0, s: 0 }); if (st === 'countdown') spawnAll(); },
      leave(p) { pl.delete(p.id); },
      input(p, m) {
        const o = pl.get(p.id);
        if (!o) return;
        if (m.t === 'in') [o.ix, o.iy] = vec(m);
        else if (m.t === 'btn' && o.cd === 0 && st === 'play') {
          const [ux, uy] = dashDir(o);
          o.vx += ux * G.DASH; o.vy += uy * G.DASH; o.cd = G.DASH_CD;
          ctx.ev({ k: 'dash', x: Math.round(o.x), y: Math.round(o.y), c: o.p.color });
        }
      },
      tick(dt) {
        t += dt;
        const all = [...pl.values()];
        if (st === 'countdown') { if (all.length && t >= 3) { st = 'play'; t = 0; ctx.ev({ k: 'go' }); } }
        else if (st === 'over') { if (t >= 5) newRound(); }
        for (const o of all) {
          o.cd = Math.max(0, o.cd - dt);
          if (st === 'countdown') { o.vx = o.vy = 0; continue; }
          move(o, dt, G.ACC, G.FRIC);
          const d = Math.hypot(o.x, o.y), max = G.R - G.BALL;
          if (d > max) {
            const nx = o.x / d, ny = o.y / d, vn = o.vx * nx + o.vy * ny;
            o.x = nx * max; o.y = ny * max;
            if (vn > 0) { o.vx -= 1.6 * vn * nx; o.vy -= 1.6 * vn * ny; }
          }
        }
        collide(all, G.BALL, 140, (a, b, rel) => {
          if (rel > 200) ctx.ev({ k: 'bump', x: Math.round((a.x + b.x) / 2), y: Math.round((a.y + b.y) / 2), s: Math.round(rel) });
        });
        if (st !== 'play') return;
        zt += dt;
        if (zt >= G.MOVE_EVERY) moveZone();
        const inside = all.filter(o => Math.hypot(o.x - zone.x, o.y - zone.y) < G.ZONE);
        contested = inside.length > 1;
        king = inside.length === 1 ? inside[0].p.id : 0;
        if (inside.length === 1) {
          const o = inside[0]; o.s += dt;
          if (o.s >= G.GOAL) { o.s = G.GOAL; finish(o); return; }
        }
        if (t >= G.MAX_T) finish([...all].sort((a, b) => b.s - a.s)[0]);
      },
      view() {
        return { st, t: +t.toFixed(2), w, R: G.R, B: G.BALL, goal: G.GOAL,
          zone: { x: Math.round(zone.x), y: Math.round(zone.y), r: G.ZONE, f: +(zt / G.MOVE_EVERY).toFixed(2) }, king, contested,
          pl: [...pl.values()].map(o => ({ id: o.p.id, x: Math.round(o.x), y: Math.round(o.y), d: o.cd > 0 ? 0 : 1, s: +o.s.toFixed(1) })) };
      },
      pad(p) {
        const o = pl.get(p.id) || { s: 0, cd: 0 };
        const txt = st === 'countdown' ? `Gleich geht's los: ${Math.max(1, Math.ceil(3 - t))}`
          : st === 'play' ? (king === p.id ? `👑 DU BIST KÖNIG! ${o.s.toFixed(1)} / ${G.GOAL} s` : `Ab in die Zone! ${o.s.toFixed(1)} / ${G.GOAL} s`)
          : (w === p.id ? '🏆 Hügel-König! +1 ⭐' : 'Runde vorbei');
        return { lay: 'stick', btn: 'DASH', cd: +(o.cd / G.DASH_CD).toFixed(2), txt, bg: king === p.id ? '#f6b93b' : p.color };
      },
    };
  },
};

};
M['mathe']=(module,exports,require)=>{
// Mathe-Blitz: 12 Kopfrechen-Aufgaben, 4 Antworten, 8 Sekunden – wer rechnet am schnellsten?
const { shuffle } = require('./util');
const quizGame = require('./quizbase');

const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));

function task(level) {
  const kind = rnd(0, 3);
  let q, r;
  if (kind === 0) { const a = rnd(12, 60 + level * 8), b = rnd(8, 45 + level * 5); q = `${a} + ${b}`; r = a + b; }
  else if (kind === 1) { const a = rnd(30, 90 + level * 8), b = rnd(5, a - 5); q = `${a} − ${b}`; r = a - b; }
  else if (kind === 2) { const a = rnd(3, 9 + Math.floor(level / 3)), b = rnd(3, 12); q = `${a} × ${b}`; r = a * b; }
  else { const b = rnd(2, 9), r0 = rnd(3, 12); q = `${b * r0} ÷ ${b}`; r = r0; }
  const wrong = new Set();
  while (wrong.size < 3) { // plausible falsche Antworten nahe am Ergebnis
    const off = rnd(1, Math.max(3, Math.round(r * 0.15))) * (Math.random() < 0.5 ? -1 : 1);
    const v = r + (Math.random() < 0.25 ? (Math.random() < 0.5 ? 10 : -10) : off);
    if (v !== r && v >= 0) wrong.add(v);
  }
  const all = shuffle([r, ...wrong]);
  return { q: `${q} = ?`, a: all.map(String), ok: all.indexOf(r) };
}

module.exports = {
  id: 'mathe', name: 'Mathe-Blitz', icon: '🧮', desc: 'Kopfrechnen unter Zeitdruck',
  create(ctx) {
    return quizGame(ctx, { N: 12, TIME: 8, REVEAL: 3, FINAL: 8, label: 'Aufgabe', make: i => task(i) });
  },
};

};
M['meteor']=(module,exports,require)=>{
// Meteor-Regen: Weich den Meteoren aus – es werden immer mehr. Wer zuletzt übrig ist, gewinnt.
const { vec, clamp, move, collide, dashDir, roundOver } = require('./util');

const F = { W: 460, H: 290 };                    // halbe Feldbreite/-höhe
const P = { R: 20, ACC: 1900, FRIC: 3.2, DASH: 600, CD: 1.5 };

module.exports = {
  id: 'meteor', name: 'Meteor-Regen', icon: '☄️', desc: 'Weich den Meteoren aus – letzter gewinnt',
  create(ctx) {
    const pl = new Map();
    let ms = [], st = 'countdown', t = 0, w = 0, spawnAcc = 0;
    const alive = () => [...pl.values()].filter(o => o.alive);

    const spawnAll = () => {
      const all = [...pl.values()];
      all.forEach((o, i) => Object.assign(o, {
        x: all.length > 1 ? -F.W * 0.8 + (i / (all.length - 1)) * F.W * 1.6 : 0, y: F.H * 0.55,
        vx: 0, vy: 0, alive: true, cd: 0 }));
    };
    const newRound = () => { st = 'countdown'; t = 0; w = 0; ms = []; spawnAcc = 0; spawnAll(); };
    const spawnMeteor = () => {
      const r = 12 + Math.random() * 22, a = alive();
      let x = (Math.random() * 2 - 1) * F.W;
      if (a.length && Math.random() < 0.35) x = clamp(a[Math.floor(Math.random() * a.length)].x + (Math.random() - 0.5) * 80, -F.W, F.W); // gezielt
      ms.push({ x, y: -F.H - r, vx: (Math.random() - 0.5) * 120, vy: 180 + Math.random() * 160 + t * 6, r });
    };

    return {
      join(p) {
        pl.set(p.id, { p, x: 0, y: 0, vx: 0, vy: 0, ix: 0, iy: 0, cd: 0, alive: false });
        if (st === 'countdown') spawnAll();
      },
      leave(p) { pl.delete(p.id); },
      input(p, m) {
        const o = pl.get(p.id);
        if (!o) return;
        if (m.t === 'in') [o.ix, o.iy] = vec(m);
        else if (m.t === 'btn' && o.alive && o.cd === 0 && st !== 'countdown') {
          const [ux, uy] = dashDir(o);
          o.vx += ux * P.DASH; o.vy += uy * P.DASH; o.cd = P.CD;
          ctx.ev({ k: 'dash', x: Math.round(o.x), y: Math.round(o.y), c: o.p.color });
        }
      },
      tick(dt) {
        t += dt;
        const all = [...pl.values()];
        if (st === 'countdown') { if (all.length && t >= 3) { st = 'play'; t = 0; ctx.ev({ k: 'go' }); } }
        else if (st === 'play') {
          spawnAcc += dt * Math.min(8, 1.2 + t * 0.12); // immer mehr Meteore
          while (spawnAcc >= 1) { spawnAcc--; spawnMeteor(); }
          const a = alive();
          if (roundOver(a.length, all.length)) {
            if (all.length >= 2 && a[0]) { w = a[0].p.id; ctx.star(a[0].p); ctx.ev({ k: 'win' }); }
            st = 'over'; t = 0;
          }
        } else if (st === 'over' && t >= 4) newRound();

        for (const m of ms) { m.x += m.vx * dt; m.y += m.vy * dt; }
        ms = ms.filter(m => m.y < F.H + m.r + 10 && Math.abs(m.x) < F.W + 80);

        const a = alive();
        for (const o of a) {
          o.cd = Math.max(0, o.cd - dt);
          if (st === 'countdown') { o.vx = o.vy = 0; continue; }
          move(o, dt, P.ACC, P.FRIC);
          const cx = clamp(o.x, -F.W + P.R, F.W - P.R), cy = clamp(o.y, -F.H + P.R, F.H - P.R);
          if (cx !== o.x) { o.x = cx; o.vx = 0; }
          if (cy !== o.y) { o.y = cy; o.vy = 0; }
        }
        collide(a, P.R, 40);
        if (st !== 'play') return;
        for (const o of a) for (const m of ms) {
          if (Math.hypot(o.x - m.x, o.y - m.y) < P.R + m.r * 0.85) {
            o.alive = false; m.y = 9999;
            ctx.ev({ k: 'boom', x: Math.round(o.x), y: Math.round(o.y), c: o.p.color });
            break;
          }
        }
      },
      view() {
        return { st, t: +t.toFixed(2), w, F, PR: P.R,
          pl: alive().map(o => ({ id: o.p.id, x: Math.round(o.x), y: Math.round(o.y), d: o.cd > 0 ? 0 : 1 })),
          m: ms.filter(m => m.y < 9000).map(m => [Math.round(m.x), Math.round(m.y), Math.round(m.r)]) };
      },
      pad(p) {
        const o = pl.get(p.id), isAlive = !!(o && o.alive);
        const txt = st === 'countdown' ? `Gleich regnet's: ${Math.max(1, Math.ceil(3 - t))}`
          : st === 'play' ? (isAlive ? `Ausweichen! ☄️ ${Math.floor(t)} s überlebt` : '💥 Getroffen – nächste Runde gleich')
          : (w === p.id ? '🏆 Letzter Überlebender! +1 ⭐' : 'Runde vorbei');
        return { lay: 'stick', btn: 'DASH', cd: o ? +(o.cd / P.CD).toFixed(2) : 0, txt, bg: isAlive ? p.color : '#333' };
      },
    };
  },
};

};
M['muenzen']=(module,exports,require)=>{
// Münzenjagd: Sammle in 60 Sekunden die meisten Münzen. Harter Rempler = der andere verliert Münzen!
const { vec, clamp, move, collide, dashDir } = require('./util');

const F = { W: 460, H: 290 };
const P = { R: 22, ACC: 1700, FRIC: 2.8, DASH: 650, CD: 1.5 };
const ROUND = 60, COIN_R = 12, MAX_COINS = 14, HIT = 380;

module.exports = {
  id: 'muenzen', name: 'Münzenjagd', icon: '🪙', desc: 'Münzen sammeln, andere anrempeln – 60 s',
  create(ctx) {
    const pl = new Map();
    let coins = [], st = 'countdown', t = 0, w = 0, left = ROUND, spawnAcc = 0;
    const rndPos = () => [(Math.random() * 2 - 1) * (F.W - 30), (Math.random() * 2 - 1) * (F.H - 30)];
    const spawnAll = () => {
      const all = [...pl.values()], off = Math.random() * Math.PI * 2;
      all.forEach((o, i) => {
        const a = off + (i / all.length) * Math.PI * 2;
        Object.assign(o, { x: Math.cos(a) * F.W * 0.55, y: Math.sin(a) * F.H * 0.55, vx: 0, vy: 0, cd: 0, c: 0, hurt: 0 });
      });
    };
    const newRound = () => { st = 'countdown'; t = 0; w = 0; left = ROUND; coins = []; spawnAll(); for (let i = 0; i < 8; i++) coins.push([...rndPos(), 0]); };
    const drop = (o, n) => { // Münzen fallen verstreut heraus
      n = Math.min(n, o.c); o.c -= n;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, r = 60 + Math.random() * 60;
        coins.push([clamp(o.x + Math.cos(a) * r, -F.W + 20, F.W - 20), clamp(o.y + Math.sin(a) * r, -F.H + 20, F.H - 20), 0]);
      }
      if (n) ctx.ev({ k: 'drop', x: Math.round(o.x), y: Math.round(o.y) });
    };
    newRound();

    return {
      join(p) { pl.set(p.id, { p, x: 0, y: 0, vx: 0, vy: 0, ix: 0, iy: 0, cd: 0, c: 0, hurt: 0 }); if (st === 'countdown') spawnAll(); },
      leave(p) { pl.delete(p.id); },
      input(p, m) {
        const o = pl.get(p.id);
        if (!o) return;
        if (m.t === 'in') [o.ix, o.iy] = vec(m);
        else if (m.t === 'btn' && o.cd === 0 && st === 'play') {
          const [ux, uy] = dashDir(o);
          o.vx += ux * P.DASH; o.vy += uy * P.DASH; o.cd = P.CD;
          ctx.ev({ k: 'dash', x: Math.round(o.x), y: Math.round(o.y), c: o.p.color });
        }
      },
      tick(dt) {
        t += dt;
        const all = [...pl.values()];
        if (st === 'countdown') { if (all.length && t >= 3) { st = 'play'; t = 0; ctx.ev({ k: 'go' }); } }
        else if (st === 'play') {
          left -= dt;
          spawnAcc += dt * 1.4;
          while (spawnAcc >= 1) { spawnAcc--; if (coins.length < MAX_COINS) coins.push([...rndPos(), Math.random() < 0.12 ? 1 : 0]); } // 12 % Goldmünzen (×3)
          if (left <= 0) {
            left = 0; st = 'over'; t = 0;
            const r = [...all].sort((a, b) => b.c - a.c);
            if (r[0] && all.length >= 2 && (!r[1] || r[0].c > r[1].c)) { w = r[0].p.id; ctx.star(r[0].p); ctx.ev({ k: 'win' }); }
          }
        } else if (st === 'over' && t >= 5) newRound();

        for (const o of all) {
          o.cd = Math.max(0, o.cd - dt); o.hurt = Math.max(0, o.hurt - dt);
          if (st === 'countdown') { o.vx = o.vy = 0; continue; }
          move(o, dt, P.ACC, P.FRIC);
          const cx = clamp(o.x, -F.W + P.R, F.W - P.R), cy = clamp(o.y, -F.H + P.R, F.H - P.R);
          if (cx !== o.x) { o.x = cx; o.vx *= -0.5; }
          if (cy !== o.y) { o.y = cy; o.vy *= -0.5; }
        }
        collide(all, P.R, 80, (a, b, rel) => {
          if (st !== 'play' || rel < HIT) return;
          ctx.ev({ k: 'bump', x: Math.round((a.x + b.x) / 2), y: Math.round((a.y + b.y) / 2), s: Math.round(rel) });
          const sa = Math.hypot(a.vx, a.vy), sb = Math.hypot(b.vx, b.vy); // der Langsamere verliert Münzen
          const victim = sa < sb ? a : b;
          if (!victim.hurt) { victim.hurt = 1; drop(victim, Math.min(3, Math.ceil(victim.c / 3))); }
        });
        if (st !== 'play') return;
        for (const o of all) coins = coins.filter(c => {
          if (Math.hypot(o.x - c[0], o.y - c[1]) > P.R + COIN_R) return true;
          o.c += c[2] ? 3 : 1;
          ctx.ev({ k: 'coin', x: Math.round(c[0]), y: Math.round(c[1]), g: c[2] });
          return false;
        });
      },
      view() {
        return { st, t: +t.toFixed(2), w, F, PR: P.R, CR: COIN_R, left: Math.ceil(left),
          pl: [...pl.values()].map(o => ({ id: o.p.id, x: Math.round(o.x), y: Math.round(o.y), d: o.cd > 0 ? 0 : 1, c: o.c, h: o.hurt > 0 ? 1 : 0 })),
          co: coins.map(c => [Math.round(c[0]), Math.round(c[1]), c[2]]) };
      },
      pad(p) {
        const o = pl.get(p.id) || { c: 0, cd: 0 };
        const txt = st === 'countdown' ? `Gleich geht's los: ${Math.max(1, Math.ceil(3 - t))}`
          : st === 'play' ? `🪙 ${o.c} Münzen · noch ${Math.ceil(left)} s` : (w === p.id ? `🏆 Reichster Spieler! ${o.c} 🪙 +1 ⭐` : `Vorbei – ${o.c} 🪙`);
        return { lay: 'stick', btn: 'DASH', cd: +(o.cd / P.CD).toFixed(2), txt, bg: p.color };
      },
    };
  },
};

};
M['quiz']=(module,exports,require)=>{
// Tech-Quiz: 10 Fragen pro Runde, 4 Antworten.
// Richtig = +1 ⭐, schnellste richtige Antwort = +1 ⭐ extra. Eigene Fragen einfach unten anhängen.
const { shuffle } = require('./util');
const quizGame = require('./quizbase');

const N = 10, TIME = 15, REVEAL = 5, FINAL = 8;

// [Frage, RICHTIG, falsch, falsch, falsch]
const Q = [
  ['Wie viele Spieler hat eine Fussballmannschaft auf dem Feld?', '11', '10', '12', '9'],
  ['Wer wurde Fussball-Weltmeister 2022?', 'Argentinien', 'Frankreich', 'Brasilien', 'Kroatien'],
  ['Gegen wen gewann Argentinien das WM-Finale 2022?', 'Frankreich', 'Kroatien', 'Marokko', 'Deutschland'],
  ['Zu welchem Verein wechselte Messi im Jahr 2023?', 'Inter Miami', 'Al-Hilal', 'FC Barcelona', 'Paris Saint-Germain'],
  ['Welche Rückennummer ist Messis berühmteste?', '10', '7', '9', '30'],
  ['Wofür steht „PLA“ beim 3D-Druck?', 'Polylactid', 'Polypropylen', 'Polyamid', 'Polycarbonat'],
  ['Welches Filament ist flexibel wie Gummi?', 'TPU', 'PLA', 'PETG', 'ABS'],
  ['Typische Düsentemperatur für PLA?', '190–220 °C', '120–150 °C', '280–300 °C', '350–400 °C'],
  ['Wofür steht „FDM“ beim 3D-Druck?', 'Fused Deposition Modeling', 'Fast Digital Melting', 'Filament Direct Mode', 'Fixed Data Model'],
  ['Wofür steht „AMS“ bei Bambu Lab?', 'Automatic Material System', 'Advanced Motion Sensor', 'Auto Mesh Scan', 'Active Mixing Spool'],
  ['Wofür steht „CPU“?', 'Central Processing Unit', 'Computer Power Unit', 'Core Program Utility', 'Central Pixel Unit'],
  ['Wie viele Bits hat ein Byte?', '8', '4', '16', '10'],
  ['Wie viel ist 2 hoch 10?', '1024', '1000', '512', '2048'],
  ['Wer gründete Apple zusammen mit Steve Wozniak?', 'Steve Jobs', 'Bill Gates', 'Elon Musk', 'Tim Cook'],
  ['In welchem Jahr wurde das erste iPhone vorgestellt?', '2007', '2005', '2009', '2010'],
  ['Wie heissen Apples eigene Chips in neuen MacBooks?', 'M-Serie (M1, M2 …)', 'Intel Core', 'Snapdragon', 'Ryzen'],
  ['Wofür steht „USB“?', 'Universal Serial Bus', 'United System Board', 'Ultra Speed Bridge', 'Universal Signal Box'],
  ['Welcher Port ist Standard für HTTPS?', '443', '80', '22', '8080'],
  ['Was macht ein DNS-Server?', 'Domainnamen in IP-Adressen übersetzen', 'Viren blockieren', 'WLAN verstärken', 'Dateien komprimieren'],
  ['Auf welcher Distribution basiert Linux Mint (Hauptversion)?', 'Ubuntu', 'Fedora', 'Arch Linux', 'openSUSE'],
  ['Welche Sprache läuft direkt im Webbrowser?', 'JavaScript', 'Python', 'C++', 'Swift'],
  ['Welcher Mikrocontroller steckt im klassischen Arduino Uno?', 'ATmega328P', 'ESP32', 'Raspberry Pi RP2040', 'Intel 8086'],
  ['Welche Firma stellt die Mavic- und Mini-Drohnen her?', 'DJI', 'GoPro', 'Parrot', 'Sony'],
  ['Wie heisst das grüne Monster in Minecraft, das explodiert?', 'Creeper', 'Enderman', 'Zombie', 'Ghast'],
  ['In welcher fiktiven Stadt spielt GTA V?', 'Los Santos', 'Vice City', 'Liberty City', 'San Fierro'],
  ['Welche Firma entwickelt Fortnite?', 'Epic Games', 'Rockstar Games', 'Mojang', 'Valve'],
  ['Wie viele Spieler starten in einem normalen Fortnite-Battle-Royale-Match?', '100', '50', '64', '150'],
  ['Welche Nintendo-Figur ist ein Klempner?', 'Mario', 'Link', 'Kirby', 'Pikachu'],
  ['Wie viele Kantone hat die Schweiz?', '26', '20', '23', '30'],
  ['Wie heisst die Bundesstadt der Schweiz?', 'Bern', 'Zürich', 'Genf', 'Basel'],
  ['Welcher Planet ist der grösste im Sonnensystem?', 'Jupiter', 'Saturn', 'Erde', 'Neptun'],
  ['In welchem Land wurde der LEGO-Stein erfunden?', 'Dänemark', 'Schweden', 'Deutschland', 'Schweiz'],
];

module.exports = {
  id: 'quiz', name: 'Tech-Quiz', icon: '🧠', desc: '10 Fragen: Tech, Fussball, 3D-Druck, Games',
  create(ctx) {
    let order = [];
    return quizGame(ctx, { N, TIME, REVEAL, FINAL, label: 'Frage', make(i) {
      if (i === 0) order = shuffle([...Q.keys()]).slice(0, N); // neue Fragen bei jedem Durchgang
      const [q, ...a] = Q[order[i]];
      const idx = shuffle([0, 1, 2, 3]);
      return { q, a: idx.map(k => a[k]), ok: idx.indexOf(0) };
    } });
  },
};

};
M['quizbase']=(module,exports,require)=>{
// Gemeinsame Logik für Frage-Spiele (Tech-Quiz, Mathe-Blitz):
// Frage → 4 Antworten → Auflösung → … → Endstand. Richtig = +1 ⭐, schnellste richtige Antwort = +1 ⭐ extra.
// opts: { N, TIME, REVEAL, FINAL, label, make(i) → { q, a: [4 Antworten], ok: Index der richtigen } }
module.exports = function quizGame(ctx, opts) {
  const { N, TIME, REVEAL = 5, FINAL = 8, label = 'Frage', make } = opts;
  const ps = new Map();
  let st = 'countdown', t = 0, qi = -1, cur = null, askedAt = 0, fastId = 0;

  const start = () => { qi = -1; cur = null; st = 'countdown'; t = 0; for (const o of ps.values()) o.pts = 0; };
  const next = () => {
    qi++; t = 0; fastId = 0;
    if (qi >= N) { st = 'final'; ctx.ev({ k: 'win' }); ctx.flush(); return; }
    cur = make(qi);
    st = 'ask'; askedAt = Date.now();
    for (const o of ps.values()) { o.pick = -1; o.at = 0; }
    ctx.ev({ k: 'q' }); ctx.flush();
  };
  const reveal = () => {
    st = 'reveal'; t = 0;
    const right = [...ps.values()].filter(o => o.pick === cur.ok).sort((a, b) => a.at - b.at);
    for (const o of right) { o.pts++; ctx.star(o.p); }
    if (right[0]) { fastId = right[0].p.id; right[0].pts++; ctx.star(right[0].p); }
    ctx.ev({ k: right.length ? 'correct' : 'wrong' }); ctx.flush();
  };
  start();

  return {
    join(p) { ps.set(p.id, { p, pts: 0, pick: -1, at: 0 }); },
    leave(p) { ps.delete(p.id); },
    input(p, m) {
      const o = ps.get(p.id);
      if (!o || m.t !== 'btn' || st !== 'ask' || o.pick !== -1) return;
      const b = Number(m.b);
      if (![0, 1, 2, 3].includes(b)) return;
      o.pick = b; o.at = Date.now() - askedAt; ctx.ev({ k: 'tap' });
    },
    tick(dt) {
      t += dt;
      const all = [...ps.values()];
      if (st === 'countdown') { if (all.length && t >= 3) next(); }
      else if (st === 'ask') { if (t >= TIME || (all.length && all.every(o => o.pick !== -1))) reveal(); }
      else if (st === 'reveal') { if (t >= REVEAL) next(); }
      else if (st === 'final' && t >= FINAL) start();
    },
    view() {
      const v = { st, t: +t.toFixed(2), w: 0, qi, n: N, time: TIME, label };
      if (cur && (st === 'ask' || st === 'reveal')) Object.assign(v, {
        q: cur.q, a: cur.a, ok: st === 'reveal' ? cur.ok : -1, fast: fastId,
        cnt: [...ps.values()].filter(o => o.pick !== -1).length,
        picks: st === 'reveal' ? [...ps.values()].filter(o => o.pick !== -1).map(o => ({ id: o.p.id, b: o.pick })) : [] });
      if (st === 'final') v.rank = [...ps.values()].sort((a, b) => b.pts - a.pts).map(o => ({ id: o.p.id, pts: o.pts }));
      return v;
    },
    pad(p) {
      const o = ps.get(p.id) || { pick: -1, pts: 0 };
      let txt;
      if (st === 'countdown') txt = `Gleich geht's los: ${Math.max(1, Math.ceil(3 - t))}`;
      else if (st === 'ask') txt = o.pick === -1 ? `${label} ${qi + 1}/${N} – schnell antworten!` : 'Antwort gespeichert ✔';
      else if (st === 'reveal') txt = o.pick === cur.ok ? (fastId === p.id ? '✅ Richtig & am schnellsten! +2 ⭐' : '✅ Richtig! +1 ⭐') : (o.pick === -1 ? '⏰ Zu langsam' : '❌ Leider falsch');
      else txt = `Vorbei – du hast ${o.pts} Punkte`;
      const show = cur && (st === 'ask' || st === 'reveal');
      return { lay: 'quiz', txt, opts: show ? cur.a : null, pick: o.pick, ok: st === 'reveal' ? cur.ok : -1,
               lock: st !== 'ask' || o.pick !== -1, bg: '#0b0e1a' };
    },
  };
};

};
M['reaktion']=(module,exports,require)=>{
// Reaktionsduell: Bei GRÜN so schnell wie möglich tippen – wer zu früh tippt, ist für die Runde raus
module.exports = {
  id: 'reaktion', name: 'Reaktionsduell', icon: '⚡', desc: 'Bei GRÜN tippen – zu früh = raus',
  create(ctx) {
    const ps = new Map();
    let st = 'countdown', t = 0, w = 0, delay = 0, goAt = 0;
    const newRound = () => {
      st = 'countdown'; t = 0; w = 0;
      for (const o of ps.values()) Object.assign(o, { ms: null, early: false, sit: false });
    };

    return {
      join(p) { ps.set(p.id, { p, ms: null, early: false, sit: st !== 'countdown' }); },
      leave(p) { ps.delete(p.id); },
      input(p, m) {
        const o = ps.get(p.id);
        if (!o || m.t !== 'btn' || o.sit) return;
        if (st === 'wait' && !o.early) { o.early = true; ctx.ev({ k: 'early' }); }
        else if (st === 'go' && !o.early && o.ms === null) {
          o.ms = Date.now() - goAt;
          if (!w) w = p.id;
          ctx.ev({ k: 'tap' });
        }
      },
      tick(dt) {
        t += dt;
        const all = [...ps.values()].filter(o => !o.sit);
        if (st === 'countdown') {
          if (all.length && t >= 3) { st = 'wait'; t = 0; delay = 1.5 + Math.random() * 3.5; }
        } else if (st === 'wait') {
          if (all.length && all.every(o => o.early)) { st = 'over'; t = 0; }
          else if (t >= delay) { st = 'go'; t = 0; goAt = Date.now(); ctx.ev({ k: 'go' }); ctx.flush(); }
        } else if (st === 'go') {
          if (t >= 3 || all.every(o => o.early || o.ms !== null)) {
            const wp = ps.get(w);
            if (wp && all.length >= 2) ctx.star(wp.p);
            if (wp) ctx.ev({ k: 'win' });
            st = 'over'; t = 0; ctx.flush();
          }
        } else if (st === 'over' && t >= 3.5) newRound();
      },
      view() {
        return { st, t: +t.toFixed(2), w,
          res: [...ps.values()].map(o => ({ id: o.p.id, ms: o.ms, e: o.early ? 1 : 0, sit: o.sit ? 1 : 0 })) };
      },
      pad(p) {
        const o = ps.get(p.id) || {};
        let txt, bg = '#333';
        if (o.sit) txt = '👀 Zuschauen – nächste Runde bist du dabei';
        else if (st === 'countdown') txt = `Finger bereit… ${Math.max(1, Math.ceil(3 - t))}`;
        else if (st === 'wait') { txt = o.early ? 'Zu früh! 😬' : 'Warte auf GRÜN…'; bg = o.early ? '#555' : '#b33939'; }
        else if (st === 'go') { txt = o.ms !== null ? `${o.ms} ms` : o.early ? 'Zu früh! 😬' : 'JETZT TIPPEN!'; bg = o.early ? '#555' : '#20bf6b'; }
        else txt = w === p.id ? `🏆 Am schnellsten! ${o.ms} ms` : o.ms !== null ? `${o.ms} ms` : 'Runde vorbei';
        return { lay: 'tap', btn: st === 'go' ? 'JETZT!' : 'TIPP', txt, bg };
      },
    };
  },
};

};
M['schlange']=(module,exports,require)=>{
// Schlangen-Battle: Äpfel fressen, wachsen, anderen den Weg abschneiden.
// Crash = zurück auf Länge 3 (die Schlange zerfällt zu Äpfeln). Nach 90 s gewinnt die längste Schlange.
const { vec } = require('./util');

const GW = 60, GH = 38, STEP = 0.1, ROUND = 90, START_LEN = 3, GROW = 3, RESPAWN = 2, BOOST_T = 1, BOOST_CD = 4, MAX_APPLES = 70;

module.exports = {
  id: 'schlange', name: 'Schlangen-Battle', icon: '🐍', desc: 'Fressen, wachsen, abschneiden – 90 Sekunden',
  create(ctx) {
    const sn = new Map();
    let apples = [], st = 'countdown', t = 0, w = 0, acc = 0, left = ROUND, half = false;
    const occ = () => { // belegte Zellen
      const g = new Uint8Array(GW * GH);
      for (const o of sn.values()) if (o.alive) for (const [x, y] of o.body) g[y * GW + x] = 1;
      return g;
    };
    const freeCell = g => {
      for (let i = 0; i < 200; i++) {
        const x = 2 + Math.floor(Math.random() * (GW - 4)), y = 2 + Math.floor(Math.random() * (GH - 4));
        if (!g[y * GW + x] && !apples.some(a => a[0] === x && a[1] === y)) return [x, y];
      }
      return [Math.floor(GW / 2), Math.floor(GH / 2)];
    };
    const spawn = o => {
      const g = occ();
      let x, y, dx, dy;
      for (let i = 0; i < 100; i++) { // freier Platz mit 3 freien Zellen hinter dem Kopf
        [x, y] = freeCell(g);
        [dx, dy] = [[1, 0], [-1, 0], [0, 1], [0, -1]][Math.floor(Math.random() * 4)];
        if ([-2, -1, 1, 2, 3, 4, 5].every(k => { const nx = x + dx * k, ny = y + dy * k; return nx > 0 && ny > 0 && nx < GW - 1 && ny < GH - 1 && !g[ny * GW + nx]; })) break;
      }
      Object.assign(o, { body: [[x, y], [x - dx, y - dy], [x - 2 * dx, y - 2 * dy]],
        dx, dy, want: null, grow: 0, alive: true, dead: 0, boost: 0, cd: 0 });
    };
    const fillApples = () => {
      const g = occ();
      while (apples.length < 3 + sn.size * 2) apples.push([...freeCell(g), 0]);
    };
    const kill = o => {
      o.alive = false; o.dead = 0;
      const [hx, hy] = o.body[0];
      ctx.ev({ k: 'out', x: hx, y: hy, c: o.p.color });
      o.body.forEach(([x, y], i) => { if (i % 2 === 0 && apples.length < MAX_APPLES) apples.push([x, y, 1]); }); // zerfällt zu Äpfeln
    };
    const newRound = () => { st = 'countdown'; t = 0; w = 0; left = ROUND; apples = []; for (const o of sn.values()) spawn(o); fillApples(); };
    const stepAll = boostOnly => {
      const g = occ();
      for (const o of sn.values()) {
        if (!o.alive || (boostOnly && !(o.boost > 0))) continue;
        if (o.want && !(o.want[0] === -o.dx && o.want[1] === -o.dy)) [o.dx, o.dy] = o.want;
        const [hx, hy] = o.body[0], nx = hx + o.dx, ny = hy + o.dy;
        if (nx < 0 || ny < 0 || nx >= GW || ny >= GH || g[ny * GW + nx]) { kill(o); continue; }
        o.body.unshift([nx, ny]); g[ny * GW + nx] = 1;
        const ai = apples.findIndex(a => a[0] === nx && a[1] === ny);
        if (ai >= 0) { o.grow += apples[ai][2] ? 1 : GROW; apples.splice(ai, 1); ctx.ev({ k: 'eat', x: nx, y: ny, c: o.p.color }); }
        if (o.grow > 0) o.grow--; else { const [tx, ty] = o.body.pop(); g[ty * GW + tx] = 0; }
      }
    };

    return {
      join(p) { const o = { p }; sn.set(p.id, o); spawn(o); if (st !== 'countdown') { o.alive = false; o.dead = 0; } },
      leave(p) { sn.delete(p.id); },
      input(p, m) {
        const o = sn.get(p.id);
        if (!o) return;
        if (m.t === 'in') {
          const [x, y] = vec(m);
          if (Math.hypot(x, y) > 0.5) o.want = Math.abs(x) > Math.abs(y) ? [Math.sign(x), 0] : [0, Math.sign(y)];
        } else if (m.t === 'btn' && o.alive && o.cd === 0 && st === 'play') {
          o.boost = BOOST_T; o.cd = BOOST_CD;
          ctx.ev({ k: 'dash', x: o.body[0][0], y: o.body[0][1], c: o.p.color });
        }
      },
      tick(dt) {
        t += dt;
        if (st === 'countdown') { if (sn.size && t >= 3) { st = 'play'; t = 0; ctx.ev({ k: 'go' }); } return; }
        if (st === 'over') { if (t >= 5) newRound(); return; }
        left -= dt;
        for (const o of sn.values()) {
          o.boost = Math.max(0, (o.boost || 0) - dt); o.cd = Math.max(0, (o.cd || 0) - dt);
          if (!o.alive && (o.dead += dt) >= RESPAWN) spawn(o);
        }
        acc += dt;
        while (acc >= STEP / 2) { // halbe Schritte: Boost-Schlangen fahren doppelt so schnell
          acc -= STEP / 2;
          half = !half;
          stepAll(half);
        }
        fillApples();
        if (left <= 0) {
          const ranked = [...sn.values()].sort((a, b) => b.body.length - a.body.length);
          if (ranked[0] && sn.size >= 2 && (!ranked[1] || ranked[0].body.length > ranked[1].body.length)) {
            w = ranked[0].p.id; ctx.star(ranked[0].p); ctx.ev({ k: 'win' });
          }
          st = 'over'; t = 0; left = 0;
        }
      },
      view() {
        return { st, t: +t.toFixed(2), w, W: GW, H: GH, left: Math.ceil(left),
          sn: [...sn.values()].filter(o => o.alive).map(o => ({ id: o.p.id, b: o.body.flat(), bo: o.boost > 0 ? 1 : 0 })),
          ap: apples.flat(), len: Object.fromEntries([...sn.values()].map(o => [o.p.id, o.alive ? o.body.length : 0])) };
      },
      pad(p) {
        const o = sn.get(p.id) || {};
        const txt = st === 'countdown' ? `Gleich geht's los: ${Math.max(1, Math.ceil(3 - t))}`
          : st === 'play' ? (o.alive ? `🐍 Länge ${o.body.length} · noch ${Math.ceil(left)} s` : '💥 Crash – Respawn gleich…')
          : (w === p.id ? '🏆 Längste Schlange! +1 ⭐' : 'Runde vorbei');
        return { lay: 'stick', btn: 'BOOST', cd: +((o.cd || 0) / BOOST_CD).toFixed(2), txt, bg: o.alive ? p.color : '#333' };
      },
    };
  },
};

};
M['simon']=(module,exports,require)=>{
// Simon sagt: Merk dir die Farbfolge auf dem Bildschirm und drück sie auf dem Handy nach.
// Jede Runde wird sie länger. Ein Fehler = raus. Wer am längsten durchhält, gewinnt.
const ON = 0.55, OFF = 0.2;     // Sekunden pro Farbe (an/aus)

module.exports = {
  id: 'simon', name: 'Simon sagt', icon: '🎵', desc: 'Farbfolge merken und nachdrücken',
  create(ctx) {
    const ps = new Map();
    let seq = [], st = 'countdown', t = 0, w = 0, winners = [], startIn = [];
    const active = () => [...ps.values()].filter(o => !o.out && !o.sit);
    const newGame = () => {
      st = 'countdown'; t = 0; w = 0; winners = []; seq = [];
      for (const o of ps.values()) Object.assign(o, { out: false, sit: false, pos: 0, done: false });
    };
    const nextLevel = () => {
      seq.push(Math.floor(Math.random() * 4));
      for (const o of active()) { o.pos = 0; o.done = false; }
      startIn = active().map(o => o.p.id);
      st = 'show'; t = 0; ctx.flush();
    };
    const finish = list => { // list = Gewinner (bei Gleichstand mehrere)
      st = 'over'; t = 0; winners = list.map(o => o.p.id); w = winners[0] || 0;
      if (ps.size >= 2 && list.length) for (const o of list) ctx.star(o.p);
      if (list.length) ctx.ev({ k: 'win' });
      ctx.flush();
    };
    newGame();

    return {
      join(p) { ps.set(p.id, { p, out: false, sit: st !== 'countdown', pos: 0, done: false }); },
      leave(p) { ps.delete(p.id); },
      input(p, m) {
        const o = ps.get(p.id);
        if (!o || o.out || o.sit || o.done || m.t !== 'btn' || st !== 'input') return;
        const b = Number(m.b);
        if (![0, 1, 2, 3].includes(b)) return;
        if (b === seq[o.pos]) {
          o.pos++;
          if (o.pos === seq.length) { o.done = true; ctx.ev({ k: 'tap' }); }
        } else { o.out = true; ctx.ev({ k: 'wrong' }); }
      },
      tick(dt) {
        t += dt;
        if (st === 'countdown') { if (ps.size && t >= 3) nextLevel(); return; }
        if (st === 'show') { if (t >= seq.length * (ON + OFF) + 0.3) { st = 'input'; t = 0; ctx.ev({ k: 'go' }); ctx.flush(); } return; }
        if (st === 'over') { if (t >= 6) newGame(); return; }
        // Eingabe-Phase
        const limit = 3 + seq.length * 0.9;
        if (t >= limit) for (const o of active()) if (!o.done) o.out = true; // zu langsam
        const stillIn = active();
        if (stillIn.every(o => o.done)) {
          const total = [...ps.values()].filter(o => !o.sit).length;
          if (stillIn.length === 0) finish(startIn.map(id => ps.get(id)).filter(Boolean)); // alle im selben Level raus → Gleichstand
          else if (stillIn.length === 1 && total >= 2) finish(stillIn);                 // nur einer übrig
          else nextLevel();
        }
      },
      view() {
        let fl = -1;
        if (st === 'show') { const i = Math.floor(t / (ON + OFF)); if (i < seq.length && t - i * (ON + OFF) < ON) fl = seq[i]; }
        return { st, t: +t.toFixed(2), w, lvl: seq.length, fl, winners,
          pl: [...ps.values()].map(o => ({ id: o.p.id, out: o.out ? 1 : 0, done: o.done ? 1 : 0, sit: o.sit ? 1 : 0, pos: o.pos })) };
      },
      pad(p) {
        const o = ps.get(p.id) || { sit: true };
        let txt;
        if (o.sit) txt = '👀 Zuschauen – nächstes Spiel bist du dabei';
        else if (st === 'countdown') txt = `Simon startet: ${Math.max(1, Math.ceil(3 - t))}`;
        else if (o.out && st !== 'over') txt = '❌ Raus – schau den anderen zu';
        else if (st === 'show') txt = `👀 Schau auf den Bildschirm! Level ${seq.length}`;
        else if (st === 'input') txt = o.done ? '✔ Geschafft – warte auf die anderen' : `Drück die Folge nach: ${o.pos} / ${seq.length}`;
        else txt = winners.includes(p.id) ? `🏆 Gewonnen mit Level ${seq.length}!` : 'Spiel vorbei';
        return { lay: 'quiz', txt, opts: ['ROT', 'BLAU', 'GELB', 'GRÜN'], pick: -1, ok: -1,
                 lock: st !== 'input' || !!o.out || !!o.done || !!o.sit, bg: '#0b0e1a', simon: true };
      },
    };
  },
};

};
M['sprint']=(module,exports,require)=>{
// Tap-Sprint: So schnell wie möglich tippen – wer zuerst im Ziel ist, gewinnt
const GOAL = 60;      // Taps bis ins Ziel
const MIN_GAP = 55;   // ms Mindestabstand zwischen Taps (max. ~18 Taps/s, gegen Auto-Klicker)

module.exports = {
  id: 'sprint', name: 'Tap-Sprint', icon: '🏃', desc: 'Tippen, tippen, tippen – erster im Ziel',
  create(ctx) {
    const ps = new Map();
    let st = 'countdown', t = 0, w = 0, startAt = 0, winT = 0;
    const newRound = () => {
      st = 'countdown'; t = 0; w = 0; winT = 0;
      for (const o of ps.values()) Object.assign(o, { n: 0, fin: null, last: 0, sit: false });
    };

    return {
      join(p) { ps.set(p.id, { p, n: 0, fin: null, last: 0, sit: st !== 'countdown' }); },
      leave(p) { ps.delete(p.id); },
      input(p, m) {
        const o = ps.get(p.id);
        if (!o || o.sit || m.t !== 'btn' || st !== 'play' || o.fin !== null) return;
        const now = Date.now();
        if (now - o.last < MIN_GAP) return;
        o.last = now; o.n++;
        if (o.n >= GOAL) {
          o.fin = now - startAt;
          if (!w) { w = p.id; winT = t; }
          ctx.ev({ k: 'finish' });
        }
      },
      tick(dt) {
        t += dt;
        const all = [...ps.values()].filter(o => !o.sit);
        if (st === 'countdown') {
          if (all.length && t >= 3) { st = 'play'; t = 0; startAt = Date.now(); ctx.ev({ k: 'go' }); ctx.flush(); }
        } else if (st === 'play') {
          if (all.every(o => o.fin !== null) || (w && t - winT >= 5) || t >= 30) {
            const wp = ps.get(w);
            if (wp && all.length >= 2) ctx.star(wp.p);
            if (wp) ctx.ev({ k: 'win' });
            st = 'over'; t = 0;
          }
        } else if (st === 'over' && t >= 4) newRound();
      },
      view() {
        return { st, t: +t.toFixed(2), w, goal: GOAL,
          run: [...ps.values()].filter(o => !o.sit).map(o => ({ id: o.p.id, n: o.n, fin: o.fin })) };
      },
      pad(p) {
        const o = ps.get(p.id) || { n: 0, fin: null, sit: true };
        let txt;
        if (o.sit) txt = '👀 Zuschauen – nächste Runde bist du dabei';
        else if (st === 'countdown') txt = `Finger bereit… ${Math.max(1, Math.ceil(3 - t))}`;
        else if (st === 'play') txt = o.fin !== null ? `🏁 Im Ziel! ${(o.fin / 1000).toFixed(2)} s` : `${o.n} / ${GOAL} – SCHNELLER!`;
        else txt = w === p.id ? `🏆 Gewonnen! ${(o.fin / 1000).toFixed(2)} s` : o.fin !== null ? `🏁 ${(o.fin / 1000).toFixed(2)} s` : 'Nicht ins Ziel gekommen';
        return { lay: 'tap', btn: st === 'play' && o.fin === null ? 'TAP!' : '🏃', txt, bg: p.color };
      },
    };
  },
};

};
M['stoppuhr']=(module,exports,require)=>{
// Zeitgefühl: Die Stoppuhr läuft – nach 3 Sekunden wird sie unsichtbar.
// Tippe genau bei der Zielzeit (z. B. 10 Sekunden). Wer am nächsten dran ist, gewinnt.
const VISIBLE = 3000; // ms sichtbar

module.exports = {
  id: 'stoppuhr', name: 'Zeitgefühl', icon: '⏱️', desc: 'Stoppe blind bei genau X Sekunden',
  create(ctx) {
    const ps = new Map();
    let st = 'countdown', t = 0, w = 0, target = 10, startAt = 0;
    const newRound = () => {
      st = 'countdown'; t = 0; w = 0;
      target = 5 + Math.floor(Math.random() * 11); // 5–15 s
      for (const o of ps.values()) Object.assign(o, { ms: null, sit: false });
    };
    const finish = () => {
      st = 'over'; t = 0;
      const all = [...ps.values()].filter(o => !o.sit && o.ms !== null).sort((a, b) => Math.abs(a.ms - target * 1000) - Math.abs(b.ms - target * 1000));
      if (all[0]) { w = all[0].p.id; if ([...ps.values()].filter(o => !o.sit).length >= 2) ctx.star(all[0].p); ctx.ev({ k: 'win' }); }
      ctx.flush();
    };
    newRound();

    return {
      join(p) { ps.set(p.id, { p, ms: null, sit: st !== 'countdown' }); },
      leave(p) { ps.delete(p.id); },
      input(p, m) {
        const o = ps.get(p.id);
        if (!o || o.sit || m.t !== 'btn' || st !== 'run' || o.ms !== null) return;
        o.ms = Date.now() - startAt;
        ctx.ev({ k: 'tap' });
      },
      tick(dt) {
        t += dt;
        const all = [...ps.values()].filter(o => !o.sit);
        if (st === 'countdown') { if (all.length && t >= 3) { st = 'run'; t = 0; startAt = Date.now(); ctx.ev({ k: 'go' }); ctx.flush(); } }
        else if (st === 'run') { if (all.every(o => o.ms !== null) || t >= target + 5) finish(); }
        else if (st === 'over' && t >= 6) newRound();
      },
      view() {
        const el = st === 'run' ? Date.now() - startAt : 0;
        return { st, t: +t.toFixed(2), w, target, el: el < VISIBLE ? el : -1, done: [...ps.values()].filter(o => o.ms !== null).length,
          res: st === 'over' ? [...ps.values()].filter(o => !o.sit).map(o => ({ id: o.p.id, ms: o.ms })) : [] };
      },
      pad(p) {
        const o = ps.get(p.id) || { ms: null, sit: true };
        let txt;
        if (o.sit) txt = '👀 Zuschauen – nächste Runde bist du dabei';
        else if (st === 'countdown') txt = `Ziel: genau ${target} Sekunden! Start in ${Math.max(1, Math.ceil(3 - t))}`;
        else if (st === 'run') txt = o.ms !== null ? '✋ Gestoppt – warte auf die anderen' : `Tippe bei genau ${target},00 s!`;
        else {
          const d = o.ms === null ? null : (o.ms - target * 1000) / 1000;
          txt = o.ms === null ? 'Nicht gestoppt 😴' : `${(o.ms / 1000).toFixed(2)} s (${d >= 0 ? '+' : ''}${d.toFixed(2)})${w === p.id ? ' 🏆' : ''}`;
        }
        return { lay: 'tap', btn: st === 'run' && o.ms === null ? 'STOPP' : '⏱️', txt, bg: st === 'run' && o.ms === null ? '#1e3799' : '#333' };
      },
    };
  },
};

};
M['sumo']=(module,exports,require)=>{
// Sumo-Arena: Schubs alle aus dem schrumpfenden Ring
const { vec, roundOver } = require('./util');

const G = { R0: 420, RMIN: 110, BALL: 26, ACC: 1500, FRIC: 2.4, DASH: 720, DASH_CD: 2, BUMP: 170,
            SHRINK_DELAY: 6, SHRINK_TIME: 40 };

module.exports = {
  id: 'sumo', name: 'Sumo-Arena', icon: '🥊', desc: 'Schubs alle aus dem schrumpfenden Ring',
  create(ctx) {
    const balls = new Map();
    let st = 'countdown', t = 0, R = G.R0, w = 0;

    const spawnAll = () => {
      const all = [...balls.values()], off = Math.random() * Math.PI * 2;
      all.forEach((o, i) => {
        const a = off + (i / all.length) * Math.PI * 2;
        Object.assign(o, { x: Math.cos(a) * G.R0 * 0.6, y: Math.sin(a) * G.R0 * 0.6, vx: 0, vy: 0, alive: true, cd: 0 });
      });
    };
    const newRound = () => { st = 'countdown'; t = 0; R = G.R0; w = 0; spawnAll(); };
    const dash = o => {
      if (!o.alive || o.cd > 0 || st === 'countdown') return;
      let dx = o.ix, dy = o.iy, l = Math.hypot(dx, dy);
      if (l < 0.2) { dx = o.vx; dy = o.vy; l = Math.hypot(dx, dy); }
      if (l < 1) { const a = Math.random() * Math.PI * 2; dx = Math.cos(a); dy = Math.sin(a); l = 1; }
      o.vx += (dx / l) * G.DASH; o.vy += (dy / l) * G.DASH; o.cd = G.DASH_CD;
      ctx.ev({ k: 'dash', x: Math.round(o.x), y: Math.round(o.y), c: o.p.color });
    };

    return {
      join(p) {
        balls.set(p.id, { p, x: 0, y: 0, vx: 0, vy: 0, ix: 0, iy: 0, cd: 0, alive: false });
        if (st === 'countdown') spawnAll(); // sonst: zuschauen bis zur nächsten Runde
      },
      leave(p) { balls.delete(p.id); },
      input(p, m) {
        const o = balls.get(p.id);
        if (!o) return;
        if (m.t === 'in') [o.ix, o.iy] = vec(m);
        else if (m.t === 'btn') dash(o);
      },
      tick(dt) {
        t += dt;
        const all = [...balls.values()];
        if (st === 'countdown') { if (all.length && t >= 3) { st = 'play'; t = 0; ctx.ev({ k: 'go' }); } }
        else if (st === 'play') {
          R = G.R0 - (G.R0 - G.RMIN) * Math.min(1, Math.max(0, (t - G.SHRINK_DELAY) / G.SHRINK_TIME));
          const alive = all.filter(o => o.alive);
          if (roundOver(alive.length, all.length)) {
            if (all.length >= 2 && alive[0]) { w = alive[0].p.id; ctx.star(alive[0].p); ctx.ev({ k: 'win' }); }
            st = 'over'; t = 0;
          }
        } else if (st === 'over' && t >= 4) newRound();

        // Physik
        const alive = all.filter(o => o.alive);
        for (const o of alive) {
          o.cd = Math.max(0, o.cd - dt);
          if (st === 'countdown') { o.vx = o.vy = 0; continue; }
          o.vx += o.ix * G.ACC * dt; o.vy += o.iy * G.ACC * dt;
          const f = Math.exp(-G.FRIC * dt); o.vx *= f; o.vy *= f;
          o.x += o.vx * dt; o.y += o.vy * dt;
        }
        for (let i = 0; i < alive.length; i++) for (let j = i + 1; j < alive.length; j++) {
          const a = alive[i], b = alive[j];
          let dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
          if (d >= 2 * G.BALL) continue;
          const ov = 2 * G.BALL - d;
          if (d < 1e-3) { const r = Math.random() * Math.PI * 2; dx = Math.cos(r); dy = Math.sin(r); d = 1; }
          const nx = dx / d, ny = dy / d;
          a.x -= nx * ov / 2; a.y -= ny * ov / 2; b.x += nx * ov / 2; b.y += ny * ov / 2;
          const rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny; // > 0 = aufeinander zu
          if (rel > 0) {
            const imp = rel + G.BUMP; // elastischer Stoss + Extra-Bumper-Kick
            a.vx -= nx * imp; a.vy -= ny * imp; b.vx += nx * imp; b.vy += ny * imp;
            if (rel > 150) ctx.ev({ k: 'bump', x: Math.round((a.x + b.x) / 2), y: Math.round((a.y + b.y) / 2), s: Math.round(rel) });
          }
        }
        for (const o of alive) if (Math.hypot(o.x, o.y) > R) {
          ctx.ev({ k: 'out', x: Math.round(o.x), y: Math.round(o.y), c: o.p.color });
          if (st === 'play') o.alive = false;
          else { const a = Math.random() * Math.PI * 2; Object.assign(o, { x: Math.cos(a) * 100, y: Math.sin(a) * 100, vx: 0, vy: 0 }); }
        }
      },
      view() {
        return { st, t: +t.toFixed(2), w, R: Math.round(R), R0: G.R0, B: G.BALL,
          balls: [...balls.values()].filter(o => o.alive).map(o => ({ id: o.p.id, x: Math.round(o.x), y: Math.round(o.y), d: o.cd > 0 ? 0 : 1 })) };
      },
      pad(p) {
        const o = balls.get(p.id), alive = !!(o && o.alive);
        const txt = st === 'countdown' ? `Gleich geht's los: ${Math.max(1, Math.ceil(3 - t))}`
          : st === 'play' ? (alive ? 'Schubs alle raus! 💥' : '💀 Raus – nächste Runde gleich')
          : (w === p.id ? '🏆 Gewonnen! +1 ⭐' : 'Runde vorbei');
        return { lay: 'stick', btn: 'DASH', cd: o ? +(o.cd / G.DASH_CD).toFixed(2) : 0, txt, bg: alive ? p.color : '#333' };
      },
    };
  },
};

};
M['tron']=(module,exports,require)=>{
// Lichtrennen (Tron): Jeder zieht eine Lichtspur – wer in eine Wand oder Spur fährt, ist raus
const { vec, roundOver } = require('./util');

const GW = 80, GH = 50;             // Spielfeld in Zellen
const STEP = 0.075, BOOST_STEP = 0.04; // Sekunden pro Zelle (normal / Boost)
const BOOST_T = 1, BOOST_CD = 4;

module.exports = {
  id: 'tron', name: 'Lichtrennen', icon: '🏍️', desc: 'Tron-Bikes: Wer crasht, fliegt raus',
  create(ctx) {
    const bikes = new Map(), grid = new Uint8Array(GW * GH);
    let st = 'countdown', t = 0, w = 0;

    const spawnAll = () => {
      grid.fill(0);
      const all = [...bikes.values()];
      all.forEach((o, i) => {
        const a = (i / all.length) * Math.PI * 2 + 0.4;
        o.x = Math.round(GW / 2 + Math.cos(a) * GW * 0.38);
        o.y = Math.round(GH / 2 + Math.sin(a) * GH * 0.36);
        const dx = GW / 2 - o.x, dy = GH / 2 - o.y; // Richtung Mitte
        [o.dx, o.dy] = Math.abs(dx) > Math.abs(dy) ? [Math.sign(dx), 0] : [0, Math.sign(dy)];
        Object.assign(o, { want: null, alive: true, acc: 0, boost: 0, cd: 0 });
        grid[o.y * GW + o.x] = o.p.slot + 1;
      });
    };
    const newRound = () => { st = 'countdown'; t = 0; w = 0; spawnAll(); };
    const crash = o => { o.alive = false; ctx.ev({ k: 'out', x: o.x, y: o.y, c: o.p.color }); };
    const step = o => {
      if (o.want && !(o.want[0] === -o.dx && o.want[1] === -o.dy)) [o.dx, o.dy] = o.want; // keine 180°-Wende
      const nx = o.x + o.dx, ny = o.y + o.dy;
      if (nx < 0 || ny < 0 || nx >= GW || ny >= GH || grid[ny * GW + nx]) return crash(o);
      o.x = nx; o.y = ny; grid[ny * GW + nx] = o.p.slot + 1;
    };

    return {
      join(p) {
        bikes.set(p.id, { p, x: 0, y: 0, dx: 1, dy: 0, want: null, alive: false, acc: 0, boost: 0, cd: 0 });
        if (st === 'countdown') spawnAll();
      },
      leave(p) { bikes.delete(p.id); },
      input(p, m) {
        const o = bikes.get(p.id);
        if (!o) return;
        if (m.t === 'in') {
          const [x, y] = vec(m);
          if (Math.hypot(x, y) > 0.5) o.want = Math.abs(x) > Math.abs(y) ? [Math.sign(x), 0] : [0, Math.sign(y)];
        } else if (m.t === 'btn' && o.alive && o.cd === 0 && st === 'play') {
          o.boost = BOOST_T; o.cd = BOOST_CD;
          ctx.ev({ k: 'dash', x: o.x, y: o.y, c: o.p.color });
        }
      },
      tick(dt) {
        t += dt;
        const all = [...bikes.values()];
        if (st === 'countdown') { if (all.length && t >= 3) { st = 'play'; t = 0; ctx.ev({ k: 'go' }); } return; }
        if (st === 'over') { if (t >= 4) newRound(); return; }
        for (const o of all) if (o.alive) {
          o.boost = Math.max(0, o.boost - dt); o.cd = Math.max(0, o.cd - dt);
          o.acc += dt;
          const iv = o.boost > 0 ? BOOST_STEP : STEP;
          while (o.alive && o.acc >= iv) { o.acc -= iv; step(o); }
        }
        const alive = all.filter(o => o.alive);
        if (roundOver(alive.length, all.length)) {
          if (all.length >= 2 && alive[0]) { w = alive[0].p.id; ctx.star(alive[0].p); ctx.ev({ k: 'win' }); }
          st = 'over'; t = 0;
        }
      },
      view() {
        return { st, t: +t.toFixed(2), w, W: GW, H: GH,
          grid: Buffer.from(grid.map(v => 48 + v)).toString('latin1'), // '0' = leer, '1'… = Slot+1
          heads: [...bikes.values()].filter(o => o.alive).map(o => ({ id: o.p.id, x: o.x, y: o.y, b: o.boost > 0 ? 1 : 0 })) };
      },
      pad(p) {
        const o = bikes.get(p.id), alive = !!(o && o.alive);
        const txt = st === 'countdown' ? `Gleich geht's los: ${Math.max(1, Math.ceil(3 - t))} – Richtung wählen!`
          : st === 'play' ? (alive ? 'Joystick = lenken · BOOST = Turbo' : '💥 Gecrasht – nächste Runde gleich')
          : (w === p.id ? '🏆 Gewonnen! +1 ⭐' : 'Runde vorbei');
        return { lay: 'stick', btn: 'BOOST', cd: o ? +(o.cd / BOOST_CD).toFixed(2) : 0, txt, bg: alive ? p.color : '#333' };
      },
    };
  },
};

};
M['util']=(module,exports,require)=>{
// Hilfsfunktionen für alle Spiele
const num = v => (Number.isFinite(+v) ? +v : 0);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// Joystick-Vektor aus einer Nachricht, auf Länge ≤ 1 begrenzt
function vec(m) {
  let x = num(m.x), y = num(m.y);
  const l = Math.hypot(x, y);
  if (l > 1) { x /= l; y /= l; }
  return [x, y];
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Rundenende: ab 2 Spielern, wenn höchstens 1 übrig ist – alleine (Training), wenn keiner mehr übrig ist
const roundOver = (alive, total) => (total >= 2 ? alive <= 1 : alive === 0);

// Bewegung: Joystick beschleunigt, Reibung bremst
function move(o, dt, acc, fric) {
  o.vx += o.ix * acc * dt; o.vy += o.iy * acc * dt;
  const f = Math.exp(-fric * dt);
  o.vx *= f; o.vy *= f;
  o.x += o.vx * dt; o.y += o.vy * dt;
}

// Kreis-Kollisionen aller Paare (gleiche Masse). bump = Extra-Abprall. onHit(a, b, Stärke) bei jeder Berührung.
function collide(list, r, bump, onHit) {
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j];
    let dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
    if (d >= 2 * r) continue;
    const ov = 2 * r - d;
    if (d < 1e-3) { const q = Math.random() * Math.PI * 2; dx = Math.cos(q); dy = Math.sin(q); d = 1; }
    const nx = dx / d, ny = dy / d;
    a.x -= nx * ov / 2; a.y -= ny * ov / 2; b.x += nx * ov / 2; b.y += ny * ov / 2;
    const rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
    if (rel > 0) {
      const imp = rel + bump;
      a.vx -= nx * imp; a.vy -= ny * imp; b.vx += nx * imp; b.vy += ny * imp;
    }
    if (onHit) onHit(a, b, Math.max(0, rel));
  }
}

// Richtung für einen Dash: Joystick, sonst aktuelle Bewegung, sonst zufällig
function dashDir(o) {
  let dx = o.ix, dy = o.iy, l = Math.hypot(dx, dy);
  if (l < 0.2) { dx = o.vx; dy = o.vy; l = Math.hypot(dx, dy); }
  if (l < 1) { const a = Math.random() * Math.PI * 2; return [Math.cos(a), Math.sin(a)]; }
  return [dx / l, dy / l];
}

module.exports = { num, clamp, vec, shuffle, roundOver, move, collide, dashDir };

};
// KUL Konsole · Spiel-Kern. Läuft direkt in der Konsolen-Seite, der Relay reicht nur Nachrichten der Handys durch.
const KUL = (() => {
  const GAMES = ['sumo', 'fussball', 'tron', 'bombe', 'meteor', 'huegel', 'muenzen', 'schlange', 'flappy',
                 'reaktion', 'sprint', 'stoppuhr', 'quiz', 'mathe', 'farbe', 'simon'].map(n => require('./' + n));
  const COLORS = ['#ff4757', '#1e90ff', '#2ed573', '#ffa502', '#a55eea', '#00d2d3', '#ff6b81', '#eccc68', '#7bed9f', '#70a1ff'];
  const MAX = COLORS.length, GRACE = 8000; // so lange bleibt ein Platz nach Verbindungsabbruch frei
  const players = new Map(), conns = new Map(); // conns: Verbindungs-Nr. → Spieler oder null
  let saved = {}, nextId = 1, mode = 'menu', game = null, gameDef = null, events = [], hub = null, onScreen = () => {};
  try { saved = JSON.parse(localStorage.getItem('kulStars') || '{}'); } catch {}
  const save = p => { saved[p.name] = p.stars; try { localStorage.setItem('kulStars', JSON.stringify(saved)); } catch {} };
  const list = () => [...players.values()];
  const host = () => list().filter(p => p.conn !== null).sort((a, b) => (a.local ? 1 : 0) - (b.local ? 1 : 0) || a.id - b.id)[0] || null;
  let gameMeta = [];
  const meta = () => { gameMeta = GAMES.map(g => ({ id: g.id, name: g.name, icon: g.icon, desc: g.desc })); };
  meta();
  // Eigenständige 3D-Spiele (games.json) laufen in einem iframe und bekommen dieselben Handys
  const LOBBY = ['lobby', 'matchEnd'];
  const ext = d => ({ id: d.id, name: d.name, icon: d.icon, desc: d.desc, create(ctx) {
    const st = new Map(); let to = null;
    const out = m => { if (to) to(m); };
    const push = o => out({ t: 'pad', id: o.p.id, m: { t: 'in', x: o.x, y: o.y, j: o.j, b: o.b, d: o.d, h: o.h } });
    window.EXT = {
      attach(f) { to = f; for (const o of st.values()) { out({ t: 'pad-join', id: o.p.id, name: o.p.name, local: !!o.p.local && !o.p.kb, kb: !!o.p.kb }); push(o); } },
      fromGame(e) {
        const go = (o, m) => {
          if (!o || !m) return;
          if (m.t === 'you') { o.you = m; if (m.phase === 'matchEnd' && (m.win || m.place === 1) && !o.won) { o.won = true; ctx.star(o.p); } if (m.phase !== 'matchEnd') o.won = false; ctx.flush(); }
          else if (m.t === 'buzz') tx(o.p.conn, { t: 'buzz', p: +m.p || 0 });
          else if (m.t === 'full') { o.full = true; ctx.flush(); }
          else if (m.t === 'boost') o.boost = m.v;
        };
        if (e.t === 'to') go(st.get(e.id), e.m); else if (e.t === 'all') for (const o of st.values()) go(o, e.m);
      },
    };
    const startable = o => o.you && LOBBY.includes(o.you.phase) && (o.you.captain || o.p.local || host() === o.p);
    const go = () => { const c = [...st.values()].find(o => o.you && o.you.captain); if (c) out({ t: 'pad', id: c.p.id, m: { t: 'start' } }); };
    return {
      ext: d.file,
      join(p) { const o = { p, x: 0, y: 0, j: 0, d: 0, b: false, you: null }; st.set(p.id, o); out({ t: 'pad-join', id: p.id, name: p.name, local: !!p.local && !p.kb, kb: !!p.kb }); push(o); },
      leave(p) { if (st.delete(p.id)) out({ t: 'pad-leave', id: p.id }); },
      input(p, m) {
        const o = st.get(p.id); if (!o) return;
        const num = v => Math.max(-1, Math.min(1, Number(v) || 0));
        if (m.t === 'in') { o.x = num(m.x); o.y = num(m.y); push(o); }
        else if (m.t === 'btn') { if (p.local && startable(o)) go(); else { o.j++; o.h = true; push(o); } }
        else if (m.t === 'bu') { if (o.h) { o.h = false; push(o); } }
        else if (m.t === 'b2') { const on = !!m.on; if (on && !o.b) o.d++; o.b = on; push(o); }
        else if (m.t === 'look') out({ t: 'pad', id: p.id, m: { t: 'look', x: Math.max(-400, Math.min(400, Number(m.x) || 0)), y: Math.max(-400, Math.min(400, Number(m.y) || 0)) } });
        else if (m.t === 'x') out({ t: 'pad', id: p.id, m: { t: 'x', i: m.i | 0 } });
        else if (m.t === 'go' && startable(o)) go();
      },
      tick() {}, view: () => ({ ext: d.file, st: 'ext', t: 0 }),
      pad(p) {
        const o = st.get(p.id) || {}, y = o.you || {}, L = y.labels || {}, end = y.phase === 'matchEnd';
        const txt = o.full ? 'Spiel ist voll, schau zu' : !o.you ? 'Spiel lädt…' : startable(o) ? (end ? 'Vorbei! Nochmal?' : 'Alle da? Dann los!') : y.phase === 'lobby' ? 'Gleich geht es los' : end ? 'Runde vorbei'
          : y.phase === 'ghost' ? 'Raus! Du spukst weiter' : y.phase === 'wait' ? 'Bereit machen' : (y.title || (y.teamName ? 'Team ' + y.teamName : 'Los!'));
        return { lay: 'stick', btn: L.j || d.a, btn2: L.b || d.b, x: Array.isArray(L.x) ? L.x.slice(0, 8) : null, look: !!L.look, go: !!startable(o), cd: 0, txt, bg: y.teamColor || y.color || p.color };
      },
    };
  } });
  const tx = (conn, o) => { if (conn > 0 && hub && hub.readyState === 1) hub.send('s' + conn + '|' + JSON.stringify(o)); };
  const ctx = { ev: e => events.push(e), star: (p, n = 1) => { p.stars += n; save(p); }, flush: () => sendPads(true) };

  function start(id) {
    const def = GAMES.find(g => g.id === id);
    if (!def || !players.size) return;
    gameDef = def; game = def.create(ctx); mode = 'game';
    for (const p of list()) game.join(p);
    events.push({ k: 'start' }); sendPads(true);
  }
  function menu() { game = null; gameDef = null; mode = 'menu'; events.push({ k: 'menu' });
    const r = conns.get(-1); conns.delete(-1); if (r) remove(r); // die Fernbedienung steigt nach jedem Spiel aus
    sendPads(true); }
  function join(conn, m) {
    const cid = String(m.cid || '').slice(0, 40);
    const old = cid && list().find(p => p.cid === cid);
    if (old) { // gleiches Handy ist zurück: Platz, Host-Rolle und Spielstand bleiben
      if (old.conn !== null && old.conn !== conn) { conns.set(old.conn, null); if (hub) hub.send('x' + old.conn); }
      old.conn = conn; conns.set(conn, old); return;
    }
    if (players.size >= MAX) { tx(conn, { t: 'full' }); return; }
    const used = new Set(list().map(p => p.slot)), slot = [...Array(MAX).keys()].find(i => !used.has(i));
    const clean = Array.from(String(m.name || '').replace(/[\u0000-\u001f\u007f]/g, '').trim()).slice(0, 12).join('');
    let name = clean || `Spieler ${nextId}`;
    for (let n = 2; list().some(p => p.name === name); n++) name = `${(clean || 'Spieler').slice(0, 10)} ${n}`;
    const p = { id: nextId++, local: conn === -1, kb: conn === -1 && kb, cid, conn, name, slot, color: COLORS[slot], stars: Object.hasOwn(saved, name) ? +saved[name] || 0 : 0 };
    players.set(p.id, p); conns.set(conn, p);
    if (game) game.join(p);
    events.push({ k: 'join' });
  }
  function drop(conn) {
    const p = conns.get(conn); conns.delete(conn);
    if (!p || p.conn !== conn) return;
    p.conn = null; p.gone = Date.now();
    if (game) game.input(p, { t: 'in', x: 0, y: 0 });
  }
  function remove(p) { save(p); players.delete(p.id); if (game) game.leave(p); if (!players.size && mode === 'game') menu(); }
  // Fernbedienung am Beamer spielt selbst mit (Verbindung -1)
  let kb = false;
  function remoteJoin(k) {
    kb = !!k; const l = list().find(p => p.local); if (l) { l.kb = kb; return; }
    join(-1, { cid: 'fernbedienung', name: kb ? 'Tastatur' : 'Beamer', local: true }); const p = conns.get(-1); sendPads(true);
  }
  function message(conn, raw) {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object' || m.t === 'ping') return;
    const me = conns.get(conn);
    if (m.t === 'join') { if (!me) { join(conn, m); sendPads(true); } return; }
    if (!me) return;
    const isHost = host() === me;
    if (m.t === 'pick') { if (isHost && mode === 'menu') start(String(m.g)); }
    else if (m.t === 'menu') { if (isHost && mode === 'game') menu(); }
    else if (game && (m.t !== 'bu' || game.ext)) game.input(me, m);
  }
  // Handys: nur senden, wenn sich etwas geändert hat (sonst alle 2 s ein Lebenszeichen)
  function sendPads(force) {
    const h = host(), now = Date.now();
    for (const p of players.values()) {
      if (p.conn === null) continue;
      const base = { t: 'me', mode, n: p.name, c: p.color, s: p.stars, h: h === p, hn: h ? h.name : '', pl: players.size };
      const o = mode === 'menu' ? { ...base, lay: 'menu', games: gameMeta } : { ...base, gname: gameDef.name, ...game.pad(p) };
      const s = JSON.stringify(o);
      if (!force && s === p.last && now - p.lastAt < 2000) continue;
      p.last = s; p.lastAt = now; tx(p.conn, o);
    }
  }
  const snap = () => {
    const h = host();
    const s = { t: 's', mode, gid: gameDef ? gameDef.id : '', ev: events, hid: h ? h.id : 0, games: gameMeta,
      ps: list().map(p => ({ id: p.id, n: p.name, c: p.color, s: p.stars, slot: p.slot, off: p.conn === null })), g: game ? game.view() : null };
    events = []; return s;
  };
  function connect() {
    hub = new WebSocket('ws://' + location.host + '/hub?k=' + new URLSearchParams(location.search).get('k'));
    hub.onmessage = e => {
      const d = e.data, k = d[0];
      if (k === '+') conns.set(+d.slice(1), null);
      else if (k === '-') { drop(+d.slice(1)); sendPads(true); }
      else if (k === 'm') { const i = d.indexOf('|'); message(+d.slice(1, i), d.slice(i + 1)); }
    };
    hub.onclose = () => { for (const c of [...conns.keys()]) if (c > 0) drop(c); setTimeout(connect, 500); };
  }
  let frame = 0, last = performance.now(), acc = 0;
  setInterval(() => {
    const now = performance.now(); acc = Math.min(0.2, acc + (now - last) / 1000); last = now;
    // Fester Takt: auch auf langsamen Beamern laufen die Spiele gleich schnell
    while (acc >= 1 / 60) {
      acc -= 1 / 60; if (game) game.tick(1 / 60);
      if (++frame % 6 === 0) sendPads();
      if (frame % 60 === 0) for (const p of list()) if (p.conn === null && Date.now() - p.gone > GRACE) remove(p);
    }
    onScreen(snap());
  }, 1000 / 40);
  function load(l) { for (const d of [...l].reverse()) if (d && /^g-[\w-]+\.html$/.test(d.file) && !GAMES.some(g => g.id === d.id)) GAMES.unshift(ext(d)); meta(); }
  const remoteSend = m => { if (conns.get(-1)) message(-1, JSON.stringify(m)); };
  const remotePad = () => { const p = conns.get(-1); return p && game ? game.pad(p) : null; };
  return { get remoteKb() { const p = conns.get(-1); return !!(p && p.kb); }, start, menu, connect, load, remoteJoin, remoteSend, remotePad, get games() { return gameMeta; }, get players() { return players.size; }, get mode() { return mode; }, set screen(f) { onScreen = f; } };
})();
