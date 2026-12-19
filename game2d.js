/* Ends United 7v7 grey box: drawing, input (touch, mouse, keys), camera, sound, screens.
   The rules live in sim.js (EUSim); this file turns input into sim calls and draws what the sim says.
   Damora, 2026-12-15. */
(() => {
  'use strict';
  const S = window.EUSim;
  const $ = (q) => document.querySelector(q);
  const cv = $('#field'), cx = cv.getContext('2d');
  const coarse = matchMedia('(pointer: coarse)').matches;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const qs = new URLSearchParams(location.search);
  const BEST_KEY = 'eu7v7-best';
  const store = { get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} } };

  // ---------- the field picture: world x -26..76, y -6..42 at 24 px a yard (same mapping as the Blender render) ----------
  const PX = 24, FX0 = -26, FY0 = -6, FW = 102, FH = 48;
  const fieldImg = document.createElement('canvas');
  fieldImg.width = FW * PX; fieldImg.height = FH * PX;
  (function paintField() {
    const g = fieldImg.getContext('2d');
    g.scale(PX, PX); g.translate(-FX0, -FY0);
    g.fillStyle = '#0f1512'; g.fillRect(FX0, FY0, FW, FH);
    for (let x = 0; x < 50; x += 5) { g.fillStyle = (x / 5) % 2 ? '#22522f' : '#1d4a2b'; g.fillRect(x, 0, 5, 36); }
    g.fillStyle = '#25282b'; g.fillRect(-20, 0, 20, 36); g.fillRect(50, 0, 20, 36);
    const W = 'rgba(255,255,255,.86)';
    const line = (x1, y1, x2, y2, w) => { g.strokeStyle = W; g.lineWidth = w; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); };
    line(-20, 0, 70, 0, 0.28); line(-20, 36, 70, 36, 0.28); line(-20, 0, -20, 36, 0.28); line(70, 0, 70, 36, 0.28);
    line(0, 0, 0, 36, 0.34); line(50, 0, 50, 36, 0.34);
    for (let x = 5; x < 50; x += 5) line(x, 0, x, 36, 0.13);
    for (let x = 1; x < 50; x++) { if (x % 5 === 0) continue; for (const y of [0.5, 12, 23.3, 34.8]) line(x, y, x, y + 0.7, 0.1); }
    g.fillStyle = W; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = 'bold 2.4px Arial Narrow, Arial, sans-serif';
    for (const [x, n] of [[10, 40], [20, 30], [30, 20], [40, 10]]) {
      g.save(); g.translate(x, 32.2); g.fillText(String(n), 0, 0); g.restore();
      g.save(); g.translate(x, 3.8); g.rotate(Math.PI); g.fillText(String(n), 0, 0); g.restore();
    }
    // EU badge placeholder at midfield (the real badge comes with the Blender field)
    g.save(); g.translate(25, 18); g.globalAlpha = 0.55;
    g.strokeStyle = W; g.lineWidth = 0.35; g.beginPath(); g.arc(0, 0, 6, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 0.2; g.beginPath(); g.arc(0, 0, 5.1, 0, Math.PI * 2); g.stroke();
    g.font = 'italic 900 5px Arial Black, Arial, sans-serif'; g.fillText('EU', 0, 0.3);
    g.font = 'bold 1.1px Arial, sans-serif'; g.fillText('E N D S', 0, -3.7); g.fillText('U N I T E D', 0, 3.9);
    g.restore();
    g.font = '900 4.3px Arial Black, Arial, sans-serif'; g.fillStyle = 'rgba(255,255,255,.8)';
    g.save(); g.translate(-10, 18); g.rotate(-Math.PI / 2); g.fillText('ENDS UNITED', 0, 0); g.restore();
    g.save(); g.translate(60, 18); g.rotate(Math.PI / 2); g.fillText('ENDS UNITED', 0, 0); g.restore();
  })();
  // a Blender picture can replace the grey field: ?field=../art/field.webp (same mapping)
  if (qs.get('field')) { const im = new Image(); im.onload = () => { const g = fieldImg.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(im, 0, 0, fieldImg.width, fieldImg.height); }; im.src = qs.get('field'); }

  // ---------- canvas + camera ----------
  let W = 0, H = 0, DPR = 1;
  const cam = { x: 22, y: 17, s: 10 };
  function resize() {
    DPR = Math.min(2, window.devicePixelRatio || 1);
    W = cv.clientWidth; H = cv.clientHeight;
    cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
    cx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }
  addEventListener('resize', resize); resize();
  const sx = (x) => W / 2 + (x - cam.x) * cam.s, sy = (y) => H / 2 + (y - cam.y) * cam.s;
  const fitS = () => H / 44;                 // the whole width of the field fits under the scoreboard and above the hint
  function camTarget() {
    let x = 22, y = 17, s = fitS();
    if (G) {
      const b = G.ball;
      if (G.phase === 'call' || (G.phase === 'live' && b.state === 'held')) { x = G.los + 13; }
      else if (b.state === 'air') { x = (b.x0 + b.tx) / 2 + 4; s = H / 38; y = 17 + (b.ty - 17) * 0.3; }
      else if (b.state === 'carried' || G.phase === 'dead' || G.phase === 'td') { x = b.x + 6; y = b.y; s = H / 32; }
    }
    s = Math.max(s, W / FW);
    return { x, y, s };
  }
  function clampCam() {
    const hw = W / 2 / cam.s, hh = H / 2 / cam.s;
    cam.x = hw * 2 >= FW ? FX0 + FW / 2 : Math.max(FX0 + hw, Math.min(FX0 + FW - hw, cam.x));
    cam.y = hh * 2 >= FH ? FY0 + FH / 2 : Math.max(FY0 + hh, Math.min(FY0 + FH - hh, cam.y));
  }

  // ---------- sound (synthesised, no files) ----------
  let AC = null;
  function unlock() { if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { AC = null; } } if (AC && AC.state === 'suspended') AC.resume(); }
  function tone(f, dur, type = 'sine', vol = 0.15, f2) {
    if (!AC) return; const t = AC.currentTime, o = AC.createOscillator(), g = AC.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(g).connect(AC.destination); o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(dur, freq, vol = 0.2, q = 1) {
    if (!AC) return; const t = AC.currentTime, n = Math.floor(AC.sampleRate * dur), buf = AC.createBuffer(1, n, AC.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.min(1, (n - i) / (n * 0.6));
    const s = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain(); s.buffer = buf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); s.connect(f).connect(g).connect(AC.destination); s.start(t);
  }
  const sfx = {
    whistle: () => { tone(2900, 0.32, 'square', 0.035); tone(3050, 0.32, 'sine', 0.05); },
    snap: () => noise(0.08, 500, 0.25, 1.5),
    throw: () => noise(0.22, 1400, 0.12, 0.7),
    catch: () => { tone(120, 0.12, 'sine', 0.3, 70); noise(0.06, 900, 0.15); },
    bad: () => tone(160, 0.3, 'sawtooth', 0.06, 110),
    td: () => { noise(1.6, 700, 0.18, 0.4); [392, 523, 659, 784].forEach((f, i) => setTimeout(() => tone(f, 0.3, 'triangle', 0.1), i * 110)); },
    tick: () => tone(1200, 0.05, 'sine', 0.06)
  };

  // ---------- state ----------
  let G = null;                  // the game (sim state)
  const V = { t: 0, banner: null, bannerT: 0, parts: [], shake: 0, over: false, mode: 'two', aim: null, ptr: null, keys: new Set(), firstThrow: true, did: { call: 0, held: 0, air: 0, carried: 0 } };
  const hud = $('#hud'), cards = $('#cards'), hikeBtn = $('#hike'), hint = $('#hint'), banner = $('#banner');
  const plStart = $('#start'), plEnd = $('#end'), plConv = $('#convert');

  // device-matched how-to line
  $('#how').textContent = coarse
    ? 'Drag back and let go to throw. Flick to dive for it. After the catch, thumb anywhere to run, flick to juke.'
    : 'Mouse: click, drag back, release to throw. Keys: 1 2 3 pick a play, Space to hike, dive or juke, arrows or WASD to run.';

  // a route as drawn: the open-ended "keep going" leg is cut short
  function shortRoute(r, p, u) {
    if (r.sit) return r.pts;
    const a = r.pts[r.pts.length - 2] || p, b = r.pts[r.pts.length - 1];
    return r.pts.slice(0, -1).concat([{ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u }]);
  }

  // play cards with a little route drawing each
  const cardEls = S.PLAYS.map((p, i) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'card'; b.setAttribute('aria-pressed', i === 0);
    const c = document.createElement('canvas'); c.width = 268; c.height = 112;
    const name = document.createElement('b'); name.textContent = p.name;
    if (!coarse) { const k = document.createElement('kbd'); k.textContent = i + 1; name.appendChild(k); }
    b.append(c, name); cards.appendChild(b);
    b.addEventListener('click', () => { unlock(); if (G) S.pick(G, i); b.blur(); });
    drawCard(c, i); return b;
  });
  function drawCard(c, i) {
    const g = c.getContext('2d'), los = 10, off = S.formation(los).map((o) => ({ ...o }));
    const mx = (x) => (x - (los - 6)) / 34 * c.width, my = (y) => y / 36 * c.height;
    g.fillStyle = '#1a3a24'; g.fillRect(0, 0, c.width, c.height);
    g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 2; g.beginPath(); g.moveTo(mx(los), 0); g.lineTo(mx(los), c.height); g.stroke();
    g.lineWidth = 4; g.lineCap = 'round'; g.lineJoin = 'round';
    for (const r of S.routesFor(off, i)) {
      const p = off[r.i]; g.strokeStyle = r.sit ? '#bdbdbd' : '#f2a531'; g.beginPath(); g.moveTo(mx(p.x), my(p.y));
      const pts = shortRoute(r, p, 0.25);
      for (const q of pts) g.lineTo(mx(Math.min(q.x, los + 28)), my(q.y)); g.stroke();
    }
    for (const p of off) { g.fillStyle = p.pos === 'QB' ? '#f2a531' : '#fff'; g.beginPath(); g.arc(mx(p.x), my(p.y), 6, 0, Math.PI * 2); g.fill(); }
  }

  // ---------- screens ----------
  function start(mode) {
    unlock();
    V.mode = mode; V.over = false; V.parts = []; V.banner = null; V.ptr = null; V.aim = null;
    const seed = qs.get('seed') ? +qs.get('seed') : (Date.now() ^ (Math.random() * 1e9)) >>> 0;
    G = S.create({ mode, seed });
    plStart.hidden = true; plEnd.hidden = true; plConv.hidden = true; hud.hidden = false;
    say('Your ball at the 40', 1.6);
    sfx.whistle();
    cam.x = G.los + 13; cam.y = 17; cam.s = fitS();
  }
  function finish() {
    V.over = true;
    const sc = G.score.eu, old = +(store.get(BEST_KEY) || 0); if (sc > old) store.set(BEST_KEY, sc);
    $('#f-eu').textContent = sc; $('#f-riv').textContent = G.score.riv;
    $('#verdict').textContent = sc > G.score.riv ? 'Ends United wins' : sc === G.score.riv ? 'All square' : 'Rival takes it. Run it back.';
    $('#end-k').textContent = S.MODES[G.mode].name + ' · final';
    $('#st-comp').textContent = G.stats.comp + '/' + G.stats.att; $('#st-yds').textContent = Math.round(G.stats.yds);
    $('#st-td').textContent = G.stats.td; $('#st-best').textContent = Math.max(old, sc);
    setTimeout(() => { hud.hidden = true; cards.hidden = true; hikeBtn.hidden = true; hint.hidden = true; plEnd.hidden = false; $('#again').focus({ preventScroll: true }); }, 1400);
  }
  $('#go2').addEventListener('click', () => start('two'));
  $('#go1').addEventListener('click', () => start('one'));
  $('#again').addEventListener('click', () => start(V.mode));
  $('#menu').addEventListener('click', () => { plEnd.hidden = true; plStart.hidden = false; G = null; });
  hikeBtn.addEventListener('click', () => { unlock(); if (G) S.hike(G); hikeBtn.blur(); });
  $('#c1').addEventListener('click', () => G && S.chooseConvert(G, 1));
  $('#c2').addEventListener('click', () => G && S.chooseConvert(G, 2));

  function say(text, sec, cls) { V.banner = { text, cls: cls || '' }; V.bannerT = sec; banner.textContent = text; banner.className = 'banner ' + (cls || ''); banner.hidden = false; }

  // ---------- sim events -> screen ----------
  function onEvents(evs) {
    for (const e of evs) {
      if (e.e === 'snap') { sfx.snap(); V.did.call++; }
      else if (e.e === 'throw') { sfx.throw(); V.firstThrow = false; V.did.held++; V.did.air += 0.34; }
      else if (e.e === 'dive') { say('Lay out!', 0.8); V.did.air += 2; }
      else if (e.e === 'catch') { sfx.catch(); V.did.carried += 0.5; if (e.dive) burst(G.ball.x, G.ball.y, 26, '#f2a531'); }
      else if (e.e === 'int') { sfx.bad(); }
      else if (e.e === 'juke') { burst(G.ball.x, G.ball.y, 10, '#ffffff'); V.did.carried += 2; }
      else if (e.e === 'dead') {
        sfx.whistle();
        const bad = ['int', 'sack'].includes(e.kind) || /Incomplete|Dropped|Knocked|Broken|fingertips/.test(e.text);
        say(e.text, 1.6, e.kind === 'int' ? 'bad' : '');
        if (bad && e.kind !== 'inc') sfx.bad();
      }
      else if (e.e === 'first') { say('First down', 1.4); sfx.tick(); }
      else if (e.e === 'td') { say('Touchdown!', 2, 'big'); sfx.td(); V.shake = 0.5; burst(G.ball.x, G.ball.y, reduce ? 20 : 90, '#f2a531'); }
      else if (e.e === 'conv') { say(e.ok ? 'Convert good! +' + e.pts : 'Convert no good', 1.6, e.ok ? 'big' : 'bad'); if (e.ok) sfx.td(); }
      else if (e.e === 'recap') { say(G.recap.text, 2.8, e.pts ? 'bad' : ''); }
      else if (e.e === 'drive') { say('Your ball at the 40', 1.4); }
      else if (e.e === 'clock0') { sfx.whistle(); }
      else if (e.e === 'over') finish();
    }
  }
  function burst(x, y, n, color) {
    for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, v = 2 + Math.random() * 9; V.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0, max: 0.5 + Math.random() * 0.6, color }); }
  }

  // ---------- input: touch and mouse (pointer events), keys ----------
  const pt = (e) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top, t: performance.now() }; };
  const Lmax = () => Math.max(150, 0.42 * H);           // full-length throw = this many px of pull
  function landingFromDrag(p0, p) {
    const dx = p0.x - p.x, dy = p0.y - p.y, L = Math.hypot(dx, dy);
    if (L < 1) return null;
    const d = Math.min(1, L / Lmax()) * S.MAX_THROW, q = G.off[0];
    return { ...S.aim(G, q.x + dx / L * d, q.y + dy / L * d), L };
  }
  cv.addEventListener('pointerdown', (e) => {
    if (!G || V.over) return;
    unlock();
    try { cv.setPointerCapture(e.pointerId); } catch (err) {}
    const p = pt(e);
    V.ptr = { id: e.pointerId, type: e.pointerType, p0: p, p, pts: [p] };
    onPointerMove(p);
  });
  cv.addEventListener('pointermove', (e) => { if (V.ptr && V.ptr.id === e.pointerId) { const p = pt(e); V.ptr.p = p; V.ptr.pts.push(p); if (V.ptr.pts.length > 30) V.ptr.pts.shift(); onPointerMove(p); } });
  cv.addEventListener('pointerup', (e) => { if (V.ptr && V.ptr.id === e.pointerId) { onPointerUp(pt(e)); V.ptr = null; } });
  cv.addEventListener('pointercancel', () => { V.ptr = null; V.aim = null; if (G) S.stick(G, null); });

  function onPointerMove(p) {
    const b = G.ball, ptr = V.ptr;
    if (G.phase === 'live' && b.state === 'held') {
      const a = landingFromDrag(ptr.p0, p); V.aim = a && a.L > 18 ? a : null;
    } else if (G.phase === 'live' && b.state === 'carried' && !V.keys.size) {
      const c = G.off[b.carrier];
      if (ptr.type === 'mouse') {                       // mouse: the runner follows the cursor
        const dx = p.x - sx(c.x), dy = p.y - sy(c.y), L = Math.hypot(dx, dy);
        S.stick(G, L > 8 ? dx / L : null, L > 8 ? dy / L : null);
      } else {                                          // touch: thumb anywhere is a joystick
        const dx = p.x - ptr.p0.x, dy = p.y - ptr.p0.y, L = Math.hypot(dx, dy);
        if (L > 10) S.stick(G, dx / Math.max(L, 36), dy / Math.max(L, 36));
      }
    }
  }
  function onPointerUp(p) {
    const ptr = V.ptr, b = G.ball, dt = p.t - ptr.p0.t, dx = p.x - ptr.p0.x, dy = p.y - ptr.p0.y, L = Math.hypot(dx, dy);
    // a flick = short, fast swipe (judged on the last ~180 ms so a long hold that ends in a flick still counts)
    const recent = ptr.pts.filter((q) => p.t - q.t < 180), r0 = recent[0] || ptr.p0;
    const fdx = p.x - r0.x, fdy = p.y - r0.y, fL = Math.hypot(fdx, fdy), flick = fL > 26 && (p.t - r0.t) < 200 || (dt < 260 && L > 24);
    if (G.phase === 'live' && b.state === 'held') {
      const a = landingFromDrag(ptr.p0, p); V.aim = null;
      if (a && a.L > 24) S.throwTo(G, a.x, a.y);
    } else if (G.phase === 'live' && b.state === 'air') {
      if (flick) S.dive(G);
    } else if (G.phase === 'live' && b.state === 'carried') {
      if (flick) { const fx = fL > 26 ? fdx : dx, fy = fL > 26 ? fdy : dy; S.juke(G, fx, fy); }
      if (!V.keys.size) S.stick(G, null);
    }
  }

  const KEYDIR = { ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1], ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0] };
  function keyVec() { let x = 0, y = 0; for (const k of V.keys) { const d = KEYDIR[k]; if (d) { x += d[0]; y += d[1]; } } return { x, y }; }
  addEventListener('keydown', (e) => {
    if (e.target && e.target.tagName === 'BUTTON' && (e.code === 'Enter' || e.code === 'Space') && (!G || V.over || !plStart.hidden)) return;  // let buttons on plates work
    if (!G) { if (e.code === 'Enter') { e.preventDefault(); start('two'); } return; }
    if (V.over) return;
    unlock();
    if (KEYDIR[e.code]) { e.preventDefault(); V.keys.add(e.code); return; }
    const b = G.ball;
    if (G.phase === 'call') {
      if (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3') S.pick(G, +e.code.slice(-1) - 1);
      if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); if (!e.repeat) S.hike(G); }
    } else if (G.phase === 'convert') {
      if (e.code === 'Digit1') S.chooseConvert(G, 1); if (e.code === 'Digit2') S.chooseConvert(G, 2);
    } else if (G.phase === 'live' && e.code === 'Space' && !e.repeat) {
      e.preventDefault();
      if (b.state === 'air') S.dive(G);
      else if (b.state === 'carried') { const v = keyVec(); if (v.x || v.y) S.juke(G, v.x === 0 && v.y !== 0 ? 0.3 : v.x, v.y); else S.juke(G, null, null); }
    }
  });
  addEventListener('keyup', (e) => { if (KEYDIR[e.code]) { V.keys.delete(e.code); if (G && G.ball.state === 'carried') { const v = keyVec(); S.stick(G, v.x || v.y ? v.x : null, v.y); } } });
  addEventListener('blur', () => { V.keys.clear(); if (G) S.stick(G, null); });

  // ---------- update ----------
  let acc = 0, last = performance.now();
  function update(dt) {
    V.t += dt;
    if (G && !V.over) {
      if (G.ball.state === 'carried' && V.keys.size) { const v = keyVec(); S.stick(G, v.x || v.y ? v.x : null, v.y); }
      const scale = G.slowT > 0 ? 0.35 : 1;
      acc = Math.min(acc + dt * scale, 0.25);
      while (acc >= S.DT) { acc -= S.DT; onEvents(S.tick(G)); if (V.over) break; }
      if (G.ball.state !== 'held') V.aim = null;
      ui();
    }
    if (V.bannerT > 0) { V.bannerT -= dt; if (V.bannerT <= 0) banner.hidden = true; }
    for (const p of V.parts) { p.life += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.94; p.vy *= 0.94; }
    V.parts = V.parts.filter((p) => p.life < p.max);
    V.shake = Math.max(0, V.shake - dt);
    const t = camTarget(), k = 1 - Math.exp(-dt * 3.5);
    cam.x += (t.x - cam.x) * k; cam.y += (t.y - cam.y) * k; cam.s += (t.s - cam.s) * k; clampCam();
  }

  let lastUi = '';
  function ui() {
    const c = Math.ceil(G.clock), m = Math.floor(c / 60), s = c % 60, ct = m + ':' + String(s).padStart(2, '0');
    const call = G.phase === 'call', live = G.phase === 'live', b = G.ball;
    let h = '';
    const need = (k) => V.did[k] < 2;   // hints fade out once you've done the thing twice
    if (call && need('call')) h = coarse ? 'Pick a play, then HIKE' : 'Pick a play (1 2 3), then HIKE (Space)';
    else if (live && b.state === 'held' && need('held')) h = coarse ? 'Drag back anywhere, let go to throw' : 'Click, drag back, release to throw';
    else if (live && b.state === 'air' && need('air')) h = coarse ? 'Flick to dive' : 'Space or flick to dive';
    else if (live && b.state === 'carried' && need('carried')) h = coarse ? 'Thumb anywhere to run · flick to juke' : 'Hold the mouse or arrows/WASD to run · Space to juke';
    const key = [ct, G.score.eu, G.score.riv, S.downText(G), call, G.play, h, G.phase, call ? Math.ceil(S.PLAY_CLOCK - G.phaseT) : 0].join('|');
    if (key === lastUi) return; lastUi = key;
    $('#clock').textContent = ct; $('#clock').classList.toggle('low', G.clock <= 15);
    $('#s-eu').textContent = G.score.eu; $('#s-riv').textContent = G.score.riv;
    $('#dnd').textContent = S.downText(G);
    cards.hidden = !call; hikeBtn.hidden = !call;
    if (call) { $('#pclock').textContent = Math.max(0, Math.ceil(S.PLAY_CLOCK - G.phaseT)); cardEls.forEach((el, i) => el.setAttribute('aria-pressed', i === G.play)); }
    plConv.hidden = G.phase !== 'convert';
    hint.hidden = !h; hint.textContent = h;
  }

  // ---------- draw ----------
  function draw() {
    cx.setTransform(DPR, 0, 0, DPR, 0, 0);
    cx.fillStyle = '#0b0c0d'; cx.fillRect(0, 0, W, H);
    const shk = V.shake > 0 && !reduce ? V.shake * 8 : 0;
    if (shk) cx.translate((Math.random() - 0.5) * shk, (Math.random() - 0.5) * shk);
    // blit only the visible part of the field picture
    const vx0 = Math.max(FX0, cam.x - W / 2 / cam.s), vy0 = Math.max(FY0, cam.y - H / 2 / cam.s), vx1 = Math.min(FX0 + FW, cam.x + W / 2 / cam.s), vy1 = Math.min(FY0 + FH, cam.y + H / 2 / cam.s);
    if (vx1 > vx0 && vy1 > vy0) cx.drawImage(fieldImg, (vx0 - FX0) * PX, (vy0 - FY0) * PX, (vx1 - vx0) * PX, (vy1 - vy0) * PX, sx(vx0), sy(vy0), (vx1 - vx0) * cam.s, (vy1 - vy0) * cam.s);
    if (!G) return;
    const s = cam.s, R = Math.max(0.8 * s, 11), b = G.ball;

    // line of scrimmage and line to gain
    if (G.phase === 'call' || G.phase === 'live') {
      cx.lineWidth = Math.max(2, 0.18 * s);
      cx.strokeStyle = 'rgba(120,170,255,.85)'; cx.beginPath(); cx.moveTo(sx(G.los), sy(0)); cx.lineTo(sx(G.los), sy(36)); cx.stroke();
      if (G.line < S.GOAL && !G.convert) { cx.strokeStyle = '#f2a531'; cx.beginPath(); cx.moveTo(sx(G.line), sy(0)); cx.lineTo(sx(G.line), sy(36)); cx.stroke(); }
    }
    // the called play's routes before the snap
    if (G.phase === 'call') {
      cx.setLineDash([Math.max(4, 0.4 * s), Math.max(4, 0.4 * s)]); cx.lineWidth = Math.max(2, 0.14 * s); cx.lineCap = 'round';
      for (const r of S.routesFor(G.off, G.play)) {
        const p = G.off[r.i]; cx.strokeStyle = r.sit ? 'rgba(255,255,255,.55)' : 'rgba(242,165,49,.8)';
        cx.beginPath(); cx.moveTo(sx(p.x), sy(p.y));
        const pts = shortRoute(r, p, 0.3);
        for (const q of pts) cx.lineTo(sx(q.x), sy(q.y)); cx.stroke();
      }
      cx.setLineDash([]);
    }

    // players: shadows first, then bodies
    const all = G.off.concat(G.def);
    cx.fillStyle = 'rgba(0,0,0,.35)';
    for (const p of all) { cx.beginPath(); cx.ellipse(sx(p.x) + R * 0.25, sy(p.y) + R * 0.3, R, R * 0.8, 0, 0, Math.PI * 2); cx.fill(); }
    for (const p of G.def) drawPlayer(p, R, false);
    G.off.forEach((p, i) => drawPlayer(p, R, true, i));

    // pass clock ring around the QB
    if (G.phase === 'live' && b.state === 'held') {
      const q = G.off[0], left = Math.max(0, 1 - G.passT / S.PASS_CLOCK);
      cx.lineWidth = Math.max(3, 0.22 * s); cx.strokeStyle = 'rgba(255,255,255,.18)';
      cx.beginPath(); cx.arc(sx(q.x), sy(q.y), R + 7, 0, Math.PI * 2); cx.stroke();
      cx.strokeStyle = left < 0.25 ? '#ff5a3c' : '#f2a531';
      cx.beginPath(); cx.arc(sx(q.x), sy(q.y), R + 7, -Math.PI / 2, -Math.PI / 2 + left * Math.PI * 2); cx.stroke();
    }
    // the aim: dotted arc to a landing ring
    if (V.aim) {
      const a = V.aim, q = G.off[0], ok = a.y >= 0 && a.y <= 36 && a.x <= S.BACK;
      cx.fillStyle = ok ? 'rgba(255,255,255,.9)' : 'rgba(255,120,90,.9)';
      const n = Math.max(8, Math.round(a.d / 1.6));
      for (let i = 1; i < n; i++) { const u = i / n, x = q.x + (a.x - q.x) * u, y = q.y + (a.y - q.y) * u, h = S.heightAt(a.d, u); cx.beginPath(); cx.arc(sx(x), sy(y) - h * s * 0.45, Math.max(2, 0.12 * s) * (1 + h * 0.06), 0, Math.PI * 2); cx.fill(); }
      cx.lineWidth = Math.max(2, 0.16 * s); cx.strokeStyle = ok ? '#f2a531' : '#ff785a';
      cx.beginPath(); cx.arc(sx(a.x), sy(a.y), S.REACH * s, 0, Math.PI * 2); cx.stroke();
      cx.beginPath(); cx.arc(sx(a.x), sy(a.y), 2.5, 0, Math.PI * 2); cx.stroke();
    }
    // the ball: ground shadow + ball lifted by its height
    if (b.state === 'air') {
      cx.lineWidth = Math.max(2, 0.12 * s); cx.strokeStyle = 'rgba(242,165,49,.6)'; cx.setLineDash([4, 5]);
      cx.beginPath(); cx.arc(sx(b.tx), sy(b.ty), S.REACH * s, 0, Math.PI * 2); cx.stroke(); cx.setLineDash([]);
    }
    if (b.state === 'air' || b.state === 'dead' || b.state === 'carried') {
      const h = b.state === 'air' ? b.h : 1.1, gx = sx(b.x), gy = sy(b.y);
      cx.fillStyle = 'rgba(0,0,0,.4)'; cx.beginPath(); cx.ellipse(gx + h * s * 0.12, gy + h * s * 0.16, 0.38 * s, 0.24 * s, 0, 0, Math.PI * 2); cx.fill();
      if (b.state === 'air') {
        const ang = Math.atan2(b.ty - b.y0, b.tx - b.x0), k = 1 + h * 0.07;
        cx.save(); cx.translate(gx, gy - h * s * 0.45); cx.rotate(ang);
        cx.fillStyle = '#7a4a24'; cx.beginPath(); cx.ellipse(0, 0, Math.max(6, 0.5 * s) * k, Math.max(4, 0.3 * s) * k, 0, 0, Math.PI * 2); cx.fill();
        cx.strokeStyle = '#fff'; cx.lineWidth = 1.2; cx.beginPath(); cx.moveTo(-2 * k, 0); cx.lineTo(2 * k, 0); cx.stroke(); cx.restore();
      }
    }
    // particles
    for (const p of V.parts) { cx.globalAlpha = 1 - p.life / p.max; cx.fillStyle = p.color; cx.fillRect(sx(p.x) - 2, sy(p.y) - 2, 4, 4); }
    cx.globalAlpha = 1;
    if (G.slowT > 0 && !reduce) { cx.fillStyle = 'rgba(242,165,49,.08)'; cx.fillRect(-20, -20, W + 40, H + 40); }
  }

  function drawPlayer(p, R, eu, i) {
    const x = sx(p.x), y = sy(p.y), b = G.ball;
    const carrier = eu && ((b.state === 'held' && i === 0) || (b.state === 'carried' && b.carrier === i));
    const diving = p.dive > 0 || p.laid > 0;
    cx.save(); cx.translate(x, y);
    if (diving) { cx.rotate(Math.atan2(b.ty - p.y, b.tx - p.x)); cx.scale(1.55, 0.7); }
    if (p.down) cx.globalAlpha = 0.6;
    if (p.stun > 0) cx.globalAlpha = 0.55;
    cx.fillStyle = eu ? '#121314' : '#f1efe9';
    cx.beginPath(); cx.arc(0, 0, R, 0, Math.PI * 2); cx.fill();
    cx.lineWidth = carrier ? Math.max(3, R * 0.28) : Math.max(1.5, R * 0.14);
    cx.strokeStyle = carrier ? '#f2a531' : eu ? '#6b6e72' : '#4f78a3';
    cx.stroke();
    if (eu && b.state === 'air' && b.target === i && !diving) { cx.lineWidth = 2; cx.strokeStyle = 'rgba(242,165,49,.7)'; cx.beginPath(); cx.arc(0, 0, R + 4, 0, Math.PI * 2); cx.stroke(); }
    if (!diving) {
      cx.fillStyle = eu ? '#ffffff' : '#1b2a3a'; cx.font = '800 ' + Math.round(R * 0.95) + 'px Arial Narrow, Arial, sans-serif';
      cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillText(String(p.num), 0, R * 0.05);
    }
    cx.restore();
  }

  const perf = { n: 0, sum: 0, max: 0 };
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const t0 = performance.now(); update(dt); draw(); const t1 = performance.now();
    perf.n++; perf.sum += t1 - t0; perf.max = Math.max(perf.max, t1 - t0);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame((t) => { last = t; frame(t); });

  // ---------- test hooks (checks only) ----------
  window.__eu = {
    get g() { return G; }, S, cam, start, fire: (evs) => onEvents(evs),
    perf() { const r = { avg: perf.sum / Math.max(1, perf.n), max: perf.max }; perf.n = 0; perf.sum = 0; perf.max = 0; return r; },
    toScreen: (x, y) => ({ x: sx(x), y: sy(y) }),
    // the pull (px) that throws to receiver i where he will be when the ball arrives
    aimPx(i) {
      const q = G.off[0]; let tf = 0.8, pr = null;
      for (let k = 0; k < 4; k++) { pr = S.project(G, i, tf); tf = S.flightTime(Math.hypot(pr.x - q.x, pr.y - q.y)); }
      const dx = pr.x - q.x, dy = pr.y - q.y, d = Math.hypot(dx, dy), L = Math.min(1, d / S.MAX_THROW) * Lmax();
      return { dx: -dx / d * L, dy: -dy / d * L, land: pr };
    }
  };
})();
