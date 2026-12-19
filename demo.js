/* Ends United 7v7: the How to play demo plan (Damora, 2026-12-15). No DOM.
   plan(S) plays a scripted drive through sim.js from a fixed seed and returns what to do at which sim tick:
     actions: [{ tick, a: 'pick'|'hike' (the snap)|'throw'|'dive'|'stick'|'juke', ... }]   (applied at that tick, before it is stepped)
     cues:    [{ tick, key, gesture }]                                       (the game freezes there and shows the gesture)
   Play 1: pick Flood, touch the QB (snap), pull back from him and throw a little long, flick to dive, diving catch. Play 2: quick throw, catch, thumb to run,
   flick to juke a defender, touchdown, celebrate. The game replays the same actions at the same ticks, so the screen
   shows exactly this plan. DEMO.seed / los / over were found by demo_seed.mjs (node). */
(function (root, factory) {
  const D = factory();
  if (typeof module === 'object' && module.exports) module.exports = D; else root.EUDemo = D;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const DEMO = { seed: 9, los: 18, over: 2.6 };

  function plan(S, opt = DEMO) {
    const g = S.create({ mode: 'two', seed: opt.seed });
    S.place(g, opt.los);
    const actions = [], cues = [], DT = S.DT;
    let tick = 0, fail = '';
    const at = (a) => actions.push({ tick, ...a });
    const cue = (key, gesture) => cues.push({ tick, key, gesture: gesture || { type: 'none' } });
    const evs = [];
    const step = () => { const e = S.tick(g); tick++; for (const x of e) evs.push({ tick, ...x }); return e; };
    const run = (sec) => { const n = Math.round(sec / DT); for (let i = 0; i < n; i++) step(); };
    const has = (name, from) => evs.some((e) => e.e === name && e.tick > from);

    // ---- play 1: pick, hike, throw long, dive ----
    run(0.4);
    cue('pick', { type: 'tap', el: 'card', i: 2 }); at({ a: 'pick', i: 2 }); S.pick(g, 2);
    run(0.25);
    cue('snap', { type: 'qb' }); at({ a: 'hike' }); S.hike(g);
    while (g.phase === 'live' && g.passT < 1.35) step();
    if (g.phase !== 'live') return { ok: false, why: 'sacked' };
    // the most open receiver 12+ yards out; throw a little past where he'll be so he has to lay out
    let best = null, bs = -1e9;
    for (let i = 1; i < g.off.length; i++) {
      let tf = 0.9, pr = null; for (let k = 0; k < 4; k++) { pr = S.project(g, i, tf); tf = S.flightTime(Math.hypot(pr.x - g.off[0].x, pr.y - g.off[0].y)); }
      const pr2 = S.project(g, i, Math.max(0.05, tf - 0.12)), dx = pr.x - pr2.x, dy = pr.y - pr2.y, L = Math.hypot(dx, dy) || 1;
      let open = 1e9; for (const d of g.def) open = Math.min(open, Math.hypot(d.x - pr.x, d.y - pr.y));
      const gain = pr.x - g.los, ok = pr.y > 3 && pr.y < 33 && gain > 8 && pr.x < S.GOAL - 1;
      const sc = (ok ? 0 : -99) + Math.min(open, 6) + gain * 0.05;
      if (sc > bs) { bs = sc; best = { i, x: pr.x + dx / L * opt.over, y: pr.y + dy / L * opt.over }; }
    }
    const t1 = tick;
    cue('throw', { type: 'drag', x: best.x, y: best.y }); at({ a: 'throw', x: best.x, y: best.y }); S.throwTo(g, best.x, best.y);
    let dove = false;
    while (g.phase === 'live') {
      const b = g.ball;
      if (!dove && b.state === 'air' && b.tf - b.t <= 0.34) {
        const r = g.off[b.target == null ? 1 : b.target], d = Math.hypot(r.x - b.tx, r.y - b.ty);
        if (d < S.REACH + 0.6) { fail = 'no dive needed'; break; }
        cue('air', { type: 'flick' }); at({ a: 'dive' }); S.dive(g); dove = true;
      }
      step();
    }
    if (fail) return { ok: false, why: fail };
    const c1 = evs.find((e) => e.e === 'catch' && e.tick > t1);
    if (!dove || !c1 || !c1.dive) return { ok: false, why: 'no diving catch' };
    while (g.phase !== 'call') { step(); if (g.phase === 'over' || g.phase === 'recap') return { ok: false, why: 'drive ended' }; }

    // ---- play 2: quick throw, catch, run, juke, touchdown ----
    run(0.5); at({ a: 'pick', i: 0 }); S.pick(g, 0);
    run(0.35); at({ a: 'hike' }); S.hike(g);
    while (g.phase === 'live' && g.passT < 0.95) step();
    best = null; bs = -1e9;
    for (let i = 1; i < g.off.length; i++) {
      let tf = 0.7, pr = null; for (let k = 0; k < 4; k++) { pr = S.project(g, i, tf); tf = S.flightTime(Math.hypot(pr.x - g.off[0].x, pr.y - g.off[0].y)); }
      let open = 1e9; for (const d of g.def) open = Math.min(open, Math.hypot(d.x - pr.x, d.y - pr.y));
      const gain = pr.x - g.los, ok = pr.y > 3 && pr.y < 33 && gain > 1.5 && gain < 10 && S.GOAL - pr.x > 3, sc = (ok ? 0 : -99) + Math.min(open, 6);
      if (sc > bs) { bs = sc; best = { x: pr.x, y: pr.y }; }
    }
    const t2 = tick;
    at({ a: 'throw', x: best.x, y: best.y }); S.throwTo(g, best.x, best.y);
    while (g.phase === 'live' && g.ball.state === 'air') step();
    if (g.ball.state !== 'carried') return { ok: false, why: 'play 2 not caught' };
    cue('run', { type: 'thumb' }); const tc = tick;
    let juked = false, spun = false, last = null;
    while (g.phase === 'live') {
      const c = g.off[g.ball.carrier];
      let n = null, nd = 1e9; for (const d of g.def) { const k = Math.hypot(d.x - c.x, d.y - c.y); if (k < nd && d.x > c.x - 1) { nd = k; n = d; } }
      let dx = 1, dy = 0;
      if (n && nd < 5) dy = (c.y >= n.y ? 1 : -1) * (5 - nd) / 5;
      if (c.y < 3) dy = Math.max(dy, 0.4); if (c.y > 33) dy = Math.min(dy, -0.4);
      const L = Math.hypot(dx, dy); dx /= L; dy /= L;
      if (!last || Math.abs(last.dx - dx) + Math.abs(last.dy - dy) > 0.08) { at({ a: 'stick', dx, dy }); S.stick(g, dx, dy); last = { dx, dy }; }
      let m = null, md = 1e9; for (const d of g.def) { const k = Math.hypot(d.x - c.x, d.y - c.y); if (k < md) { md = k; m = d; } }
      if (!juked && m && md < 2.5 && c.x < S.GOAL - 1.5 && (tick - tc) * DT > 0.45) { n = m;
        const jx = 0.35, jy = c.y >= n.y ? 1 : -1;
        cue('juke', { type: 'flick', dx: jx, dy: jy }); at({ a: 'juke', dx: jx, dy: jy }); S.juke(g, jx, jy); juked = true;
      } else if (juked && !spun && g.jukeCd <= 0 && m && md < 1.7) {
        cue('spin', { type: 'tap' }); at({ a: 'spin' }); S.spin(g); spun = true;
      }
      step();
    }
    if (!juked) return { ok: false, why: 'no juke' };
    if (!has('td', t2)) return { ok: false, why: 'no touchdown' };
    run(2.2);
    cue('rules', { type: 'none' });
    return { ok: true, actions, cues, endTick: tick, opt, score: g.score.eu };
  }

  return { DEMO, plan };
});
