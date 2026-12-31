// Lasai – understand everyday spoken or typed sentences.
// One sentence can hold several things: "I took my pill, had eggs and walked half an hour".
// Nothing is saved until the person confirms it.

const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, ninety: 90 };

// ---------- helpers ----------
function wordsToNumbers(t) {
  return t
    .replace(/\b(twenty|thirty|forty|fifty)[\s-](one|two|three|four|five|six|seven|eight|nine)\b/g, (_, a, b) => String(NUM[a] + NUM[b]))
    .replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|ninety)\b/g, (w) => String(NUM[w]));
}

// Minutes from "5 minutes", "5 min", "5m", "half an hour", "an hour", "1.5 hours", "1 hour 20", "1h30"
export function durationIn(t) {
  let m;
  if (/\bhalf (an|a) hour\b/.test(t)) return 30;
  if (/\b(an|a|1) hour and a half\b|\bhour and a half\b/.test(t)) return 90;
  if (/\bquarter of an hour\b/.test(t)) return 15;
  if ((m = t.match(/\b(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\b(?:\s*(?:and\s*)?(\d{1,2})\s*(?:m|min|mins|minute|minutes)?\b)?/))) return Math.round(Number(m[1]) * 60 + (m[2] ? Number(m[2]) : 0));
  if ((m = t.match(/\b(\d{1,2})h(\d{2})\b/))) return Number(m[1]) * 60 + Number(m[2]);
  if (/\b(an|a) hour\b/.test(t)) return 60;
  if ((m = t.match(/\b(\d{1,3})\s*(?:m|min|mins|minute|minutes)\b/))) return Number(m[1]);
  if ((m = t.match(/\bfor (\d{1,3})\b/))) return Number(m[1]);
  return null;
}

// Clock time today from "at 8", "at 8:30", "at 2pm", "at 14:00", "20 minutes ago", "an hour ago", "this morning"
export function timeIn(t, now = new Date()) {
  let m;
  const d = new Date(now);
  if ((m = t.match(/\b(\d{1,3})\s*(?:m|min|mins|minutes?)\s+ago\b/))) return new Date(now - Number(m[1]) * 60000);
  if ((m = t.match(/\b(\d{1,2})\s*(?:h|hours?)\s+ago\b/))) return new Date(now - Number(m[1]) * 3600000);
  if (/\b(an|a) hour ago\b/.test(t)) return new Date(now - 3600000);
  if (/\bhalf an hour ago\b/.test(t)) return new Date(now - 1800000);
  if ((m = t.match(/\b(?:at|around|about)\s+(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m|p\.m|o'?clock)?\b/))) {
    let hr = Number(m[1]); const mi = m[2] ? Number(m[2]) : 0; const ap = (m[3] || '').replace(/\./g, '');
    if (hr > 23 || mi > 59) return null;
    if (ap.startsWith('pm') && hr < 12) hr += 12;
    if (ap.startsWith('am') && hr === 12) hr = 0;
    // "at 2" in the afternoon most likely means 14:00
    if (!ap && hr < 12 && hr + 12 <= now.getHours() && hr < 7) hr += 12;
    d.setHours(hr, mi, 0, 0);
    return d;
  }
  if (/\bthis morning\b/.test(t)) { d.setHours(9, 0, 0, 0); return d; }
  if (/\b(at )?(lunch ?time|midday|noon)\b/.test(t) && !/\bfor lunch\b/.test(t)) { d.setHours(13, 0, 0, 0); return d; }
  return null;
}

// ---------- vocab ----------
const EXERCISE = [
  ['Walk', /\b(walk|walked|walking|walks|stroll|strolled|hike|hiked|hiking)\b/],
  ['Run', /\b(run|ran|running|runs|jog|jogged|jogging)\b/],
  ['Cycling', /\b(cycl\w*|bike|biked|biking|bicycle|spin(ning)? class)\b/],
  ['Swim', /\b(swim|swam|swimming|swum|aqua\w*)\b/],
  ['Physio', /\b(physio\w*|physical therapy|rehab|my exercises)\b/],
  ['Yoga', /\b(yoga|pilates|tai ?chi)\b/],
  ['Dance', /\b(danc\w*|zumba)\b/],
  ['Gym', /\b(gym|weights|workout|worked out|work out|training|trained|boxing|rock steady)\b/],
  ['Stretching', /\b(stretch\w*)\b/],
  ['Gardening', /\b(garden\w*)\b/],
  ['Other', /\b(exercis\w*|sport|tennis|golf|football|played)\b/]
];

const MEDS = /\b(pill|pills|dose|doses|tablet|tablets|medication|medications|medicine|meds|levodopa|sinemet|madopar|stalevo|rytary|ropinirole|pramipexole|rasagiline)\b/;

const FEELS = [
  ['Freezing', /\b(freez\w*|froze|stuck|can'?t move my feet|feet won'?t move)\b/],
  ['Tremor', /\b(tremor\w*|shak\w*|trembl\w*|shook)\b/],
  ['Extra movements', /\b(dyskines\w*|extra movements?|fidget\w*|twist\w*|wriggl\w*|can'?t keep still|jerky)\b/],
  ['OFF', /\b(off|stiff|stiffness|slow|slowed|rigid|hard to move|wearing off|wore off|tired|heavy|sluggish|frozen up)\b/],
  ['ON', /\b(on|good|great|fine|well|better|ok|okay|alright|moving well|loose|steady|normal)\b/]
];
const FEEL_CONTEXT = /\b(feel|feels|feeling|felt|i'?m|i am|im|i was|am|been|getting|today|now|right now|a bit|very|quite|really|so)\b/;

const MEAL_VERB = /\b(ate|eat|eaten|eating|had|have|having|drank|drink|drinking|breakfast|lunch|dinner|supper|snack|brunch|tea|coffee)\b/;
const HIGH = /\b(chicken|beef|steak|pork|ham|bacon|sausages?|turkey|lamb|meat|burger|fish|salmon|tuna|cod|hake|prawns?|shrimp|seafood|eggs?|omelett?e|cheese|milk|yogh?urt|skyr|cottage|quark|beans|lentils|chickpeas|hummus|tofu|tempeh|protein|shake|nuts|peanut|steak)\b/;
const LOW = /\b(fruit|apple|banana|orange|berries|grapes|salad|vegetables?|veg|toast|bread|rice|potato(es)?|chips|soup|crackers|biscuits?|cake|jam|honey|tea|coffee|juice|water|porridge|oats|cereal|popcorn|vegetable|veggies|pasta with tomato|tomato pasta)\b/;
const MEAL_SLOT = /\b(for )?(breakfast|lunch|dinner|supper|snack|brunch)\b/;

// ---------- one clause ----------
function parseClause(c, ctx) {
  // Dose
  if (MEDS.test(c) && /\b(took|take|taken|taking|had|have|swallowed|done|did)\b/.test(c) && !/\b(forgot|didn'?t|did not|haven'?t|missed|skip\w*)\b/.test(c)) {
    return { type: 'dose', at: timeIn(c) };
  }
  if (MEDS.test(c) && /\b(forgot|didn'?t|did not|haven'?t|missed|skip\w*)\b/.test(c)) {
    return { type: 'note', text: 'Missed or forgotten doses are not saved. Mark a dose only when you take it.' };
  }

  // Exercise
  const ex = EXERCISE.find(([, re]) => re.test(c));
  if (ex && !(ex[0] === 'Other' && /\bplayed\b/.test(c) && !/\b(tennis|golf|football)\b/.test(c))) {
    return { type: 'exercise', kind: ex[0], minutes: durationIn(c), at: timeIn(c.replace(/\bfor \d+\b/, '')) };
  }

  // Feeling (skip "on" when the clause is about food, e.g. "cheese on toast")
  const looksMeal = MEAL_VERB.test(c);
  for (const [feel, re] of FEELS) {
    if (!re.test(c)) continue;
    if ((feel === 'ON' || feel === 'OFF') && looksMeal) continue;
    if (feel === 'ON' && /\b(not|isn'?t|don'?t)\b/.test(c)) continue;
    if (FEEL_CONTEXT.test(c) || feel === 'Freezing' || feel === 'Tremor' || feel === 'Extra movements' || /^\s*(off|on|stiff)\s*$/.test(c)) {
      return { type: 'feel', feel, at: timeIn(c) };
    }
  }

  // Meal
  if (looksMeal || HIGH.test(c) || (ctx.lastType === 'meal')) {
    let name = c
      .replace(/^(i|we)\s+/, '').replace(/^(just\s+)?(ate|eat|eaten|eating|had|have|having|drank|drink|drinking)\s+/, '')
      .replace(MEAL_SLOT, '').replace(/\b(at|around|about)\s+\d{1,2}([:.]\d{2})?\s*(am|pm|o'?clock)?\b/, '')
      .replace(/\b(\d+ (minutes?|hours?) ago|this morning|today|just now)\b/g, '')
      .replace(/^(some|a|an|my)\s+/, '').replace(/\s+/g, ' ').trim();
    const slot = (c.match(MEAL_SLOT) || [])[2];
    if (!name && slot) name = slot[0].toUpperCase() + slot.slice(1);
    if (!name) return null;
    return { type: 'meal', name, at: timeIn(c) };
  }
  return null;
}

function proteinGuess(name) {
  name = name.toLowerCase();
  if (HIGH.test(name)) return 'High';
  if (LOW.test(name)) return 'Low';
  return 'Medium';
}

// ---------- whole sentence ----------
export function parseCommand(raw) {
  let t = String(raw || '').toLowerCase().replace(/[’']/g, "'").replace(/[!?]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  t = wordsToNumbers(t);

  // Split into clauses on punctuation and linking words
  const parts = t.split(/\s*(?:[,;.]\s+|[,;]|\.$|\band then\b|\bthen\b|\bafter that\b|\balso\b|\bplus\b|\band\b(?=\s+(?:i|i'm|i've|i'd|we|took|had|ate|walked|went|did|feel|felt|was|am|now|then|later|after)\b))\s*/).map((s) => s.trim()).filter(Boolean);

  const items = []; const notes = [];
  let lastType = null;
  for (const p of parts) {
    // "went for a walk", "did 20 minutes of yoga"
    const c = p.replace(/^(and|but|so|also)\s+/, '').replace(/\bwent (for )?(a |on a )?/, '').replace(/\bdid (some |a )?/, '');
    const it = parseClause(c, { lastType });
    if (!it) {
      // "chicken and rice" → keep with the meal before; "for 20 minutes" → add to exercise before
      const prev = items[items.length - 1];
      if (prev && prev.type === 'exercise' && !prev.minutes) { prev.minutes = durationIn(c); if (prev.minutes) continue; }
      if (prev && prev.type === 'meal' && c.length < 40) { prev.name += ' and ' + c; continue; }
      continue;
    }
    if (it.type === 'note') { notes.push(it.text); continue; }
    // merge "and rice" style fragments that parsed as a meal on their own
    items.push(it); lastType = it.type;
  }
  if (!items.length && !notes.length) return null;

  items.forEach((it) => {
    if (it.type === 'meal') { it.level = proteinGuess(it.name); it.name = it.name.slice(0, 80); it.name = it.name[0].toUpperCase() + it.name.slice(1); }
    if (it.type === 'feel') it.note = String(raw).trim().slice(0, 200);
    if (it.type === 'exercise' && it.minutes) it.minutes = Math.max(1, Math.min(300, it.minutes));
    if (it.at && (it.at > new Date() || it.at.toDateString() !== new Date().toDateString())) it.at = null;
  });
  return { items, notes };
}
