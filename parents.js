/* Ends United 7v7 parent page (Damora, 2026-12-15, step 3). TEST mode: the form validates, shows a thank-you and
   logs the payload to the console. Nothing is sent until the club signs and its own back end is set up. */

const TEST_MODE = true;

function fire(name, extra) {
  try { window.dispatchEvent(new CustomEvent('eu:event', { detail: { name, ...extra } })); } catch (e) {}
}

const params = new URLSearchParams(location.search);
const rawS = params.get('s');
const score = rawS != null && /^\d{1,3}$/.test(rawS) ? Number(rawS) : null;

// hero line: plain text only, never HTML. NO NAMES (Nishan 2026-12-15): any n= in the URL is ignored.
const hero = document.getElementById('hero-line');
if (score != null) {
  hero.textContent = 'Your player scored ' + score + ' on the Ends United 7v7 game and wants to know about playing for real.';
  document.getElementById('hero-sub').textContent = 'Here\'s the real team behind the game.';
}

const utm = {};
for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content']) {
  const v = params.get(k); if (v) utm[k] = v.slice(0, 60).replace(/[^\w.-]/g, '');
}
fire('parent_page_view', { has_score: score != null });

const form = document.getElementById('parent-form');
const thanks = document.getElementById('thanks');
const errFor = (key) => form.querySelector('.err[data-for="' + key + '"]');

function setErr(key, on, el) {
  const e = errFor(key); if (e) e.classList.toggle('show', on);
  if (el) { el.setAttribute('aria-invalid', on ? 'true' : 'false'); if (e) { e.id = e.id || 'err-' + key; el.setAttribute('aria-describedby', e.id); } }
  return !on;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function validate() {
  const name = form.parent_name.value.trim();
  const email = form.email.value.trim();
  const phone = form.phone.value.trim();
  const digits = phone.replace(/\D/g, '');
  const age = form.querySelector('input[name="age_group"]:checked');
  const ints = [...form.querySelectorAll('input[name="interests"]:checked')];
  const consent = form.consent_contact.checked;
  const checks = [
    setErr('f-name', name.length < 2, form.parent_name),
    setErr('f-email', !EMAIL.test(email), form.email),
    setErr('f-phone', phone !== '' && (digits.length < 10 || digits.length > 11), form.phone),
    setErr('age_group', !age),
    setErr('interests', ints.length === 0),
    setErr('f-consent', !consent, form.consent_contact),
  ];
  return checks.every(Boolean);
}

form.addEventListener('input', (e) => { if (form.dataset.tried) validate(); });
form.addEventListener('change', () => { if (form.dataset.tried) validate(); });

form.addEventListener('submit', (e) => {
  e.preventDefault();
  form.dataset.tried = '1';
  if (!validate()) {
    const first = form.querySelector('.err.show');
    const target = first && first.closest('.field, .consent');
    if (target) target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const inp = target && target.querySelector('input');
    if (inp) inp.focus({ preventScroll: true });
    return;
  }
  const payload = {
    form: 'eu7v7-parent-interest',
    parent_name: form.parent_name.value.trim(),
    email: form.email.value.trim().toLowerCase(),
    phone: form.phone.value.trim(),
    age_group: form.querySelector('input[name="age_group"]:checked').value,
    interests: [...form.querySelectorAll('input[name="interests"]:checked')].map((i) => i.value),
    consent_contact: form.consent_contact.checked,
    consent_news: form.consent_news.checked,
    consent_text: 'Ends United 7v7 can email or text me about the programs I picked.' + (form.consent_news.checked ? ' | Also send me team news, schedules and fundraisers.' : ''),
    game_score: score,
    ...utm,
    submitted_at: new Date().toISOString(),
    test: TEST_MODE,
  };
  if (TEST_MODE) console.log('[eu7v7] TEST parent form, nothing sent:', payload);
  fire('parent_form_submit', { test: TEST_MODE, age_group: payload.age_group, interests: payload.interests.join(',') });
  form.hidden = true;
  thanks.hidden = false;
  thanks.focus();
});
