export const CYCLE_TIPS = {
  none: 'Sans phase renseignée, aucun ajustement n’est appliqué.',
  men: 'Règles : les besoins en fer sont plus sensibles. Associe une source de fer (lentilles, viande, tofu) à de la vitamine C. L’énergie reste proche de la base.',
  fol: 'Phase folliculaire : pas d’ajustement calorique. Bonne fenêtre pour des séances intenses si tu te sens en forme.',
  ovu: 'Ovulation : pas d’ajustement calorique. Pense à bien t’hydrater.',
  lut: 'Phase lutéale : la dépense de repos peut monter d’environ 8 %, soit +100 à +150 kcal ajoutées ici. Les envies de sucré sont fréquentes : privilégie glucides complexes, fibres et magnésium.'
};

export function getMicronutrients(sex, age) {
  const f = sex === 'f';
  return [
    ['Calcium', age < 25 ? 1000 : 950, 'mg'],
    ['Fer', f && age < 51 ? 16 : 11, 'mg'],
    ['Magnésium', f ? 300 : 380, 'mg'],
    ['Zinc', f ? 8 : 11, 'mg'],
    ['Potassium', 3500, 'mg'],
    ['Sodium (maximum)', 2000, 'mg'],
    ['Iode', 150, 'µg'],
    ['Sélénium', 70, 'µg'],
    ['Vitamine A', f ? 650 : 750, 'µg'],
    ['Vitamine B6', f ? 1.5 : 1.7, 'mg'],
    ['Vitamine B9 (folates)', 330, 'µg'],
    ['Vitamine B12', 4, 'µg'],
    ['Vitamine C', 110, 'mg'],
    ['Vitamine D', 15, 'µg']
  ];
}

/**
 * Calcule BMR/TDEE/objectif et macronutriments (portage exact d'Alimentation).
 */
export function computeNeeds(profile) {
  const sex = profile?.sex === 'f' ? 'f' : 'm';
  const age = Number(profile?.age);
  const heightCm = Number(profile?.heightCm);
  const weightKg = Number(profile?.weightKg);
  const pal = Number(profile?.pal) || 1.55;
  const goal = Number(profile?.goal) || 1;
  const cyclePhase = sex === 'f' ? (profile?.cyclePhase || 'none') : 'none';

  if (!(age > 0 && heightCm > 0 && weightKg > 0)) {
    return null;
  }

  const bmrBase = 10 * weightKg + 6.25 * heightCm - 5 * age + (sex === 'm' ? 5 : -161);
  const cycleAdj = cyclePhase === 'lut' ? bmrBase * 0.08 : 0;
  const bmr = bmrBase + cycleAdj;
  const tdee = bmrBase * pal + cycleAdj;
  const floor = sex === 'm' ? 1500 : 1200;
  let target = tdee * goal;
  let floored = false;
  if (target < floor) {
    target = floor;
    floored = true;
  }

  const proteinPerKg = goal < 1 ? 2 : goal > 1 ? 1.8 : 1.6;
  const p = proteinPerKg * weightKg;
  const f = (0.28 * target) / 9;
  const c = Math.max(0, (target - 4 * p - 9 * f) / 4);
  const kp = 4 * p;
  const kf = 9 * f;
  const kc = 4 * c;
  const totalMacroKcal = kp + kf + kc || 1;
  const fiber = (14 * target) / 1000;
  const waterL = (35 * weightKg) / 1000;

  return {
    sex,
    age,
    heightCm,
    weightKg,
    pal,
    goal,
    cyclePhase,
    bmrBase,
    cycleAdj,
    bmr,
    tdee,
    target,
    floor,
    floored,
    underAge: age < 18,
    proteinPerKg,
    p,
    c,
    f,
    fiber,
    waterL,
    pctP: (kp / totalMacroKcal) * 100,
    pctC: (kc / totalMacroKcal) * 100,
    pctF: (kf / totalMacroKcal) * 100,
    micros: getMicronutrients(sex, age),
    cycleTip: CYCLE_TIPS[cyclePhase] || CYCLE_TIPS.none
  };
}

/**
 * Vérifie la cohérence énergétique 4P + 4G + 9L vs kcal annoncés (seuil par défaut ±3 %).
 */
export function checkMacroCoherence(nutrition, tolerance = 0.03) {
  if (!nutrition || typeof nutrition.kcal !== 'number' || nutrition.kcal <= 0) {
    return null;
  }
  const p = Number(nutrition.p) || 0;
  const c = Number(nutrition.c) || 0;
  const f = Number(nutrition.f) || 0;
  const computed = 4 * p + 4 * c + 9 * f;
  const diffPct = Math.abs(computed - nutrition.kcal) / nutrition.kcal;
  return {
    computed: Math.round(computed),
    declared: Math.round(nutrition.kcal),
    diffPct,
    coherent: diffPct <= tolerance
  };
}

/**
 * Agrège les macros planifiées (hors repas sautés) et mangées pour une journée.
 */
export function computeDayNutrition(state, dayIndex, resolveMealFn) {
  const planned = { kcal: 0, p: 0, c: 0, f: 0 };
  const eaten = { kcal: 0, p: 0, c: 0, f: 0 };
  let mealCount = 0;
  let trackedCount = 0;

  for (let s = 0; s < (state.slots || []).length; s++) {
    const meal = resolveMealFn(state, `${dayIndex}_${s}`);
    if (!meal || meal.status === 'skipped') continue;
    mealCount++;
    const n = meal.nutrition;
    if (!n || !(Number(n.kcal) > 0 || Number(n.p) > 0 || Number(n.c) > 0 || Number(n.f) > 0)) {
      continue;
    }
    trackedCount++;
    const kcal = Number(n.kcal) || 0;
    const p = Number(n.p) || 0;
    const c = Number(n.c) || 0;
    const f = Number(n.f) || 0;
    planned.kcal += kcal;
    planned.p += p;
    planned.c += c;
    planned.f += f;
    if (meal.status === 'eaten') {
      eaten.kcal += kcal;
      eaten.p += p;
      eaten.c += c;
      eaten.f += f;
    }
  }

  return {
    planned,
    eaten,
    mealCount,
    trackedCount,
    untrackedCount: Math.max(0, mealCount - trackedCount)
  };
}
