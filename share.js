/* Ends United 7v7: sharing (Damora, 2026-12-15, step 3). Learned from the Commons Shootout share; ours.
   The kid never types anyone's email. Two shares, both from the kid's own phone:
     NO NAMES (Nishan 2026-12-15): no kid's name anywhere, ever. Any nickname passed in is ignored; no n= in any URL.
     shareToParent({ score, won })            -> 'shared' | 'copied' | 'cancelled' | 'failed'
       The share sheet (Messages, WhatsApp...) with a short message in the kid's voice (no name) and a link to the
       parent page carrying only the score. Nothing is stored or sent by us.
     shareChallenge({ score, mode, result? }) -> 'card' | 'shared' | 'copied' | 'downloaded' | 'cancelled' | 'failed'
       (round 4, full game: result = { res: 'won'|'lost'|'tied', eu, riv } -> "I beat the Rivals 21-14 on Ends United 7v7. Your turn.")
       A 1080x1920 JPEG score card made on this device (IG story size) plus a challenge link ?beat=N.
     makeChallengeCard({ score, mode, sponsor }) -> Promise<Blob>   (mode '2min' | '1min'; sponsor = optional
       { name, tagline, logoUrl, logoHeight } override for pitch mock-ups only, the game never passes it)
     readChallenge()                          -> number | null  (the ?beat=N a friend sent; display only, not verified)
   Events: window 'eu:event' with detail { name: 'share_parent' | 'share_friend', method } after a share. */

import { loadSponsor } from './sponsor.js';

const PUBLIC_HOST = 'eu7v7.damora.ca';
const IG = '@ends.united';

const cleanScore = (v) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n >= 0 && n <= 999 ? n : 0;
};

function fire(name, extra) {
  try { window.dispatchEvent(new CustomEvent('eu:event', { detail: { name, ...extra } })); } catch (e) {}
}

function utm(u, content) {
  u.searchParams.set('utm_source', 'share');
  u.searchParams.set('utm_medium', 'social');
  u.searchParams.set('utm_campaign', 'eu7v7');
  u.searchParams.set('utm_content', content);
  return u;
}

/* Links point at the page the game is served from (so the local preview stays local). */
function parentURL(score) {
  const u = new URL('parents.html', document.baseURI);
  u.searchParams.set('s', String(score));
  return utm(u, 'parent').href;
}

function challengeURL(score) {
  const u = new URL('./', document.baseURI);
  u.searchParams.set('beat', String(score));
  return utm(u, 'challenge').href;
}

/* The short link printed on the card: the real host when live, the public host in a local preview. */
function printedLink(score) {
  const h = location.hostname && !/^(localhost|127\.|192\.168\.|10\.)/.test(location.hostname) ? location.host : PUBLIC_HOST;
  return h + '/?beat=' + score;
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (e) {}
  try {
    const t = document.createElement('textarea'); t.value = text; t.setAttribute('readonly', '');
    t.style.position = 'fixed'; t.style.opacity = '0'; document.body.append(t); t.select();
    const ok = document.execCommand('copy'); t.remove(); return ok;
  } catch (e) { return false; }
}

/* FULL GAME (round 4): the result in words, no names. result = { res: 'won'|'lost'|'tied', eu, riv } */
function resultLine(r) {
  const a = cleanScore(r.eu), b = cleanScore(r.riv);
  return r.res === 'won' ? 'I beat the Rivals ' + a + '-' + b : r.res === 'tied' ? 'I tied the Rivals ' + a + '-' + b : 'I lost to the Rivals ' + a + '-' + b;
}

export async function shareToParent({ score = 0, won = false, result = null } = {}) {
  const s = cleanScore(score), url = parentURL(s);
  const text = (result ? resultLine(result) + ' on the Ends United 7v7 game' : 'I just scored ' + s + ' on the Ends United 7v7 game' + (won ? ' and beat the Rival' : '')) +
    '. They\'re a pro-coached 7v7 team in the GTA. Can I try out?';
  try {
    if (navigator.share) { await navigator.share({ text, url }); fire('share_parent', { method: 'sheet' }); return 'shared'; }
  } catch (e) {
    if (e && e.name === 'AbortError') return 'cancelled';
  }
  if (await copy(text + ' ' + url)) { fire('share_parent', { method: 'copy' }); return 'copied'; }
  return 'failed';
}

/* ---------- the challenge card ---------- */

const FONTS_CSS = 'https://fonts.googleapis.com/css2?family=Saira+Condensed:wght@700;800&family=Inter:wght@500;600&display=swap';

async function ensureFonts() {
  let l = document.querySelector('link[data-eu-fonts]');
  if (!l) {
    l = document.createElement('link'); l.rel = 'stylesheet'; l.href = FONTS_CSS; l.dataset.euFonts = '1';
    l.loadedP = new Promise((ok) => { l.onload = ok; l.onerror = ok; setTimeout(ok, 1500); });
    document.head.append(l);
  }
  if (l.loadedP) await l.loadedP;   // the @font-face rules must exist before fonts.load can fetch them
  const wait = Promise.all([
    document.fonts.load('800 120px "Saira Condensed"'),
    document.fonts.load('700 60px "Saira Condensed"'),
    document.fonts.load('600 40px Inter'),
  ]).catch(() => {});
  await Promise.race([wait, new Promise((ok) => setTimeout(ok, 1800))]);
}

const loadImg = (src) => new Promise((ok) => {
  if (!src) return ok(null);
  const i = new Image(); i.crossOrigin = 'anonymous'; i.decoding = 'async';
  i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src;
});

const COND = '"Saira Condensed", "Arial Narrow", Impact, sans-serif';
const SANS = 'Inter, system-ui, -apple-system, "Segoe UI", sans-serif';

function fitText(g, text, maxW, weight, size, family) {
  let s = size;
  g.font = weight + ' ' + s + 'px ' + family;
  while (g.measureText(text).width > maxW && s > 20) { s -= 4; g.font = weight + ' ' + s + 'px ' + family; }
  return s;
}

export async function makeChallengeCard({ score = 0, mode = '2min', sponsor: sponsorOverride = null, result = null } = {}) {
  const s = cleanScore(score);
  const modeLabel = result ? 'FULL GAME VS THE RIVALS' : (mode === '1min' || mode === 'one') ? '1-MINUTE DRILL' : '2-MINUTE DRILL';   // the game passes 'one' / 'two' (round 5 fix: 1 MIN said 2-MINUTE)
  const W = 1080, H = 1920;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const [, field, badge, sponsor] = await Promise.all([
    ensureFonts(),
    loadImg(new URL('field-24.webp', document.baseURI).href),
    loadImg(new URL('img/eu-globe-white-1280.png', document.baseURI).href),   // round 5: the real EU globe mark
    sponsorOverride ? Promise.resolve(sponsorOverride) : loadSponsor(),
  ]);
  const sLogo = await loadImg(sponsor.logoUrl);

  // the night field, turned upright, blurred and dark
  g.fillStyle = '#0b0c0e'; g.fillRect(0, 0, W, H);
  if (field) {
    g.save();
    g.translate(W / 2, H / 2); g.rotate(-Math.PI / 2);
    const r = Math.max(H / field.width, W / field.height) * 1.08;
    if ('filter' in g) g.filter = 'blur(14px) saturate(.8)';
    g.drawImage(field, -field.width * r / 2, -field.height * r / 2, field.width * r, field.height * r);
    g.restore(); if ('filter' in g) g.filter = 'none';
  }
  const sh = g.createLinearGradient(0, 0, 0, H);
  sh.addColorStop(0, 'rgba(8,9,11,.72)'); sh.addColorStop(0.45, 'rgba(8,9,11,.86)'); sh.addColorStop(1, 'rgba(8,9,11,.96)');
  g.fillStyle = sh; g.fillRect(0, 0, W, H);
  // a warm floodlight from the top
  const glow = g.createRadialGradient(W / 2, 0, 40, W / 2, 0, 900);
  glow.addColorStop(0, 'rgba(242,171,76,.22)'); glow.addColorStop(1, 'rgba(242,171,76,0)');
  g.fillStyle = glow; g.fillRect(0, 0, W, H);

  g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  if (badge) { const bw = 600, bh = bw * badge.height / badge.width; g.drawImage(badge, (W - bw) / 2, 300 - bh / 2, bw, bh); }

  g.fillStyle = '#ece8e1';
  fitText(g, 'ENDS UNITED 7V7', 960, 800, 96, COND);
  g.fillText('ENDS UNITED 7V7', W / 2, 580);
  g.fillStyle = '#f2ab4c'; g.font = '700 40px ' + COND;
  if ('letterSpacing' in g) g.letterSpacing = '6px';
  g.fillText(modeLabel, W / 2, 650);
  if ('letterSpacing' in g) g.letterSpacing = '0px';

  const big = result ? cleanScore(result.eu) + '\u2013' + cleanScore(result.riv) : String(s);
  g.fillStyle = '#c4c0b8'; g.font = '600 46px ' + SANS;
  g.fillText(result ? (result.res === 'won' ? 'I beat the Rivals' : result.res === 'tied' ? 'I tied the Rivals' : 'I played the Rivals') : 'I scored', W / 2, 820);

  g.fillStyle = '#ffffff'; g.shadowColor = 'rgba(242,171,76,.75)'; g.shadowBlur = 70;
  fitText(g, big, 900, 800, 460, COND);
  g.fillText(big, W / 2, 1230);
  g.shadowBlur = 0;
  g.fillStyle = '#8f9296'; g.font = '600 40px ' + SANS; g.fillText(result ? 'final' : 'points', W / 2, 1300);

  // amber rule
  g.fillStyle = '#f2ab4c'; g.fillRect(W / 2 - 60, 1370, 120, 6);

  g.fillStyle = '#ece8e1';
  const call = result ? 'YOUR TURN.' : 'CAN YOU BEAT ME?';
  fitText(g, call, 960, 800, 124, COND);
  g.fillText(call, W / 2, 1520);

  g.fillStyle = '#f2ab4c'; g.font = '600 46px ' + SANS;
  g.fillText(printedLink(s), W / 2, 1620);
  g.fillStyle = '#8f9296'; g.font = '500 36px ' + SANS;
  g.fillText(IG, W / 2, 1685);

  // sponsor line at the foot
  g.fillStyle = '#8f9296'; g.font = '500 28px ' + SANS;
  const tag = (sponsor.tagline || 'Presented by').toUpperCase();
  if ('letterSpacing' in g) g.letterSpacing = '4px';
  if (sLogo) {
    const lh = sponsor.logoHeight || 34, lw = Math.min(sponsor.logoHeight ? 520 : 260, lh * sLogo.width / sLogo.height);
    const tw = g.measureText(tag).width, gap = 22, total = tw + gap + lw, x0 = (W - total) / 2;
    g.textAlign = 'left'; g.fillText(tag, x0, 1820);
    g.globalAlpha = 0.9; g.drawImage(sLogo, x0 + tw + gap, 1820 - lh + 4, lw, lw * sLogo.height / sLogo.width); g.globalAlpha = 1;
    g.textAlign = 'center';
  } else {
    g.fillText(tag + '  ' + sponsor.name.toUpperCase(), W / 2, 1820);
  }
  if ('letterSpacing' in g) g.letterSpacing = '0px';

  return new Promise((ok) => c.toBlob((b) => ok(b), 'image/jpeg', 0.9));
}

export async function shareChallenge({ score = 0, mode = '2min', result = null } = {}) {
  const s = cleanScore(score), url = challengeURL(s);
  const text = result ? resultLine(result) + ' on Ends United 7v7. Your turn. ' + IG : 'I scored ' + s + ' on the Ends United 7v7 game. Can you beat me? ' + IG;
  let blob = null;
  try { blob = await makeChallengeCard({ score: s, mode, result }); } catch (e) {}
  const file = blob ? new File([blob], 'ends-united-7v7-' + s + '.jpg', { type: 'image/jpeg' }) : null;
  try {
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], text: text + ' ' + url });
      fire('share_friend', { method: 'card' }); return 'card';
    }
    if (navigator.share) { await navigator.share({ text, url }); fire('share_friend', { method: 'link' }); return 'shared'; }
  } catch (e) {
    if (e && e.name === 'AbortError') return 'cancelled';
  }
  // desktop: save the card and copy the challenge text
  const copied = await copy(text + ' ' + url);
  if (blob) {
    try {
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name;
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      fire('share_friend', { method: 'download' }); return 'downloaded';
    } catch (e) {}
  }
  if (copied) { fire('share_friend', { method: 'copy' }); return 'copied'; }
  return 'failed';
}

export function readChallenge() {
  try {
    const v = new URLSearchParams(location.search).get('beat');
    if (v == null || !/^\d{1,3}$/.test(v)) return null;
    return Number(v);
  } catch (e) { return null; }
}
