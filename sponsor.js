/* Ends United 7v7: the sponsor slot (Damora, 2026-12-15, step 3).
   One file decides who presents the game: sponsor.json next to index.html. Default DAMORA (true today: Damora gives
   the game). A new sponsor goes in only after they say yes through the club; then edit sponsor.json, nothing else.

   import { loadSponsor } from './sponsor.js';
   const s = await loadSponsor();   // { name, tagline, logoUrl, url }  never throws, always returns a usable sponsor */

const FALLBACK = Object.freeze({
  name: 'DAMORA',
  tagline: 'Presented by',
  logoUrl: new URL('img/damora-wordmark-white.png', document.baseURI).href,
  url: 'https://damora.ca',
});

let cached = null;

const clean = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max) : '');

function safeUrl(v, base) {
  try {
    const u = new URL(v, base);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : '';
  } catch (e) { return ''; }
}

export async function loadSponsor() {
  if (cached) return cached;
  const jsonUrl = new URL('sponsor.json', document.baseURI).href;
  try {
    const r = await fetch(jsonUrl, { cache: 'no-cache' });
    if (!r.ok) throw new Error('sponsor.json ' + r.status);
    const j = await r.json();
    const name = clean(j.name, 40);
    if (!name) throw new Error('sponsor.json has no name');
    cached = Object.freeze({
      name,
      tagline: clean(j.tagline, 30) || FALLBACK.tagline,
      logoUrl: j.logo ? safeUrl(j.logo, jsonUrl) : '',
      url: j.url ? safeUrl(j.url, jsonUrl) : '',
    });
  } catch (e) {
    cached = FALLBACK;
  }
  return cached;
}

/* A ready-made slot for screens: <a class="eu-sponsor"><span>Presented by</span><img alt="DAMORA"></a>.
   The game can use it or build its own from loadSponsor(). Text-only if the logo fails to load. */
export async function sponsorElement() {
  const s = await loadSponsor();
  const a = document.createElement(s.url ? 'a' : 'div');
  a.className = 'eu-sponsor';
  if (s.url) { a.href = s.url; a.target = '_blank'; a.rel = 'noopener'; }
  const t = document.createElement('span'); t.className = 'eu-sponsor-tag'; t.textContent = s.tagline; a.append(t);
  if (s.logoUrl) {
    const img = document.createElement('img'); img.className = 'eu-sponsor-logo'; img.alt = s.name; img.src = s.logoUrl;
    img.decoding = 'async';
    img.onerror = () => { const n = document.createElement('b'); n.className = 'eu-sponsor-name'; n.textContent = s.name; img.replaceWith(n); };
    a.append(img);
  } else {
    const n = document.createElement('b'); n.className = 'eu-sponsor-name'; n.textContent = s.name; a.append(n);
  }
  return a;
}
