/* Ends United 7v7: the bot brain (round 4, Package G). Moved out of bot.mjs so bot.mjs (quick drill) and fullgame.js
   (the RIVALS offense in FULL GAME) play with the same hands. No DOM. Browser: window.EUBrain; node: require('./botbrain.js').

   offense(S, s, sk, r, st, o): one call per sim tick, BEFORE S.tick(s). Reads the field and calls the sim's own controls
   (pick, hike, throwTo, dive, stick, juke, spin, chooseConvert). sk = a SKILL row, r = its own seeded random (lcg),
   st = its memory between ticks (makeState()), o = FULL GAME extras (undefined in bot.mjs, so the drill bot plays and
   draws its random numbers exactly as before the move: proven by `node bot.mjs`, byte for byte):
     o.readDelay  s   he reads the defenders where they were this long ago (a person's reaction lag)
     o.scramble   0-1 chance he takes off and runs when nobody is open (open < o.scrOpen yd) at his release time
     o.pressure   0-1 chance he takes off when a rusher first gets within 2.5 yd before he has thrown
     st.snapAt    s   (set by fullgame.js) snap at this play-clock time instead of his own think time
   defHand(...): a simulated person on DEFENSE in the full game (fullbot.mjs only): taps a coverage card, steers the
   ringed defender with a lag, flicks a dive with a timing error. Drives fullgame.js through its input API only. */
(function (root, factory) {
  const B = factory();
  if (typeof module === 'object' && module.exports) module.exports = B; else root.EUBrain = B;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // the drill bot's two hands (unchanged from bot.mjs, 12-15)
  const SKILL = {
    casual: { noise: 2.0, release: [1.0, 2.8], think: [1.6, 3.2], juke: 0.25, dive: 0.5, read: 0.5 },
    decent: { noise: 1.1, release: [1.1, 2.6], think: [1.2, 2.4], juke: 0.6, dive: 0.9, read: 0.85 }
  };
  function gauss(r) { return Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(2 * Math.PI * r()); }
  // the bot's own random stream (same LCG and seeding as bot.mjs)
  function lcg(seed) { let a = seed * 7919 + 13; return () => { a = (a * 1103515245 + 12345) & 0x7fffffff; return a / 0x7fffffff; }; }
  function makeState() { return { wait: 0, release: 0, cd: 0, snapAt: null, pressured: false }; }

  // where a defender was `sec` ago (his own trail, recorded by the sim every live tick)
  function pastOf(S, d, sec) {
    const n = d.hist.length / 4, k = Math.max(0, n - 1 - Math.round(sec / S.DT)) * 4;
    return n ? { x: d.hist[k], y: d.hist[k + 1], vx: d.hist[k + 2], vy: d.hist[k + 3] } : { x: d.x, y: d.y, vx: d.vx, vy: d.vy };
  }

  function offense(S, s, sk, r, st, o) {
    if (s.phase === 'call') {
      if (s.phaseT < 0.01) wait(s, sk, r, st);
      if (st.snapAt != null ? s.phaseT >= st.snapAt : s.phaseT >= st.wait) { S.pick(s, Math.floor(r() * 3)); S.hike(s); st.release = sk.release[0] + r() * (sk.release[1] - sk.release[0]); st.pressured = false; }
    } else if (s.phase === 'convert') {
      if (s.phaseT > 1.2) S.chooseConvert(s, r() < 0.7 ? 1 : 2);
    } else if (s.phase === 'live') {
      const b = s.ball;
      if (o && b.state === 'held' && o.pressure && !st.pressured && s.passT < st.release) {
        // a rusher in his face before he is ready: sometimes he takes off
        const q = s.off[0]; let near = 1e9; for (const d of s.def) if (d.rush) near = Math.min(near, Math.hypot(d.x - q.x, d.y - q.y));
        if (near < 2.5) { st.pressured = true; if (r() < o.pressure) return scramble(s); }
      }
      if (b.state === 'held' && s.passT >= st.release) throwIt(S, s, sk, r, o);
      else if (b.state === 'air' && b.diver == null && b.target != null && r() < 0.5) {
        const p = s.off[b.target], left = b.tf - b.t, d = Math.hypot(p.x - b.tx, p.y - b.ty);
        if (left < 0.4 && d > S.REACH + left * 5 && d < S.DIVE_REACH + 1.5 && r() < sk.dive) S.dive(s);
      } else if (b.state === 'carried') {
        const c = s.off[b.carrier];
        let n = null, nd = 1e9; for (const d of s.def) { const k = Math.hypot(d.x - c.x, d.y - c.y); if (k < nd && d.x > c.x - 1.5) { nd = k; n = d; } }
        let dx = 1, dy = 0;
        if (n && nd < 5) { dy = (c.y >= n.y ? 1 : -1) * (5 - nd) / 4; }
        if (c.y < 3) dy = Math.max(dy, 0.4); if (c.y > 33) dy = Math.min(dy, -0.4);
        S.stick(s, dx, dy);
        if (st.cd <= 0 && n && nd < 1.9) { st.cd = 0.5; if (r() < sk.juke) { if (nd < 1.5 && r() < 0.5) S.spin(s); else S.juke(s, 0.3, c.y >= n.y ? 1 : -1); } }
        if (c.x >= S.GOAL - 2 && st.cd <= 0) { st.cd = 1; S.juke(s, 1, 0); }
        st.cd -= S.DT;
      }
    }
  }
  function wait(s, sk, r, st) { st.wait = sk.think[0] + r() * (sk.think[1] - sk.think[0]); }

  function throwIt(S, s, sk, r, o) {
    // read the field: for each receiver, where he'll be when the ball gets there and how open he is
    let best = null, bs = -1e9, bestOpen = 0;
    const lag = o && o.readDelay ? o.readDelay : 0;
    for (let i = 1; i < s.off.length; i++) {
      let tf = 0.8, pr = null;
      for (let k = 0; k < 3; k++) { pr = S.project(s, i, tf); tf = S.flightTime(Math.hypot(pr.x - s.off[0].x, pr.y - s.off[0].y)); }
      let open = 1e9;
      for (const d0 of s.def) { const d = lag ? pastOf(S, d0, lag) : d0; open = Math.min(open, Math.hypot(d.x + d.vx * tf * 0.6 - pr.x, d.y + d.vy * tf * 0.6 - pr.y)); }
      const gain = pr.x - s.los, inb = pr.y > 0.5 && pr.y < 35.5 && pr.x < 69;
      const score = (inb ? 0 : -50) + Math.min(open, 5) * 2.2 + gain * 0.12 + (r() - 0.5) * (1 - sk.read) * 14;
      if (score > bs) { bs = score; best = pr; bestOpen = open; }
    }
    // FULL GAME only: nobody open, sometimes he takes off and runs instead
    if (o && o.scramble && bestOpen < o.scrOpen && r() < o.scramble) return scramble(s);
    S.throwTo(s, best.x + gauss(r) * sk.noise, best.y + gauss(r) * sk.noise);
  }

  // the QB keeps it and runs (FULL GAME rival only; the quick drill has no QB run). The sim's run-after-catch rules
  // carry him: same speed, same touch = down, same out of bounds, same touchdown.
  function scramble(s) {
    const q = s.off[0];
    s.ball = { state: 'carried', carrier: 0, x: q.x, y: q.y, h: 1.1 };
    s.ev.push({ e: 'scramble' });
  }

  // ---------- a simulated person on defense (fullbot.mjs; Package J can reuse it for a bot-driven game) ----------
  // prof: card [s, s] tap time, keep = share that keep the preselected card, every = s between stick updates (a thumb
  // is not a servo), aim = yd of aim error, react = s before he turns to the ball, diveP = how often he flicks when he
  // is in range, sigma = s of timing error on the flick, bias = s he flicks early (+) on average.
  const DEF_HAND = {
    casual: { card: [1.5, 3.5], keep: 0.6, every: 0.3, aim: 2.5, react: 0.4, diveP: 0.45, sigma: 0.16, bias: 0.05, pre: 0.5 },
    decent: { card: [1.0, 2.5], keep: 0.3, every: 0.15, aim: 1.0, react: 0.22, diveP: 0.8, sigma: 0.08, bias: 0.0, pre: 1 }
  };
  function makeDefState() { return { cardAt: 0, carded: false, upd: 0, ball: null, flickAt: null, sx: 0, sy: 0, on: false }; }
  function defHand(FG, g, prof, r, st) {
    const S = FG.S, s = g.s;
    if (!prof || g.phase !== 'play' || g.poss !== 'riv') return;
    if (s.phase === 'call') {
      if (s.phaseT < 0.01) { st.cardAt = prof.card[0] + r() * (prof.card[1] - prof.card[0]); st.carded = false; st.ball = null; st.on = r() < prof.pre; }
      if (!st.carded && s.phaseT >= st.cardAt) { st.carded = true; FG.cover(g, r() < prof.keep ? g.card : FG.CARDS[Math.floor(r() * 3)]); }
      FG.defStick(g, null);
      return;
    }
    if (s.phase !== 'live' || g.user < 0) { FG.defStick(g, null); return; }
    const d = s.def[g.user], b = s.ball;
    if (b.state === 'air') {
      if (st.ball !== b) {   // a new ball in the air: does he go for it, and how good is his flick
        st.ball = b; st.flickAt = null;
        if (r() < prof.diveP) st.flickAt = prof.bias + gauss(r) * prof.sigma;   // flick error vs the ideal moment
      }
      const left = b.tf - b.t, dd = Math.hypot(d.x - b.tx, d.y - b.ty);
      if (st.flickAt != null && d.dive <= 0 && d.laid <= 0 && dd <= FG.K.DIVE_LEN + FG.K.DIVE_HANDS && left <= dd / FG.K.DIVE_V + st.flickAt) { FG.defDive(g); st.flickAt = null; }
    }
    st.upd -= S.DT; if (st.upd > 0) return;
    st.upd = prof.every;
    let tx, ty;
    if (b.state === 'held') {
      if (!st.on) { FG.defStick(g, null); return; }   // thumb not down yet: the AI plays him
      let n = null, nd = 1e9; for (let i = 1; i < s.off.length; i++) { const o = s.off[i], k = Math.hypot(o.x - d.x, o.y - d.y); if (k < nd) { nd = k; n = o; } }
      tx = n.x + n.vx * 0.4 + 1.5; ty = n.y + n.vy * 0.4;   // stay with the closest man, a step deeper
    } else if (b.state === 'air') {
      if (b.t < prof.react) return;                        // still turning to the ball: the stick holds
      tx = b.tx; ty = b.ty;
    } else if (b.state === 'carried') {
      const c = s.off[b.carrier]; tx = c.x + c.vx * 0.35; ty = c.y + c.vy * 0.35;
    } else return;
    tx += gauss(r) * prof.aim * 0.5; ty += gauss(r) * prof.aim * 0.5;
    const L = Math.hypot(tx - d.x, ty - d.y);
    if (L < 0.4) FG.defStick(g, null); else FG.defStick(g, (tx - d.x) / L, (ty - d.y) / L);
  }

  return { SKILL, DEF_HAND, gauss, lcg, makeState, makeDefState, offense, throwIt, scramble, defHand, pastOf };
});
