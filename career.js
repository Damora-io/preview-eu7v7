/* Ends United 7v7: CAREER (round 6, Nishan 2026-12-18). No DOM, no screens: game.js draws it.
   Your record keeps going game after game: wins / losses / ties, points, touchdowns, picks, 20 achievements, and a ladder
   Rookie -> Starter -> All-Star -> Legend -> Hall of Fame (wins + achievements). Saved on this phone only (localStorage,
   one JSON under KEY). No name, nothing typed, nothing sent: the online Hall of Fame waits for a brand's yes (plan page).

   Every finished game (quick drill or full game, never the How to play demo) calls record(career, game):
     game = { full: bool, mode: 'one'|'two', level: 'rookie'|'pro', eu, riv, res: 'won'|'lost'|'tied',
              stats: { comp, att, yds, td }, picks, swats, ot: bool, half: { eu, riv } | null,
              tds, two: bool, dive, bomb: bool, longTD, jukes }
   and gets back { c (the new career), newAch: [ids], from, to (ladder steps), promoted: bool }. */
(function (root, factory) {
  const C = factory();
  if (typeof module === 'object' && module.exports) module.exports = C; else root.EUCareer = C;
})(typeof self !== 'undefined' ? self : this, function () {
  const KEY = 'eu7v7-career';

  // the ladder: wins across both modes + achievements (the plan page has the why)
  const LADDER = [
    { id: 'rookie', name: 'Rookie', w: 0, a: 0 },
    { id: 'starter', name: 'Starter', w: 3, a: 0 },
    { id: 'allstar', name: 'All-Star', w: 10, a: 5 },
    { id: 'legend', name: 'Legend', w: 25, a: 10 },
    { id: 'hof', name: 'Hall of Fame', w: 40, a: 15 }
  ];

  // 20 achievements; t(g, c) is read after the game is added to the career c
  const win = (g) => g.res === 'won';
  const ACH = [
    { id: 'first_td', name: 'First score', d: 'Score a touchdown', t: (g) => g.tds >= 1 },
    { id: 'first_win', name: 'First W', d: 'Win a game', t: win },
    { id: 'two_pt', name: 'Go for two', d: 'Make a 2-point convert', t: (g) => g.two },
    { id: 'lay_out', name: 'Lay out', d: 'Make a diving catch', t: (g) => g.dive >= 1 },
    { id: 'bomb', name: 'The bomb', d: 'Complete a 40+ yard throw', t: (g) => g.bomb },
    { id: 'house', name: 'House call', d: 'Score from 35+ yards out', t: (g) => g.longTD >= 35 },
    { id: 'ankles', name: 'Ankle breaker', d: '3 jukes or spins in a game', t: (g) => g.jukes >= 3 },
    { id: 'hat_trick', name: 'Hat trick', d: '3 touchdowns in a game', t: (g) => g.tds >= 3 },
    { id: 'perfect', name: 'Perfect', d: 'Win with no misses (5+ throws)', t: (g) => win(g) && g.stats.att >= 5 && g.stats.comp === g.stats.att },
    { id: 'drill_master', name: 'Drill master', d: '28+ points in a 2 MIN drill', t: (g) => !g.full && g.mode === 'two' && g.eu >= 28 },
    { id: 'ballhawk', name: 'Ballhawk', d: 'Intercept a pass on defense', t: (g) => g.full && g.picks >= 1 },
    { id: 'swat', name: 'Not today', d: 'Knock down a pass on defense', t: (g) => g.full && g.swats >= 1 },
    { id: 'shutout', name: 'Shutout', d: 'Win a full game, Rivals score 0', t: (g) => g.full && win(g) && g.riv === 0 },
    { id: 'blowout', name: 'Blowout', d: 'Win a full game by 21+', t: (g) => g.full && win(g) && g.eu - g.riv >= 21 },
    { id: 'comeback', name: 'Comeback', d: 'Win after trailing at the half', t: (g) => g.full && win(g) && !!g.half && g.half.eu < g.half.riv },
    { id: 'sudden', name: 'Sudden death', d: 'Win in overtime', t: (g) => g.full && win(g) && g.ot },
    { id: 'pro', name: 'Pro', d: 'Beat PRO in a full game', t: (g) => g.full && win(g) && g.level === 'pro' },
    { id: 'on_a_roll', name: 'On a roll', d: 'Win 3 games in a row', t: (g, c) => c.streak >= 3 },
    { id: 'regular', name: 'Regular', d: 'Play 10 games', t: (g, c) => c.games >= 10 },
    { id: 'iron_man', name: 'Iron man', d: 'Play 50 games', t: (g, c) => c.games >= 50 }
  ];

  function fresh() {
    return { v: 1, games: 0, drills: 0, full: 0, w: 0, l: 0, t: 0, proW: 0, pts: 0, ptsAg: 0, td: 0, comp: 0, att: 0, yds: 0,
      longTD: 0, picks: 0, swats: 0, streak: 0, bestStreak: 0, best: null, ach: {}, step: 0 };
  }
  function parse(txt) {
    try { const o = JSON.parse(txt || ''); if (o && o.v === 1) { const c = Object.assign(fresh(), o); c.ach = Object.assign({}, o.ach || {}); return c; } } catch (e) {}
    return fresh();
  }
  const stars = (c) => ACH.filter((a) => c.ach[a.id]).length;
  function stepOf(c) { const n = stars(c); let k = 0; LADDER.forEach((s, i) => { if (c.w >= s.w && n >= s.a) k = i; }); return k; }
  // what the next step still needs: { name, w, a } (null at the top)
  function next(c) { const k = stepOf(c); if (k >= LADDER.length - 1) return null; const s = LADDER[k + 1]; return { name: s.name, w: Math.max(0, s.w - c.w), a: Math.max(0, s.a - stars(c)), need: s }; }

  function record(c0, g) {
    const c = Object.assign(fresh(), c0); c.ach = Object.assign({}, c0.ach || {});
    const from = stepOf(c);
    c.games++; if (g.full) c.full++; else c.drills++;
    if (g.res === 'won') { c.w++; c.streak++; if (g.full && g.level === 'pro') c.proW++; } else { c.streak = 0; if (g.res === 'lost') c.l++; else c.t++; }
    c.bestStreak = Math.max(c.bestStreak, c.streak);
    c.pts += g.eu; c.ptsAg += g.riv; c.td += g.tds; c.comp += g.stats.comp || 0; c.att += g.stats.att || 0; c.yds += Math.round(g.stats.yds || 0);
    c.longTD = Math.max(c.longTD, g.longTD || 0); c.picks += g.picks || 0; c.swats += g.swats || 0;
    if (!c.best || g.eu - g.riv > c.best.eu - c.best.riv || (g.eu - g.riv === c.best.eu - c.best.riv && g.eu > c.best.eu)) {
      if (g.res === 'won') c.best = { eu: g.eu, riv: g.riv, full: !!g.full, level: g.level, mode: g.mode };
    }
    const newAch = [], day = new Date().toISOString().slice(0, 10);
    for (const a of ACH) if (!c.ach[a.id] && a.t(g, c)) { c.ach[a.id] = day; newAch.push(a.id); }
    const to = stepOf(c); c.step = to;
    return { c, newAch, from, to, promoted: to > from };
  }

  return { KEY, LADDER, ACH, fresh, parse, record, stars, stepOf, next };
});
