// Lasai – personal pattern insights.
// Looks only at what the person logged. It describes patterns; it never diagnoses or advises treatment.
const H = 3600 * 1000;
const isSymptom = (e) => e.type === 'feel' && e.feel !== 'ON';
const dayKey = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x.getTime(); };
const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };

export function computeInsights(evs, profile) {
  const symptoms = evs.filter(isSymptom);
  const highs = evs.filter((e) => e.type === 'meal' && e.level === 'High');
  const doses = evs.filter((e) => e.type === 'dose' && e.doseTime);
  const exercise = evs.filter((e) => e.type === 'exercise');
  const days = new Set(evs.map((e) => dayKey(e.at)));
  const need = Math.max(0, 5 - symptoms.length);
  if (symptoms.length < 5 || days.size < 4) {
    return { ready: false, message: 'Keep logging how you feel. Your first patterns appear after about ' + Math.max(need, 1) + ' more check-in' + (need === 1 ? '' : 's') + ' over at least 4 days.' };
  }
  const out = [];

  // 1. Symptoms 30 min – 3 h after a high-protein meal
  const afterHigh = symptoms.filter((s) => highs.some((m) => s.at - m.at >= 0.5 * H && s.at - m.at <= 3 * H));
  if (highs.length >= 2 && afterHigh.length >= 2) {
    const share = afterHigh.length / symptoms.length;
    out.push({
      key: 'protein', strength: share,
      title: 'After high-protein meals',
      text: afterHigh.length + ' of ' + symptoms.length + ' OFF or symptom check-ins came between 30 minutes and 3 hours after a high-protein meal.'
    });
  }

  // 2. High-protein meals inside a protein window
  const before = Number(profile.before) || 0, after = Number(profile.after) || 0;
  if (before || after) {
    const inWindow = highs.filter((m) => {
      const mm = m.at.getHours() * 60 + m.at.getMinutes();
      return (profile.doses || []).some((t) => mm >= toMin(t) - before && mm <= toMin(t) + after);
    });
    if (inWindow.length >= 2) {
      out.push({
        key: 'window', strength: inWindow.length / Math.max(highs.length, 1),
        title: 'Meals close to a dose',
        text: inWindow.length + ' of ' + highs.length + ' high-protein meals were eaten inside a protein window from your plan.'
      });
    }
  }

  // 3. Late doses
  const late = doses.filter((d) => {
    const mm = d.at.getHours() * 60 + d.at.getMinutes();
    return mm - toMin(d.doseTime) > 30;
  });
  if (late.length >= 2) {
    const afterLate = symptoms.filter((s) => late.some((d) => s.at - d.at >= 0 && s.at - d.at <= 3 * H)).length;
    out.push({
      key: 'late', strength: afterLate / symptoms.length + 0.1,
      title: 'Late doses',
      text: late.length + ' doses were marked more than 30 minutes after their planned time' + (afterLate ? ', and ' + afterLate + ' symptom check-in' + (afterLate === 1 ? '' : 's') + ' came in the 3 hours after a late dose.' : '.')
    });
  }

  // 4. Exercise days vs other days
  const exDays = new Set(exercise.map((e) => dayKey(e.at)));
  const allDays = [...days];
  const withEx = allDays.filter((d) => exDays.has(d));
  const without = allDays.filter((d) => !exDays.has(d));
  if (withEx.length >= 3 && without.length >= 3) {
    const per = (list) => symptoms.filter((s) => list.includes(dayKey(s.at))).length / list.length;
    const a = per(withEx), b = per(without);
    if (Math.abs(a - b) >= 0.5) {
      out.push({
        key: 'exercise', strength: 0.7 * Math.min(1, Math.abs(a - b) / Math.max(a, b, 1)),
        title: 'Days with exercise',
        text: 'On days you exercised you logged ' + a.toFixed(1) + ' symptom check-ins on average, compared with ' + b.toFixed(1) + ' on other days.'
      });
    }
  }

  // 5. Time of day
  const buckets = { morning: 0, afternoon: 0, evening: 0, night: 0 };
  symptoms.forEach((s) => {
    const h = s.at.getHours();
    if (h >= 5 && h < 12) buckets.morning++; else if (h < 18 && h >= 12) buckets.afternoon++; else if (h >= 18) buckets.evening++; else buckets.night++;
  });
  const [topName, topCount] = Object.entries(buckets).sort((x, y) => y[1] - x[1])[0];
  if (topCount / symptoms.length >= 0.5) {
    out.push({
      key: 'time', strength: topCount / symptoms.length - 0.1,
      title: 'Time of day',
      text: 'Most symptom check-ins (' + topCount + ' of ' + symptoms.length + ') were logged in the ' + topName + '.'
    });
  }

  out.sort((a, b) => b.strength - a.strength);
  return { ready: true, insights: out, symptoms: symptoms.length, days: days.size };
}
