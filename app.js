// Lasai – patient web app
// Records medication times, meals (protein level) and how the person feels.
// It never decides doses: it only reminds people of the plan their care team set.
import { configured, auth, db, fb } from './firebase.js';
import { computeInsights } from './insights.js';
import { RECIPES, TRUSTED_LINKS, DIETS } from './recipes.js';
import { parseCommand } from './voice.js';

const $ = (id) => document.getElementById(id);
const pad = (n) => String(n).padStart(2, '0');
const hm = (d) => pad(d.getHours()) + ':' + pad(d.getMinutes());
const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const fromMin = (m) => pad(Math.floor(((m % 1440) + 1440) % 1440 / 60)) + ':' + pad(((m % 60) + 60) % 60);
const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };

// Build DOM safely (no innerHTML with user text)
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'style') el.style.cssText = v;
    else if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid != null) el.append(kid instanceof Node ? kid : String(kid));
  return el;
}

function toast(msg) {
  const t = $('toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, 3500);
}
function showError(id, msg) { const e = $(id); e.textContent = msg; e.hidden = !msg; }

// ---------- State ----------
let user = null;
let profile = null;     // { name, med, doses: ["08:00"], before, after }
let todayEvents = [];   // events since midnight

const VIEWS = ['loading', 'noconfig', 'auth', 'setup', 'today', 'meal', 'exercise', 'checkin', 'history', 'recipes', 'report'];
function show(view) {
  VIEWS.forEach((v) => { $('view-' + v).hidden = v !== view; });
  const inApp = ['today', 'meal', 'exercise', 'checkin', 'history', 'setup', 'recipes', 'report'].includes(view);
  $('nav').hidden = !inApp || !hasPlan();
  document.querySelectorAll('#nav a').forEach((a) => {
    const on = a.dataset.route === view;
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  window.scrollTo(0, 0);
}
const hasPlan = () => !!(profile && Array.isArray(profile.doses) && profile.doses.length && profile.med);

// ---------- Data ----------
const userRef = () => fb.doc(db, 'users', user.uid);
const eventsRef = () => fb.collection(db, 'users', user.uid, 'events');

async function loadProfile() {
  const snap = await fb.getDoc(userRef());
  profile = snap.exists() ? snap.data() : null;
}
async function loadEvents(since) {
  const q = fb.query(eventsRef(), fb.where('at', '>=', fb.Timestamp.fromDate(since)), fb.orderBy('at', 'asc'));
  const snap = await fb.getDocs(q);
  return snap.docs.map((d) => { const x = d.data(); return Object.assign({ id: d.id }, x, { at: x.at.toDate() }); });
}
async function addEvent(data, when) {
  const at = when instanceof Date && when <= new Date() ? when : new Date();
  await fb.addDoc(eventsRef(), Object.assign({}, data, { at: fb.Timestamp.fromDate(at) }));
}

// ---------- Dose logic ----------
function doseStatus() {
  const doses = (profile.doses || []).slice().sort();
  const taken = new Set(todayEvents.filter((e) => e.type === 'dose').map((e) => e.doseTime));
  const next = doses.find((t) => !taken.has(t));
  return { doses, taken, next };
}
function windowFor(t) {
  const before = Number(profile.before) || 0, after = Number(profile.after) || 0;
  if (!before && !after) return null;
  return { start: toMin(t) - before, end: toMin(t) + after };
}
function activeWindowDose() {
  const now = nowMin();
  return (profile.doses || []).find((t) => { const w = windowFor(t); return w && now >= w.start && now <= w.end; });
}

// ---------- Views ----------
function renderToday() {
  const now = new Date();
  $('greeting').textContent = (now.getHours() < 12 ? 'Good morning' : now.getHours() < 18 ? 'Good afternoon' : 'Good evening') + (profile.name ? ', ' + profile.name : '');
  $('todayDate').textContent = now.toLocaleDateString('en-IE', { weekday: 'long', day: 'numeric', month: 'long' });

  const { next } = doseStatus();
  const btn = $('takenBtn');
  if (!next) {
    $('nextLabel').textContent = 'All done';
    $('nextName').textContent = 'All doses taken today';
    $('windowBox').hidden = true;
    btn.hidden = true;
  } else {
    const diff = toMin(next) - nowMin();
    let when = diff > 0 ? 'in ' + (diff >= 60 ? Math.floor(diff / 60) + ' h ' : '') + (diff % 60) + ' min' : diff === 0 ? 'due now' : 'was due at ' + next;
    $('nextLabel').textContent = 'Next dose · ' + when;
    $('nextName').textContent = profile.med + ' · ' + next;
    const w = windowFor(next);
    $('windowBox').hidden = !w;
    if (w) {
      const inside = nowMin() >= w.start && nowMin() <= w.end;
      $('windowText').textContent = (inside ? 'You are in the protein window now (' : 'Protein window ') + fromMin(w.start) + '–' + fromMin(w.end) + (inside ? ').' : '.') + ' From your plan: keep protein-rich food away from this dose.';
    }
    btn.hidden = false;
    btn.textContent = 'Mark ' + next + ' dose as taken';
    btn.onclick = async () => {
      btn.disabled = true;
      try { await addEvent({ type: 'dose', doseTime: next, med: profile.med }); toast('Dose saved at ' + hm(new Date())); await refreshToday(); }
      catch (e) { toast('Could not save. Check your connection.'); }
      btn.disabled = false;
    };
  }

  // Protein goal (set by care team, tracked only)
  const goal = Number(profile.proteinGoal) || 0;
  $('proteinBox').hidden = !goal;
  if (goal) {
    const got = todayEvents.filter((e) => e.type === 'meal').reduce((a, e) => a + (Number(e.protein) || 0), 0);
    $('proteinText').textContent = got + ' of ' + goal + ' g';
    $('proteinFill').style.width = Math.min(100, Math.round(got / goal * 100)) + '%';
    $('proteinBar').setAttribute('aria-valuemax', String(goal));
    $('proteinBar').setAttribute('aria-valuenow', String(got));
  }
  const exMin = todayEvents.filter((e) => e.type === 'exercise').reduce((a, e) => a + (Number(e.minutes) || 0), 0);
  $('exerciseToday').textContent = exMin ? 'so far today' : 'Walk, physio, yoga…';
  $('exerciseBig').replaceChildren(String(exMin), h('small', {}, ' min'));

  // Bento tiles
  const meals = todayEvents.filter((e) => e.type === 'meal');
  $('mealsToday').textContent = String(meals.length);
  $('mealsSub').textContent = meals.length ? 'today · last at ' + hm(meals[meals.length - 1].at) : 'today · tap to add one';
  const feels = todayEvents.filter((e) => e.type === 'feel');
  const lastFeel = feels[feels.length - 1];
  $('feelToday').textContent = lastFeel ? lastFeel.feel : 'Check in';
  $('feelSub').textContent = lastFeel ? 'at ' + hm(lastFeel.at) + ' · tap to update' : 'One tap is enough';

  // Day on track: each planned dose, one meal, one check-in, some movement
  const ds = doseStatus();
  const steps = [
    { label: 'Doses ' + ds.taken.size + ' of ' + ds.doses.length, done: ds.doses.length > 0 && ds.taken.size >= ds.doses.length, n: Math.min(ds.taken.size, ds.doses.length) },
    { label: 'A meal logged', done: meals.length > 0, n: meals.length > 0 ? 1 : 0 },
    { label: 'A check-in', done: feels.length > 0, n: feels.length > 0 ? 1 : 0 },
    { label: 'Some movement', done: exMin > 0, n: exMin > 0 ? 1 : 0 }];
  const total = ds.doses.length + 3;
  const doneN = steps.reduce((a, x) => a + x.n, 0);
  const pct = total ? Math.round(doneN / total * 100) : 0;
  $('ringNum').textContent = String(doneN);
  $('ringOf').textContent = 'of ' + total;
  $('ringFg').style.strokeDasharray = pct + ' 100';
  $('ringMsg').textContent = pct === 100 ? 'Everything done. Well done!' : pct >= 60 ? 'Nearly there.' : doneN ? 'Good start. Keep going.' : 'Let’s start the day.';
  $('ringList').replaceChildren(...steps.map((x) => h('li', { class: x.done ? 'done' : '' },
    h('span', { class: 'tick', 'aria-hidden': 'true' }, x.done ? '✓' : ''), h('span', {}, x.label + (x.done ? '' : '')))));
  document.querySelector('.tile-ring').setAttribute('aria-label', 'Day on track: ' + doneN + ' of ' + total + ' steps done');

  const list = $('todayList');
  list.replaceChildren();
  if (!todayEvents.length) list.append(h('p', { class: 'empty' }, 'Nothing logged yet today.'));
  todayEvents.slice().reverse().forEach((e) => list.append(eventRow(e)));
}

function eventRow(e) {
  let dot = '#1D3557', label = '', note = '';
  if (e.type === 'dose') { label = (e.med || 'Dose') + ' (' + e.doseTime + ')'; note = 'Taken'; }
  if (e.type === 'meal') { dot = e.level === 'High' ? '#D9822B' : '#7BA88F'; label = e.name || 'Meal'; note = e.level + ' protein'; }
  if (e.type === 'exercise') { dot = '#E76F51'; label = e.kind + ' · ' + e.minutes + ' min'; note = e.felt || ''; }
  if (e.type === 'meal' && e.protein) { note = e.protein + ' g protein'; }
  if (e.type === 'feel') { dot = e.feel === 'ON' ? '#3D7BBF' : '#C0463E'; label = 'Feeling ' + e.feel; note = e.note ? 'Note' : ''; }
  return h('div', { class: 'row ev-' + e.type },
    h('span', { class: 'time' }, hm(e.at)),
    h('span', { class: 'dot', style: 'background:' + dot }),
    h('span', { style: 'flex-grow:1;font-size:17px' }, label),
    h('span', { class: 'muted', style: 'font-size:15px' }, note));
}

async function refreshToday() {
  todayEvents = await loadEvents(startOfDay(new Date()));
  renderToday();
  $('ideasHint').textContent = recipeContext().short;
  try {
    const since = startOfDay(new Date()); since.setDate(since.getDate() - 27);
    const recent = await loadEvents(since);
    // Movement bars, last 7 days
    const bars = $('exBars'); bars.replaceChildren();
    const mins = [];
    for (let i = 6; i >= 0; i--) {
      const d0 = startOfDay(new Date()); d0.setDate(d0.getDate() - i);
      const d1 = new Date(d0); d1.setDate(d1.getDate() + 1);
      mins.push({ d: d0, m: recent.filter((e) => e.type === 'exercise' && e.at >= d0 && e.at < d1).reduce((a, e) => a + (Number(e.minutes) || 0), 0) });
    }
    const max = Math.max(30, ...mins.map((x) => x.m));
    mins.forEach((x, i) => bars.append(h('span', { class: i === 6 ? 'today' : '', style: 'height:' + Math.max(8, Math.round(x.m / max * 100)) + '%', title: x.d.toLocaleDateString('en-IE', { weekday: 'short' }) + ': ' + x.m + ' min' })));
    const res = computeInsights(recent, profile);
    const card = $('todayInsight');
    card.replaceChildren(h('span', { class: 'tile-label' }, '✦ Your pattern'));
    if (res.ready && res.insights.length) {
      card.append(h('strong', { class: 'tile-mid' }, res.insights[0].title), h('span', { class: 'tile-sub' }, res.insights[0].text));
    } else {
      card.append(h('strong', { class: 'tile-mid' }, res.ready ? 'No clear pattern yet' : 'Patterns are on their way'), h('span', { class: 'tile-sub' }, res.ready ? 'Keep logging and Lasai will show what it notices.' : res.message));
    }
    card.hidden = false;
  } catch (e) { /* insights are optional */ }
}

// ---------- Recipes ----------
let recipeMode = 'now';
let recipeDiet = null;
function recipeContext() {
  const now = nowMin();
  const upcoming = (profile.doses || []).slice().sort().filter((t) => toMin(t) >= now);
  const next = upcoming[0];
  if (next && toMin(next) - now <= 180) return { kind: 'lighter', short: 'Lighter ideas before your ' + next + ' dose', reason: 'Your next dose is at ' + next + '. These lighter ideas keep protein lower before it.' };
  if (now < 17 * 60) return { kind: 'lighter', short: 'Lighter ideas for daytime', reason: 'Lighter ideas for daytime, between your doses.' };
  return { kind: 'evening', short: 'Evening ideas with more protein', reason: (next ? 'Your next dose is at ' + next + ', more than 3 hours away. ' : 'No more doses today. ') + 'A good time for a meal with more protein, if that fits your care team’s advice.' };
}
function renderRecipes() {
  if (recipeDiet === null) recipeDiet = new Set(profile.diet || []);
  const ctx = recipeContext();
  const kind = recipeMode === 'now' ? ctx.kind : recipeMode;
  $('recipeReason').textContent = recipeMode === 'now' ? ctx.reason : (kind === 'lighter' ? 'Lighter in protein: good for daytime and near doses.' : 'Richer in protein: good for later in the day.');
  document.querySelectorAll('#recipeMode button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === recipeMode)));
  const chips = $('recipeDiet'); chips.replaceChildren();
  DIETS.forEach((d) => chips.append(h('button', { type: 'button', class: 'chip-btn', 'aria-pressed': String(recipeDiet.has(d.key)), onclick: () => { recipeDiet.has(d.key) ? recipeDiet.delete(d.key) : recipeDiet.add(d.key); renderRecipes(); } }, d.label)));
  const list = $('recipeList'); list.replaceChildren();
  const items = RECIPES.filter((r) => r.kind === kind && [...recipeDiet].every((t) => r.tags.includes(t)));
  if (!items.length) list.append(h('p', { class: 'empty' }, 'No starter recipes match all these filters yet. Try removing one, or see the trusted sources below.'));
  items.forEach((r) => {
    list.append(h('article', { class: 'card recipe' },
      h('h3', {}, r.name),
      h('div', { class: 'meta' },
        h('span', { class: 'badge-s ' + r.kind }, r.kind === 'lighter' ? 'Lighter protein' : 'More protein'),
        h('span', { class: 'badge-s' }, r.minutes + ' min'),
        r.tags.map((t) => h('span', { class: 'badge-s' }, (DIETS.find((d) => d.key === t) || { label: t }).label))),
      h('details', {},
        h('summary', {}, 'Ingredients and steps'),
        h('ul', {}, r.ingredients.map((i) => h('li', {}, i))),
        h('ol', {}, r.steps.map((st) => h('li', {}, st)))),
      h('button', { type: 'button', class: 'btn btn-outline', onclick: async (ev) => {
        ev.target.disabled = true;
        try { await addEvent({ type: 'meal', level: r.kind === 'lighter' ? 'Low' : 'High', name: r.name }); toast(r.name + ' logged as a meal'); }
        catch (e) { toast('Could not save. Check your connection.'); }
        ev.target.disabled = false;
      } }, 'I ate this – log it')));
  });
  const tl = $('trustedLinks'); tl.replaceChildren();
  TRUSTED_LINKS.forEach((l) => tl.append(h('a', { href: l.url, target: '_blank', rel: 'noopener', style: 'font-weight:700' }, l.name + ' ↗')));
}
document.querySelectorAll('#recipeMode button').forEach((b) => b.addEventListener('click', () => { recipeMode = b.dataset.mode; renderRecipes(); }));

// ---------- Voice / typed logging ----------
let pending = null;
function confirmCommand(text) {
  const res = parseCommand(text);
  const box = $('voiceConfirm');
  box.replaceChildren(); box.hidden = false;
  if (!res || !res.items.length) {
    box.className = 'warn';
    box.append(h('p', {}, (res && res.notes.length ? res.notes[0] + ' ' : 'Sorry, I didn’t catch that. ') + 'You can say things like “I ran for 5 minutes”, “I took my pill at 8”, “I had eggs for breakfast” or “I feel stiff”.'));
    return;
  }
  const items = res.items.map((x) => Object.assign({}, x));
  box.className = 'ok voice-confirm';
  const icon = { dose: '💊', meal: '🍽️', exercise: '🚶', feel: '💬' };
  const list = h('div', { class: 'vc-list' });
  const when = (it) => it.at ? ' · at ' + hm(it.at) : '';
  function render() {
    list.replaceChildren();
    items.forEach((it, i) => {
      const row = h('div', { class: 'vc-item' });
      const head = h('div', { class: 'vc-head' }, h('span', { class: 'vc-ic', 'aria-hidden': 'true' }, icon[it.type]));
      let title = '';
      if (it.type === 'dose') { const nd = doseStatus().next; title = (profile.med || 'Dose') + (it.at ? ' taken at ' + hm(it.at) : (nd ? ' · ' + nd + ' dose taken' : ' taken')); }
      if (it.type === 'feel') title = 'Feeling ' + it.feel + when(it);
      if (it.type === 'exercise') title = it.kind + (it.minutes ? ' · ' + it.minutes + ' min' : '') + when(it);
      if (it.type === 'meal') title = it.name + when(it);
      head.append(h('strong', {}, title), h('button', { type: 'button', class: 'vc-x', 'aria-label': 'Remove ' + title, onclick: () => { items.splice(i, 1); if (!items.length) { box.hidden = true; return; } render(); } }, '×'));
      row.append(head);
      if (it.type === 'meal') {
        const seg = h('div', { class: 'vc-seg', role: 'group', 'aria-label': 'Protein level' });
        ['Low', 'Medium', 'High'].forEach((lv) => seg.append(h('button', { type: 'button', 'aria-pressed': String(it.level === lv), onclick: () => { it.level = lv; render(); } }, lv)));
        row.append(h('span', { class: 'vc-hint' }, 'Protein (my guess, tap to change):'), seg);
      }
      if (it.type === 'exercise' && !it.minutes) {
        const inp = h('input', { type: 'number', min: '1', max: '300', inputmode: 'numeric', placeholder: 'Minutes', class: 'vc-min', 'aria-label': 'How many minutes?' });
        inp.addEventListener('input', () => { it.minutes = Number(inp.value) || null; });
        row.append(h('span', { class: 'vc-hint' }, 'How many minutes?'), inp);
      }
      list.append(row);
    });
  }
  render();
  box.append(h('p', { class: 'vc-heard' }, 'I heard “' + text + '”'), list);
  res.notes.forEach((n) => box.append(h('p', { class: 'vc-hint' }, n)));
  const ok = h('button', { type: 'button', class: 'btn btn-primary', style: 'height:52px;flex:1' }, items.length > 1 ? 'Save all' : 'Save');
  const no = h('button', { type: 'button', class: 'btn btn-outline', style: 'height:52px;flex:1' }, 'Cancel');
  box.append(h('div', { style: 'display:flex;gap:8px' }, ok, no));
  no.onclick = () => { box.hidden = true; };
  ok.onclick = async () => {
    const missing = items.find((it) => it.type === 'exercise' && !it.minutes);
    if (missing) { toast('Add the minutes for ' + missing.kind.toLowerCase()); return; }
    ok.disabled = true;
    const saved = [];
    try {
      for (const it of items) {
        if (it.type === 'dose') {
          const ds = doseStatus();
          let doseTime = ds.next;
          if (it.at) { // match the planned dose closest to the time they said
            const said = it.at.getHours() * 60 + it.at.getMinutes();
            const cand = ds.doses.filter((t) => !ds.taken.has(t)).sort((a, b) => Math.abs(toMin(a) - said) - Math.abs(toMin(b) - said))[0];
            if (cand && Math.abs(toMin(cand) - said) <= 120) doseTime = cand;
          }
          if (!doseTime) { toast('All of today’s doses are already marked'); continue; }
          await addEvent({ type: 'dose', doseTime, med: profile.med }, it.at); todayEvents.push({ type: 'dose', doseTime, at: it.at || new Date() });
          saved.push(doseTime + ' dose');
        } else if (it.type === 'feel') {
          await addEvent({ type: 'feel', feel: it.feel, note: it.note }, it.at); saved.push(it.feel);
        } else if (it.type === 'exercise') {
          await addEvent({ type: 'exercise', kind: it.kind, minutes: Math.min(300, Math.round(it.minutes)) }, it.at); saved.push(it.kind.toLowerCase() + ' ' + it.minutes + ' min');
        } else if (it.type === 'meal') {
          await addEvent({ type: 'meal', name: it.name, level: it.level }, it.at); saved.push(it.name.toLowerCase());
        }
      }
      box.hidden = true; $('voiceText').value = '';
      if (saved.length) toast('Saved: ' + saved.join(', '));
      await refreshToday();
    } catch (e) { toast('Could not save everything. Check your connection.'); }
    ok.disabled = false;
  };
}
$('voiceForm').addEventListener('submit', (ev) => { ev.preventDefault(); const t = $('voiceText').value.trim(); if (t) confirmCommand(t); });
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
if (!SR) {
  $('micBtn').hidden = true;
  $('voiceTitle').textContent = 'Type it';
  $('voiceHint').textContent = 'Your browser doesn’t support speaking here. Type “I took my pill”, “I feel stiff” or “I walked 20 minutes”.';
} else {
  let rec = null;
  $('micBtn').addEventListener('click', () => {
    if (rec) { rec.stop(); return; }
    rec = new SR(); rec.lang = 'en-IE'; rec.interimResults = false; rec.maxAlternatives = 1;
    $('micBtn').classList.add('listening'); $('voiceHint').textContent = 'Listening…';
    rec.onresult = (e) => { const t = e.results[0][0].transcript; $('voiceText').value = t; confirmCommand(t); };
    rec.onerror = (e) => { toast(e.error === 'not-allowed' ? 'Microphone not allowed. You can type instead.' : 'I couldn’t hear that. Try again or type it.'); };
    rec.onend = () => { rec = null; $('micBtn').classList.remove('listening'); $('voiceHint').textContent = '“I took my pill” · “I feel stiff” · “I walked 20 minutes”'; };
    rec.start();
  });
}

// ---------- Clinician report ----------
let reportDays = 28;
document.querySelectorAll('#reportRange button').forEach((b) => b.addEventListener('click', () => { reportDays = Number(b.dataset.days); renderReport(); }));
$('reportPrint').addEventListener('click', () => { document.body.classList.add('printing-report'); window.print(); setTimeout(() => document.body.classList.remove('printing-report'), 500); });
async function renderReport() {
  document.querySelectorAll('#reportRange button').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.days) === reportDays)));
  const today = startOfDay(new Date());
  const since = new Date(today); since.setDate(since.getDate() - (reportDays - 1));
  const evs = await loadEvents(since);
  const fmt = (d) => d.toLocaleDateString('en-IE', { day: 'numeric', month: 'short', year: 'numeric' });
  const doses = evs.filter((e) => e.type === 'dose');
  const perDay = (profile.doses || []).length;
  const planned = perDay * (reportDays - 1) + (profile.doses || []).filter((t) => toMin(t) <= nowMin()).length;
  const diffs = doses.filter((d) => d.doseTime).map((d) => (d.at.getHours() * 60 + d.at.getMinutes()) - toMin(d.doseTime));
  const late = diffs.filter((x) => x > 30).length;
  const avgDiff = diffs.length ? Math.round(diffs.reduce((a, b) => a + Math.abs(b), 0) / diffs.length) : 0;
  const feels = evs.filter((e) => e.type === 'feel');
  const types = ['ON', 'OFF', 'Tremor', 'Freezing', 'Extra movements'];
  const tod = (e) => { const hh = e.at.getHours(); return hh >= 5 && hh < 12 ? 'Morning' : hh >= 12 && hh < 18 ? 'Afternoon' : hh >= 18 ? 'Evening' : 'Night'; };
  const meals = evs.filter((e) => e.type === 'meal');
  const highs = meals.filter((m) => m.level === 'High');
  const before = Number(profile.before) || 0, after = Number(profile.after) || 0;
  const inWin = highs.filter((m) => { const mm = m.at.getHours() * 60 + m.at.getMinutes(); return (before || after) && (profile.doses || []).some((t) => mm >= toMin(t) - before && mm <= toMin(t) + after); }).length;
  const ex = evs.filter((e) => e.type === 'exercise');
  const exMin = ex.reduce((a, e) => a + (Number(e.minutes) || 0), 0);
  const exDays = new Set(ex.map((e) => startOfDay(e.at).getTime())).size;
  const ins = computeInsights(evs, profile);
  const notes = feels.filter((e) => e.note).slice(-10).reverse();
  const row = (k, v) => h('tr', {}, h('th', { scope: 'row', style: 'width:52%' }, k), h('td', {}, v));
  const body = $('reportBody'); body.replaceChildren(
    h('header', {},
      h('h1', {}, 'Lasai · patient-reported summary'),
      h('p', { class: 'muted', style: 'font-size:15px' }, (profile.name || 'Patient') + ' · ' + fmt(since) + ' – ' + fmt(today) + ' (' + reportDays + ' days) · generated ' + fmt(new Date()))),
    h('section', {}, h('h2', {}, 'Medication plan'), h('table', {}, h('tbody', {},
      row('Medication', profile.med || '—'),
      row('Dose times', (profile.doses || []).join(', ') || '—'),
      row('Protein window', before || after ? before + ' min before, ' + after + ' min after each dose' : 'Not set'),
      profile.proteinGoal ? row('Daily protein goal (set by care team)', profile.proteinGoal + ' g') : null))),
    h('section', {}, h('h2', {}, 'Doses'), h('table', {}, h('tbody', {},
      row('Doses logged / planned', doses.length + ' / ' + planned + (planned ? ' (' + Math.round(doses.length / planned * 100) + '%)' : '')),
      row('Logged more than 30 min after planned time', String(late)),
      row('Average difference from planned time', avgDiff + ' min')))),
    h('section', {}, h('h2', {}, 'Symptom check-ins'), h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'State'), h('th', {}, 'Count'), h('th', {}, 'Most often'))),
      h('tbody', {}, types.map((t) => {
        const list = feels.filter((f) => f.feel === t);
        const counts = {}; list.forEach((f) => { counts[tod(f)] = (counts[tod(f)] || 0) + 1; });
        const most = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
        return h('tr', {}, h('td', {}, t), h('td', {}, String(list.length)), h('td', {}, most ? most[0] : '—'));
      })))),
    h('section', {}, h('h2', {}, 'Meals and exercise'), h('table', {}, h('tbody', {},
      row('Meals logged', String(meals.length)),
      row('High-protein meals', String(highs.length)),
      row('High-protein meals inside a protein window', String(inWin)),
      row('Exercise', exMin + ' min on ' + exDays + ' of ' + reportDays + ' days')))),
    h('section', {}, h('h2', {}, 'Patterns'),
      ins.ready && ins.insights.length ? h('ul', { style: 'margin:0;padding-left:20px' }, ins.insights.map((i) => h('li', {}, h('strong', {}, i.title + ': '), i.text))) : h('p', { class: 'muted' }, ins.ready ? 'No clear pattern in this period.' : 'Not enough check-ins in this period to show patterns.')),
    h('section', {}, h('h2', {}, 'Patient notes'),
      notes.length ? h('ul', { style: 'margin:0;padding-left:20px' }, notes.map((n) => h('li', {}, fmt(n.at) + ' ' + hm(n.at) + ' · ' + n.feel + ': ' + n.note))) : h('p', { class: 'muted' }, 'No notes.')),
    h('p', { class: 'muted', style: 'font-size:13px' }, 'All data is recorded by the patient (or their carer) in Lasai. Lasai is not a medical device; these figures are not validated measurements and are meant to support the conversation with the care team.'));
}

// ---------- QR plan sharing ----------
const loadScript = (src) => new Promise((res, rej) => { if (document.querySelector('script[src="' + src + '"]')) return res(); const sc = document.createElement('script'); sc.src = src; sc.onload = res; sc.onerror = rej; document.head.append(sc); });
const QR_GEN = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js';
const QR_READ = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js';
$('showQrBtn').addEventListener('click', async () => {
  showError('qrError', '');
  const doses = [...$('doseList').querySelectorAll('input')].map((i) => i.value).filter(Boolean);
  if (!$('setMed').value.trim() || !doses.length) return showError('qrError', 'Fill in the medication and dose times first.');
  try {
    await loadScript(QR_GEN);
    const data = 'LASAI1|' + new URLSearchParams({ med: $('setMed').value.trim().slice(0, 60), doses: doses.join(','), before: $('setBefore').value, after: $('setAfter').value }).toString();
    const qr = window.qrcode(0, 'M'); qr.addData(data); qr.make();
    const area = $('qrArea'); area.innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
    const svg = area.querySelector('svg'); if (svg) { svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'QR code of this medication plan'); svg.style.width = '220px'; svg.style.height = '220px'; }
    area.append(h('p', { class: 'muted', style: 'font-size:14px;text-align:center' }, 'Scan this with Lasai on the patient’s phone: Settings → Scan a plan QR.'));
    area.hidden = false;
  } catch (e) { showError('qrError', 'Could not make the QR code. Check your connection.'); }
});
let scanStream = null;
function stopScan() { if (scanStream) scanStream.getTracks().forEach((t) => t.stop()); scanStream = null; $('scanArea').hidden = true; }
$('stopScanBtn').addEventListener('click', stopScan);
function applyPlanQR(text) {
  if (!text || !text.startsWith('LASAI1|')) { showError('qrError', 'This QR code isn’t a Lasai plan.'); return false; }
  const p = new URLSearchParams(text.slice(7));
  $('setMed').value = (p.get('med') || '').slice(0, 60);
  const list = $('doseList'); list.replaceChildren();
  (p.get('doses') || '').split(',').filter((t) => /^\d{2}:\d{2}$/.test(t)).slice(0, 12).forEach((t) => list.append(doseRow(t)));
  if (p.get('before')) $('setBefore').value = p.get('before');
  if (p.get('after')) $('setAfter').value = p.get('after');
  toast('Plan copied. Check it, then press Save plan.');
  return true;
}
$('scanQrBtn').addEventListener('click', async () => {
  showError('qrError', '');
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return showError('qrError', 'This browser can’t use the camera.');
  try {
    scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    const video = $('scanVideo'); video.srcObject = scanStream; $('scanArea').hidden = false; await video.play();
    const detector = 'BarcodeDetector' in window ? new window.BarcodeDetector({ formats: ['qr_code'] }) : null;
    if (!detector) await loadScript(QR_READ);
    const canvas = document.createElement('canvas'); const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const tick = async () => {
      if (!scanStream) return;
      let text = null;
      try {
        if (detector) { const codes = await detector.detect(video); if (codes.length) text = codes[0].rawValue; }
        else if (video.videoWidth) {
          canvas.width = video.videoWidth; canvas.height = video.videoHeight; ctx.drawImage(video, 0, 0);
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height); const code = window.jsQR(img.data, img.width, img.height); if (code) text = code.data;
        }
      } catch (e) { /* keep trying */ }
      if (text) { stopScan(); applyPlanQR(text); return; }
      requestAnimationFrame(tick);
    };
    tick();
  } catch (e) { stopScan(); showError('qrError', 'Camera not available or not allowed.'); }
});

// Meal
let mealLevel = null;
function resetMeal() {
  mealLevel = null;
  $('mealName').value = '';
  $('photoInput').value = '';
  const img = $('photoPreview');
  if (img.src) URL.revokeObjectURL(img.src);
  img.removeAttribute('src'); img.hidden = true; $('photoNote').hidden = true; $('photoDrop').hidden = false;
  document.querySelectorAll('#levels button').forEach((b) => b.setAttribute('aria-pressed', 'false'));
  $('mealAdvice').hidden = true; showError('mealError', '');
  $('mealGrams').value = '';
  $('gramsField').hidden = !(profile && Number(profile.proteinGoal));
}
$('photoInput').addEventListener('change', (ev) => {
  const f = ev.target.files && ev.target.files[0];
  if (!f) return;
  const img = $('photoPreview');
  img.src = URL.createObjectURL(f); img.hidden = false; $('photoNote').hidden = false; $('photoDrop').hidden = true;
});
$('photoPreview').addEventListener('click', () => $('photoInput').click());
document.querySelectorAll('#levels button').forEach((b) => b.addEventListener('click', () => {
  mealLevel = b.dataset.level;
  document.querySelectorAll('#levels button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  const w = activeWindowDose();
  const adv = $('mealAdvice');
  if (w && mealLevel !== 'Low') {
    adv.textContent = 'Now is inside the protein window for your ' + w + ' dose. From your plan: keep protein-rich food away from this dose. This meal will be noted in your history.';
    adv.hidden = false;
  } else adv.hidden = true;
}));
$('saveMeal').addEventListener('click', async () => {
  if (!mealLevel) return showError('mealError', 'Choose Low, Medium or High protein.');
  showError('mealError', '');
  const btn = $('saveMeal'); btn.disabled = true;
  try {
    const g = Math.max(0, Math.min(200, Math.round(Number($('mealGrams').value) || 0)));
    const meal = { type: 'meal', level: mealLevel, name: $('mealName').value.trim().slice(0, 80) };
    if (g) meal.protein = g;
    await addEvent(meal);
    toast('Meal saved'); resetMeal(); location.hash = '#today';
  } catch (e) { showError('mealError', 'Could not save. Check your connection and try again.'); }
  btn.disabled = false;
});

// Exercise
let exKind = null, exMin = null, exFelt = null;
function pick(groupId, attr, onPick) {
  document.querySelectorAll('#' + groupId + ' button').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('#' + groupId + ' button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    onPick(b.dataset[attr]);
  }));
}
pick('exKinds', 'kind', (v) => { exKind = v; });
pick('exMins', 'min', (v) => { exMin = Number(v); $('exMinOther').value = ''; });
pick('exFelt', 'felt', (v) => { exFelt = v; });
$('exMinOther').addEventListener('input', () => {
  exMin = Number($('exMinOther').value) || null;
  document.querySelectorAll('#exMins button').forEach((x) => x.setAttribute('aria-pressed', 'false'));
});
function resetExercise() {
  exKind = exMin = exFelt = null; $('exMinOther').value = '';
  document.querySelectorAll('#view-exercise button.choice').forEach((x) => x.setAttribute('aria-pressed', 'false'));
  showError('exError', '');
}
$('saveEx').addEventListener('click', async () => {
  if (!exKind) return showError('exError', 'Choose what you did.');
  if (!exMin || exMin < 1 || exMin > 300) return showError('exError', 'Choose how many minutes (1–300).');
  showError('exError', '');
  const btn = $('saveEx'); btn.disabled = true;
  try {
    const ev = { type: 'exercise', kind: exKind, minutes: Math.round(exMin) };
    if (exFelt) ev.felt = exFelt;
    await addEvent(ev);
    toast(exKind + ' · ' + Math.round(exMin) + ' min saved. Well done!');
    resetExercise(); location.hash = '#today';
  } catch (e) { showError('exError', 'Could not save. Check your connection and try again.'); }
  btn.disabled = false;
});

// Check-in
let feel = null;
document.querySelectorAll('#feels button').forEach((b) => b.addEventListener('click', () => {
  feel = b.dataset.feel;
  document.querySelectorAll('#feels button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
}));
$('saveFeel').addEventListener('click', async () => {
  if (!feel) return showError('feelError', 'Tap how you feel first.');
  showError('feelError', '');
  const btn = $('saveFeel'); btn.disabled = true;
  try {
    await addEvent({ type: 'feel', feel, note: $('feelNote').value.trim().slice(0, 500) });
    toast('“' + feel + '” saved at ' + hm(new Date()));
    feel = null; $('feelNote').value = '';
    document.querySelectorAll('#feels button').forEach((x) => x.setAttribute('aria-pressed', 'false'));
    location.hash = '#today';
  } catch (e) { showError('feelError', 'Could not save. Check your connection and try again.'); }
  btn.disabled = false;
});

// History
async function renderHistory() {
  const today = startOfDay(new Date());
  const since = new Date(today); since.setDate(since.getDate() - 6);
  $('histRange').textContent = since.toLocaleDateString('en-IE', { day: 'numeric', month: 'short' }) + ' – ' + today.toLocaleDateString('en-IE', { day: 'numeric', month: 'short' });
  const evs = await loadEvents(since);

  const doses = evs.filter((e) => e.type === 'dose');
  const meals = evs.filter((e) => e.type === 'meal');
  const highs = meals.filter((e) => e.level === 'High');
  const feels = evs.filter((e) => e.type === 'feel');
  const symptoms = feels.filter((e) => e.feel !== 'ON');
  const exMinutes = evs.filter((e) => e.type === 'exercise').reduce((a, e) => a + (Number(e.minutes) || 0), 0);
  const exDays = new Set(evs.filter((e) => e.type === 'exercise').map((e) => startOfDay(e.at).getTime())).size;
  const perDay = (profile.doses || []).length;
  const scheduled = perDay * 6 + (profile.doses || []).filter((t) => toMin(t) <= nowMin()).length;

  const stat = (label, value, note) => h('div', { class: 'stat' }, h('span', {}, label), h('strong', {}, value), h('span', {}, note));
  $('histStats').replaceChildren(
    stat('Doses logged', String(doses.length), 'of ' + scheduled + ' planned'),
    stat('OFF / symptoms', String(symptoms.length), feels.length + (feels.length === 1 ? ' check-in' : ' check-ins')),
    stat('Meals logged', String(meals.length), highs.length + ' high protein'),
    stat('Days with entries', String(new Set(evs.map((e) => startOfDay(e.at).getTime())).size) + ' / 7', 'last 7 days'),
    stat('Exercise', exMinutes + ' min', 'on ' + exDays + (exDays === 1 ? ' day' : ' days')));

  // Chart 06:00–24:00
  const S = 6, L = 18;
  const pos = (d) => Math.max(0, Math.min(100, ((d.getHours() + d.getMinutes() / 60 - S) / L * 100))).toFixed(2) + '%';
  const chart = $('histChart'); chart.replaceChildren();
  const axis = h('div', { class: 'axis' });
  for (let t = 6; t <= 24; t += 3) axis.append(h('span', { style: 'left:' + ((t - S) / L * 100) + '%' }, pad(t % 24) + ':00'));
  chart.append(axis);
  for (let i = 0; i < 7; i++) {
    const day = new Date(since); day.setDate(day.getDate() + i);
    const next = new Date(day); next.setDate(next.getDate() + 1);
    const de = evs.filter((e) => e.at >= day && e.at < next);
    const track = h('div', { class: 'track' });
    de.forEach((e) => {
      if (e.type === 'exercise') { const w = Math.max(0.6, (Number(e.minutes) || 0) / 60 / L * 100); track.append(h('span', { class: 'ex', style: 'left:' + pos(e.at) + ';width:' + w.toFixed(2) + '%', title: e.kind + ' ' + e.minutes + ' min' })); }
      if (e.type === 'dose') track.append(h('span', { class: 'dose-mark', style: 'left:' + pos(e.at), title: 'Dose ' + hm(e.at) }));
      if (e.type === 'meal') { const c = e.level === 'High' ? '#D9822B' : '#7BA88F'; track.append(h('span', { class: 'meal', style: 'left:' + pos(e.at) + ';border-color:' + c + ';background:' + (e.level === 'High' ? c : '#FFFFFF'), title: e.level + ' protein ' + hm(e.at) })); }
      if (e.type === 'feel' && e.feel !== 'ON') track.append(h('span', { style: 'position:absolute;top:17px;left:' + pos(e.at) + ';width:12px;height:12px;border-radius:3px;background:#C0463E;transform:translateX(-50%)', title: e.feel + ' ' + hm(e.at) }));
    });
    chart.append(h('div', { class: 'day' }, h('span', { class: 'dlabel' }, day.toLocaleDateString('en-IE', { weekday: 'short', day: 'numeric' })), track));
  }

  // Pattern: symptoms within 3 h after a high-protein meal
  const after = symptoms.filter((s) => highs.some((m) => s.at > m.at && s.at - m.at <= 3 * 3600 * 1000)).length;
  const since28 = new Date(today); since28.setDate(since28.getDate() - 27);
  const ins = computeInsights(await loadEvents(since28), profile);
  const ib = $('histInsights'); ib.replaceChildren();
  if (!ins.ready) ib.append(h('p', { class: 'empty' }, ins.message));
  else if (!ins.insights.length) ib.append(h('p', { class: 'empty' }, 'No clear pattern yet. Keep logging.'));
  else ins.insights.forEach((i) => ib.append(h('div', { class: 'insight' }, h('strong', {}, i.title), h('span', {}, i.text))));

  const notes = feels.filter((e) => e.note).reverse();
  const nb = $('histNotes'); nb.replaceChildren();
  if (!notes.length) nb.append(h('p', { class: 'empty' }, 'No notes yet.'));
  notes.forEach((n) => nb.append(h('div', { class: 'note-row' },
    h('span', { class: 'muted' }, n.at.toLocaleDateString('en-IE', { day: 'numeric', month: 'short' }) + ' ' + hm(n.at)),
    h('span', {}, n.feel + ' — ' + n.note))));
}
$('printBtn').addEventListener('click', () => window.print());

// Setup / settings
function doseRow(value) {
  const row = h('div', { class: 'dose-item' },
    h('input', { type: 'time', value: value || '', 'aria-label': 'Dose time', required: '' }),
    h('button', { type: 'button', class: 'remove', 'aria-label': 'Remove this dose time', onclick: () => row.remove() }, '×'));
  return row;
}
function renderSetup() {
  const first = !hasPlan();
  $('setupTitle').textContent = first ? 'Set up your medication plan' : 'Your medication plan';
  $('setupBack').hidden = first;
  $('setName').value = (profile && profile.name) || $('authName').value.trim() || '';
  $('setMed').value = (profile && profile.med) || '';
  $('setBefore').value = profile && profile.before != null ? profile.before : 30;
  $('setAfter').value = profile && profile.after != null ? profile.after : 30;
  $('setProtein').value = profile && profile.proteinGoal ? profile.proteinGoal : '';
  $('setExercise').value = (profile && profile.exerciseTime) || '';
  const dietBox = $('dietBox'); dietBox.replaceChildren();
  DIETS.forEach((d) => dietBox.append(h('label', { class: 'check' }, (() => { const i = h('input', { type: 'checkbox', value: d.key }); i.checked = !!(profile && (profile.diet || []).includes(d.key)); return i; })(), h('span', {}, d.label))));
  $('qrArea').hidden = true; stopScan(); showError('qrError', '');
  const list = $('doseList'); list.replaceChildren();
  const doses = (profile && profile.doses && profile.doses.length) ? profile.doses : ['08:00'];
  doses.forEach((t) => list.append(doseRow(t)));
  showError('setupError', '');
  $('notifyBtn').hidden = !('Notification' in window) || Notification.permission === 'granted';
}
$('addDose').addEventListener('click', () => $('doseList').append(doseRow('')));
$('setupForm').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const doses = [...$('doseList').querySelectorAll('input')].map((i) => i.value).filter(Boolean);
  const uniq = [...new Set(doses)].sort();
  const name = $('setName').value.trim(), med = $('setMed').value.trim();
  if (!name || !med) return showError('setupError', 'Please fill in your name and medication.');
  if (!uniq.length) return showError('setupError', 'Add at least one dose time.');
  const before = Math.max(0, Math.min(180, Number($('setBefore').value) || 0));
  const after = Math.max(0, Math.min(180, Number($('setAfter').value) || 0));
  try {
    const proteinGoal = Math.max(0, Math.min(300, Math.round(Number($('setProtein').value) || 0)));
    const exerciseTime = /^\d{2}:\d{2}$/.test($('setExercise').value) ? $('setExercise').value : '';
    await fb.setDoc(userRef(), { name: name.slice(0, 40), med: med.slice(0, 60), doses: uniq.slice(0, 12), before, after, proteinGoal, exerciseTime, diet: [...$('dietBox').querySelectorAll('input:checked')].map((i) => i.value).filter((v) => DIETS.some((d) => d.key === v)), updatedAt: fb.serverTimestamp() }, { merge: true });
    await loadProfile(); recipeDiet = null;
    toast('Plan saved'); location.hash = '#today'; route();
  } catch (e) { showError('setupError', 'Could not save. Check your connection and try again.'); }
});

// Reminders while the app is open
const notifyBtn = h('button', { type: 'button', class: 'btn btn-outline', id: 'notifyBtn' }, 'Turn on dose reminders');
$('accountBox').insertBefore(notifyBtn, $('exportBtn'));
notifyBtn.addEventListener('click', async () => {
  const p = await Notification.requestPermission();
  toast(p === 'granted' ? 'Reminders on while Lasai is open' : 'Reminders not allowed');
  notifyBtn.hidden = p === 'granted';
});
let lastReminded = '';
setInterval(() => {
  if (!user || !hasPlan()) return;
  const now = hm(new Date());
  const { taken } = doseStatus();
  if ((profile.doses || []).includes(now) && !taken.has(now) && lastReminded !== now) {
    lastReminded = now;
    toast('Time for your ' + now + ' dose');
    if ('Notification' in window && Notification.permission === 'granted') new Notification('Lasai', { body: 'Time for your ' + now + ' dose of ' + profile.med });
    if (location.hash === '#today' || !location.hash) renderToday();
  }
  if (profile.exerciseTime === now && lastReminded !== 'ex' + now && !todayEvents.some((e) => e.type === 'exercise')) {
    lastReminded = 'ex' + now;
    toast('Time to move! Even a short walk counts.');
    if ('Notification' in window && Notification.permission === 'granted') new Notification('Lasai', { body: 'Time to move! Even a short walk counts.' });
  }
}, 20000);

// Account: export, sign out, delete
$('exportBtn').addEventListener('click', async () => {
  const snap = await fb.getDocs(eventsRef());
  const data = { profile, events: snap.docs.map((d) => { const x = d.data(); return Object.assign({}, x, { at: x.at.toDate().toISOString() }); }), exportedAt: new Date().toISOString() };
  const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })), download: 'lasai-my-data.json' });
  document.body.append(a); a.click(); a.remove();
});
$('signOutBtn').addEventListener('click', () => fb.signOut(auth));
$('deleteBtn').addEventListener('click', async () => {
  if (!confirm('Delete your Lasai account and all your data? This cannot be undone.')) return;
  try {
    const snap = await fb.getDocs(eventsRef());
    for (let i = 0; i < snap.docs.length; i += 400) {
      const batch = fb.writeBatch(db);
      snap.docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
    const b = fb.writeBatch(db); b.delete(userRef()); await b.commit();
    await fb.deleteUser(user);
    toast('Your account and data were deleted');
  } catch (e) {
    if (e && e.code === 'auth/requires-recent-login') toast('Your data was deleted. Sign out, sign in again and press Delete once more to remove the account.');
    else toast('Could not delete. Try again.');
  }
});

// Auth
let signUp = false;
function setAuthMode(up) {
  signUp = up;
  $('nameField').hidden = !up; $('consentField').hidden = !up;
  $('authSubmit').textContent = up ? 'Create account' : 'Sign in';
  $('authToggle').textContent = up ? 'Already have an account? Sign in' : 'New here? Create an account';
  $('authPassword').autocomplete = up ? 'new-password' : 'current-password';
  showError('authError', '');
}
$('authToggle').addEventListener('click', () => setAuthMode(!signUp));
const authMsg = (e) => {
  const code = (e && e.code) || 'unknown';
  const known = {
    'auth/invalid-credential': 'Email or password is not right.',
    'auth/wrong-password': 'Email or password is not right.',
    'auth/user-not-found': 'Email or password is not right.',
    'auth/email-already-in-use': 'There is already an account with this email. Sign in instead.',
    'auth/weak-password': 'Use a password with at least 6 characters.',
    'auth/invalid-email': 'That email address doesn’t look right.',
    'auth/too-many-requests': 'Too many tries. Wait a few minutes and try again.',
    'auth/operation-not-allowed': 'Email/Password sign-in is not turned on in Firebase (Authentication → Sign-in method).',
    'auth/configuration-not-found': 'Authentication is not set up in Firebase yet (Authentication → Get started).',
    'auth/unauthorized-domain': 'This website is not in Firebase’s Authorized domains list.',
    'auth/network-request-failed': 'No connection to Firebase. Check your internet and try again.',
    'permission-denied': 'Firestore blocked the save. Check that the rules from firestore.rules are published.',
    'not-found': 'The Firestore database was not found. Create it in Firebase (Firestore Database → Create database).',
    'failed-precondition': 'The Firestore database is not ready. Create it in Firebase (Firestore Database → Create database).',
    'unavailable': 'Firestore can’t be reached right now. Try again in a minute.'
  };
  let msg = known[code];
  if (!msg && code.startsWith('auth/api-key-not-valid')) msg = 'The apiKey in firebase-config.js is not right.';
  console.error('Lasai error:', e);
  return (msg || 'Something went wrong.') + ' (code: ' + code + ')';
};
$('authForm').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const email = $('authEmail').value.trim(), pw = $('authPassword').value;
  if (!email || !pw) return showError('authError', 'Enter your email and password.');
  if (signUp && !$('authName').value.trim()) return showError('authError', 'Enter your first name.');
  if (signUp && !$('authConsent').checked) return showError('authError', 'Please agree to how Lasai stores your data to continue.');
  $('authSubmit').disabled = true;
  try {
    if (signUp) {
      const cred = await fb.createUserWithEmailAndPassword(auth, email, pw);
      await fb.setDoc(fb.doc(db, 'users', cred.user.uid), { name: $('authName').value.trim().slice(0, 40), consentAt: fb.serverTimestamp(), createdAt: fb.serverTimestamp() }, { merge: true });
    } else {
      await fb.signInWithEmailAndPassword(auth, email, pw);
    }
  } catch (e) { showError('authError', authMsg(e)); }
  $('authSubmit').disabled = false;
});
$('authReset').addEventListener('click', async () => {
  const email = $('authEmail').value.trim();
  if (!email) return showError('authError', 'Type your email above first, then press “Forgot your password?”.');
  try { await fb.sendPasswordResetEmail(auth, email); toast('Password reset email sent'); }
  catch (e) { showError('authError', authMsg(e)); }
});

// ---------- Router ----------
async function route() {
  if (!user) { show('auth'); return; }
  if (!hasPlan()) { renderSetup(); show('setup'); return; }
  if (location.hash !== '#setup') stopScan();
  const r = (location.hash || '#today').slice(1);
  try {
    if (r === 'meal') { resetMeal(); show('meal'); }
    else if (r === 'exercise') { show('exercise'); }
    else if (r === 'recipes') { show('recipes'); renderRecipes(); }
    else if (r === 'report') { show('report'); await renderReport(); }
    else if (r === 'checkin') { show('checkin'); }
    else if (r === 'history') { show('history'); await renderHistory(); }
    else if (r === 'setup') { renderSetup(); show('setup'); }
    else { show('today'); await refreshToday(); }
  } catch (e) { toast('Could not load your data. Check your connection.'); }
}
window.addEventListener('hashchange', route);

if (!configured) {
  show('noconfig');
} else {
  fb.onAuthStateChanged(auth, async (u) => {
    user = u; profile = null;
    if (u) {
      show('loading');
      try { await loadProfile(); } catch (e) { toast('Could not load your profile.'); }
    } else setAuthMode(false);
    route();
  });
}
