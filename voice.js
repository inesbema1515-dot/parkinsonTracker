// Lasai – understand short spoken or typed phrases. Every result is shown to the person to confirm before saving.
const NUM_WORDS = { five: 5, ten: 10, fifteen: 15, twenty: 20, 'twenty five': 25, thirty: 30, forty: 40, 'forty five': 45, fifty: 50, sixty: 60, hour: 60, 'an hour': 60, 'half an hour': 30 };

function minutesIn(t) {
  const m = t.match(/(\d{1,3})\s*(min|minute|minutes|mins)?/);
  if (m) return Number(m[1]);
  for (const [w, n] of Object.entries(NUM_WORDS).sort((a, b) => b[0].length - a[0].length)) if (t.includes(w)) return n;
  return null;
}

export function parseCommand(raw) {
  const t = ' ' + String(raw || '').toLowerCase().replace(/[.,!?]/g, ' ').replace(/\s+/g, ' ') + ' ';
  if (!t.trim()) return null;

  // Exercise
  const kinds = [['walk', 'Walk'], ['physio', 'Physio'], ['cycl', 'Cycling'], ['bike', 'Cycling'], ['yoga', 'Yoga'], ['danc', 'Dance'], ['swim', 'Other'], ['gym', 'Other'], ['exercis', 'Other']];
  const kind = kinds.find(([k]) => t.includes(k));
  if (kind) {
    const minutes = minutesIn(t);
    return { type: 'exercise', kind: kind[1], minutes, summary: kind[1] + (minutes ? ' · ' + minutes + ' min' : ' (how many minutes?)') };
  }

  // Dose taken
  if (/(took|taken|take|had|just had)\b.*\b(pill|pills|dose|tablet|tablets|medication|medicine|meds|levodopa|sinemet|madopar)/.test(t) || /\b(pill|dose|meds)\b.*\b(taken|done)\b/.test(t)) {
    return { type: 'dose', summary: 'Mark your next dose as taken' };
  }

  // How I feel
  const feels = [
    ['Freezing', /(freez|stuck|can't move my feet|cannot move my feet)/],
    ['Tremor', /(tremor|shak|trembl)/],
    ['Extra movements', /(dyskines|extra movement|fidget|twist|can't keep still)/],
    ['OFF', /(\boff\b|stiff|slow|rigid|hard to move|wearing off)/],
    ['ON', /(\bon\b|good|moving well|fine|great|better)/]
  ];
  const mealWords = /\b(ate|eaten|eating|had|having|breakfast|lunch|dinner|snack)\b/.test(t);
  for (const [feel, re] of feels) {
    if (mealWords && feel === 'ON') continue;
    if (re.test(t) && /(feel|feeling|i'm|i am|im|now|today|bit|very|quite|really|\bon\b|\boff\b|stiff|tremor|freez|shak)/.test(t)) {
      return { type: 'feel', feel, note: raw.trim().slice(0, 200), summary: 'Feeling ' + feel };
    }
  }

  // Meal
  const meal = t.match(/(?:ate|eaten|had|having|eating|lunch was|dinner was|breakfast was)\s+(?:some\s+|a\s+|an\s+)?(.+?)\s*$/);
  if (meal || /(breakfast|lunch|dinner|snack)/.test(t)) {
    const name = (meal ? meal[1] : t.trim()).replace(/\b(for )?(breakfast|lunch|dinner|snack)\b/g, '').trim();
    return { type: 'meal', name: name.slice(0, 80), summary: 'Log a meal' + (name ? ': ' + name : '') + ' (choose protein level)' };
  }
  return null;
}
