// Lasai – patient web app
// Records medication times, meals (protein level) and how the person feels.
// It never decides doses: it only reminds people of the plan their care team set.
import { configured, auth, db, fb } from './firebase.js';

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

const VIEWS = ['loading', 'noconfig', 'auth', 'setup', 'today', 'meal', 'exercise', 'checkin', 'history'];
function show(view) {
  VIEWS.forEach((v) => { $('view-' + v).hidden = v !== view; });
  const inApp = ['today', 'meal', 'exercise', 'checkin', 'history', 'setup'].includes(view);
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
async function addEvent(data) {
  await fb.addDoc(eventsRef(), Object.assign({}, data, { at: fb.Timestamp.fromDate(new Date()) }));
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
  $('exerciseToday').textContent = exMin ? exMin + ' min so far today' : 'Walk, physio, yoga…';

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
  return h('div', { class: 'row' },
    h('span', { class: 'time' }, hm(e.at)),
    h('span', { class: 'dot', style: 'background:' + dot }),
    h('span', { style: 'flex-grow:1;font-size:17px' }, label),
    h('span', { class: 'muted', style: 'font-size:15px' }, note));
}

async function refreshToday() {
  todayEvents = await loadEvents(startOfDay(new Date()));
  renderToday();
}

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
  const pat = $('histPattern');
  if (symptoms.length >= 3) {
    pat.textContent = after + ' of ' + symptoms.length + ' OFF or symptom check-ins came within 3 hours after a high-protein meal. Worth showing to your care team.';
    pat.hidden = false;
  } else pat.hidden = true;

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
    await fb.setDoc(userRef(), { name: name.slice(0, 40), med: med.slice(0, 60), doses: uniq.slice(0, 12), before, after, proteinGoal, exerciseTime, updatedAt: fb.serverTimestamp() }, { merge: true });
    await loadProfile();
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
  const r = (location.hash || '#today').slice(1);
  try {
    if (r === 'meal') { resetMeal(); show('meal'); }
    else if (r === 'exercise') { show('exercise'); }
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
