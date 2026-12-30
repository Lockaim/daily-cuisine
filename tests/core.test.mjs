import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { DEFAULT_EXCL, DEFAULT_WHITE } from '../src/constants.js';
import { adaptRecipeToDiet, checkRecipeAllergens, findExcludedHits, getMealWarnings } from '../src/diet.js';
import {
  buildWeekSnapshot,
  checkMacroCoherence,
  computeDayNutrition,
  computeNeeds,
  dateForWeekDay,
  isoWeekId
} from '../src/nutrition.js';
import { buildRecipePrompt, buildWeekPrompt } from '../src/prompts.js';
import {
  convertLegacyCookLiveRecipe,
  convertLegacyDailyMeal,
  extractDurations,
  matchStepIngredients,
  parseIngredientLine,
  resolveMeal,
  scaleQuantity,
  validateRecipe
} from '../src/recipes.js';
import { sortShoppingItems, syncShoppingFromPlanning } from '../src/shopping.js';
import {
  UndoStack,
  createEmptyState,
  importGeminiPayload,
  migrateLegacyState,
  normalizeState
} from '../src/state.js';
import { mergeStates } from '../src/sync.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const defaultData = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'default-data.json'), 'utf8')
);

test('nutrition: Mifflin-St Jeor homme, femme lutéale +8 %, planchers et 14 micros', () => {
  const m = computeNeeds({ sex: 'm', age: 22, heightCm: 175, weightKg: 73.5, pal: 1.55, goal: 1 });
  assert.ok(m);
  assert.equal(Math.round(m.bmr), 1724);
  assert.equal(Math.round(m.tdee), Math.round(1724 * 1.55));
  assert.equal(m.floored, false);
  assert.equal(m.underAge, false);
  assert.equal(m.micros.length, 14);
  assert.equal(Math.round(m.p), Math.round(1.6 * 73.5));

  const fLut = computeNeeds({ sex: 'f', age: 25, heightCm: 165, weightKg: 60, pal: 1.375, goal: 1, cyclePhase: 'lut' });
  const baseBmr = 10 * 60 + 6.25 * 165 - 5 * 25 - 161;
  assert.ok(Math.abs(fLut.cycleAdj - baseBmr * 0.08) < 0.01);
  assert.ok(fLut.tdee > baseBmr * 1.375);

  const flooredM = computeNeeds({ sex: 'm', age: 40, heightCm: 150, weightKg: 42, pal: 1.2, goal: 0.85 });
  assert.equal(flooredM.floored, true);
  assert.equal(flooredM.target, 1500);

  const teen = computeNeeds({ sex: 'f', age: 16, heightCm: 155, weightKg: 40, pal: 1.2, goal: 0.85 });
  assert.equal(teen.underAge, true);
  assert.equal(teen.floored, true);
  assert.equal(teen.target, 1200);
});

test('diet: concombre et whey autorisés, exclusions strictes détectées', () => {
  const diet = { excl: DEFAULT_EXCL, white: DEFAULT_WHITE };

  assert.equal(DEFAULT_EXCL.includes('concombre'), false);
  assert.equal(DEFAULT_WHITE.includes('whey'), true);

  assert.deepEqual(findExcludedHits('Concombre frais, whey vanille, boisson d’avoine', diet), []);
  assert.deepEqual(findExcludedHits('Crème de soja et beurre de cacahuète, yaourt au soja', diet), []);

  assert.ok(findExcludedHits('Beurre doux', diet).includes('beurre'));
  assert.ok(findExcludedHits('Crème liquide entière', diet).includes('crème liquide'));
  assert.ok(findExcludedHits('Courgettes rôties', diet).includes('courgette'));
  assert.ok(findExcludedHits('Poivron rouge et paprika fumé', diet).length >= 2);
  assert.ok(findExcludedHits('Fromage râpé', diet).includes('fromage'));
});

test('default-data.json: 0 allergène, recettes valides et macros cohérentes ±3 %', () => {
  const state = normalizeState(defaultData);
  const recipes = Object.values(state.recipes);
  assert.equal(recipes.length, 10);

  for (const r of recipes) {
    assert.deepEqual(checkRecipeAllergens(r, state.diet), [], `Allergène trouvé dans ${r.title}`);
    const coh = checkMacroCoherence(r.nutritionPerPortion, 0.03);
    assert.ok(coh && coh.coherent, `Macros incohérentes pour ${r.title}: ${JSON.stringify(coh)}`);
  }

  const day0 = computeDayNutrition(state, 0, resolveMeal);
  assert.equal(day0.untrackedCount, 0);
  assert.ok(day0.planned.kcal > 1800);

  const congeloWarnings = getMealWarnings(resolveMeal(state, '3_2'), state.diet);
  assert.ok(congeloWarnings.some((w) => w.text.includes('Sortir la veille')));

  const oldFrigo = {
    ...resolveMeal(state, '0_2'),
    storage: 'frigo',
    datePrep: '2026-12-20',
    status: 'prepped'
  };
  const frigoWarnings = getMealWarnings(oldFrigo, state.diet, new Date('2026-12-29T12:00:00Z').getTime());
  assert.ok(frigoWarnings.some((w) => w.text.includes('+3 j')));
});

test('recipes: validation, scaling, parseIngredientLine et extraction de minuteurs', () => {
  assert.deepEqual(parseIngredientLine('150 g poulet (dés)'), { name: 'poulet (dés)', q: 150, u: 'g' });
  assert.deepEqual(parseIngredientLine('1/2 avocat'), { name: 'avocat', q: 0.5, u: '' });
  assert.deepEqual(parseIngredientLine('1–2 œufs'), { name: 'œufs', q: 2, u: '' });
  assert.deepEqual(parseIngredientLine('porc (2 tranches)'), { name: 'porc', q: 2, u: 'tranche' });

  assert.deepEqual(extractDurations('Dorez 6 min, reposez 1 heure et terminez 30 secondes.'), [360, 3600, 30]);
  assert.deepEqual(extractDurations('Mixez 1,5 min'), [90]);

  const legacyCook = convertLegacyCookLiveRecipe({
    titre: 'Omelette aux herbes',
    preparation: 5,
    cuisson: 6,
    portions: 2,
    ingredients: [{ nom: 'Œufs', q: 4, u: '' }, { nom: 'Concombre', q: 100, u: 'g' }],
    etapes: [{ texte: 'Cuisez 6 min.', ingredients: ['Œufs'] }]
  });
  assert.equal(legacyCook.title, 'Omelette aux herbes');
  assert.equal(scaleQuantity(legacyCook.ingredients[1], 4, 2), 200);

  assert.throws(() => validateRecipe({ title: '', portions: 1, prepMin: 0, cookMin: 0, ingredients: [], steps: [] }));

  const legacyDaily = convertLegacyDailyMeal({
    title: 'Bol express',
    ingredients: ['100 g riz basmati', '150 g poulet'],
    prepNote: 'Cuire 11 min.',
    storage: 'frigo',
    prepTimeMin: 15
  });
  assert.equal(legacyDaily.ingredients.length, 2);
  assert.equal(extractDurations(legacyDaily.steps[0].text)[0], 660);
});

test('shopping: calcul exact depuis le planning, exclusion mangés/sautés, préservation manuel', () => {
  const state = createEmptyState();
  state.recipes.r1 = validateRecipe({
    id: 'r1',
    title: 'Riz poulet',
    portions: 1,
    prepMin: 5,
    cookMin: 10,
    storage: 'frigo',
    ingredients: [
      { name: 'Riz basmati', q: 500, u: 'g', group: 'Féculents & légumes' },
      { name: 'Poulet (dés)', q: 150, u: 'g', group: 'Protéines & poisson' }
    ],
    steps: [{ text: 'Cuire 10 min.', ingredients: [] }]
  });
  state.meals['0_2'] = { id: 'm1', recipeId: 'r1', portions: 2, status: 'todo' };
  state.meals['1_2'] = { id: 'm2', recipeId: 'r1', portions: 1, status: 'eaten' };
  state.meals['2_2'] = { id: 'm3', recipeId: 'r1', portions: 1, status: 'skipped' };
  state.shopping = [
    { id: 'man1', group: 'Féculents & légumes', name: 'Riz basmati', qty: '2 kg', done: false, auto: false },
    { id: 'man2', group: 'Protéines & poisson', name: 'Poulet (dés)', qty: '', done: false, auto: false }
  ];

  const res = syncShoppingFromPlanning(state, resolveMeal, '2026-12-29T10:00:00.000Z');
  const riz = res.shopping.find((i) => i.id === 'man1');
  const poulet = res.shopping.find((i) => i.id === 'man2');
  assert.equal(riz.qty, '2 kg'); // quantité manuelle jamais écrasée
  assert.equal(poulet.qty, '300 g'); // 150g * 2 portions (eaten & skipped exclus)
  assert.equal(poulet.auto, true);
});

test('state & sync: imports Gemini/legacy, UndoStack et fusion tombstones', () => {
  const base = createEmptyState();
  const payload = JSON.stringify({
    recipes: [{
      id: 'salade-concombre',
      title: 'Salade concombre thon',
      portions: 1,
      prepMin: 5,
      cookMin: 0,
      storage: 'minute',
      ingredients: [{ name: 'Concombre', q: 150, u: 'g', group: 'Féculents & légumes' }],
      steps: [{ text: 'Coupez le concombre.', ingredients: ['Concombre'] }]
    }],
    week: [{ day: 'Lundi', slot: 'soir', recipeId: 'salade-concombre', portions: 1 }],
    shop: [{ group: 'Féculents & légumes', name: 'Citron', qty: '2' }]
  });
  const imported = importGeminiPayload(base, '```json\n' + payload + '\n```', '2026-12-29T10:00:00.000Z');
  assert.equal(imported.summary.recipes, 1);
  assert.equal(imported.summary.week, 1);
  assert.equal(imported.summary.shop, 1);
  assert.equal(imported.summary.allergenWarnings, 0);

  const undo = new UndoStack();
  undo.push(base);
  const popped = undo.pop();
  assert.deepEqual(Object.keys(popped.recipes), []);

  // Fusion multi-appareils avec tombstone et ajout concurrent
  const local = createEmptyState();
  local.updatedAt = '2026-12-29T11:00:00.000Z';
  local.recipes['a'] = validateRecipe({
    id: 'a', title: 'Recette A', portions: 1, prepMin: 5, cookMin: 5, storage: 'frigo',
    ingredients: [{ name: 'Riz', q: 100, u: 'g' }], steps: [{ text: 'Cuire.', ingredients: [] }],
    updatedAt: '2026-12-29T11:00:00.000Z'
  });
  local.deletedRecipes = ['old-del'];

  const remote = createEmptyState();
  remote.updatedAt = '2026-12-29T10:30:00.000Z';
  remote.recipes['old-del'] = validateRecipe({
    id: 'old-del', title: 'À supprimer', portions: 1, prepMin: 1, cookMin: 1, storage: 'minute',
    ingredients: [{ name: 'Eau', q: 1, u: 'l' }], steps: [{ text: 'Boire.', ingredients: [] }],
    updatedAt: '2026-12-29T10:00:00.000Z'
  });
  remote.recipes['b'] = validateRecipe({
    id: 'b', title: 'Recette B', portions: 1, prepMin: 5, cookMin: 5, storage: 'minute',
    ingredients: [{ name: 'Thon', q: 1, u: 'boîte' }], steps: [{ text: 'Ouvrir.', ingredients: [] }],
    updatedAt: '2026-12-29T10:30:00.000Z'
  });

  const merged = mergeStates(local, remote);
  assert.ok(merged.recipes['a']);
  assert.ok(merged.recipes['b']);
  assert.equal(merged.recipes['old-del'], undefined);

  // Migration legacy Daily
  const migrated = migrateLegacyState({
    slots: [{ time: '12:30', label: 'Midi' }],
    templates: [{ title: 'Test', ingredients: ['100 g riz'], storage: 'frigo', prepTimeMin: 10 }],
    meals: { '0_0': { title: 'Test', ingredients: ['100 g riz'], storage: 'frigo', status: 'prepped' } },
    settings: { excl: ['beurre'], white: ['whey'] },
    shop: [{ id: 'x', g: 'Féculents', n: 'Riz', q: '1 kg', done: false }],
    prep: [{ title: 'Dimanche', steps: [{ t: 'Cuire 10 min', d: false }] }]
  });
  assert.equal(Object.keys(migrated.recipes).length, 1);
  assert.equal(migrated.prepSessions.length, 1);
});

test('prompts: injecte les besoins calculés et respecte concombre/whey autorisés', () => {
  const state = normalizeState(defaultData);
  const rp = buildRecipePrompt(state);
  const wp = buildWeekPrompt(state);
  assert.ok(rp.includes('daily') === false || rp.includes('Daily Cuisine'));
  assert.ok(rp.includes('Ingrédients interdits :'));
  assert.ok(!rp.split('Exceptions autorisées')[0].includes('concombre'));
  assert.ok(rp.includes('whey'));
  assert.ok(wp.includes('kcal/jour'));
  assert.ok(wp.includes('Protéines :'));
});

test('V2 Lot A: parseIngredientLine avec rayon et matchStepIngredients', () => {
  assert.deepEqual(
    parseIngredientLine('600 g Poulet (dés) | Protéines & poisson'),
    { name: 'Poulet (dés)', q: 600, u: 'g', group: 'Protéines & poisson' }
  );

  const ings = [
    { name: 'Poulet (dés)', q: 600, u: 'g', group: 'Protéines & poisson' },
    { name: 'Crème de soja', q: 300, u: 'ml', group: 'Sans lactose & épicerie' },
    { name: 'Champignons', q: 400, u: 'g', group: 'Féculents & légumes' }
  ];
  const matched = matchStepIngredients('Faites dorer les champignons 6 min puis ajoutez la crème de soja.', ings, ['Poulet (dés)']);
  assert.deepEqual(matched, ['Poulet (dés)', 'Crème de soja', 'Champignons']);
});

test('V2 Lot C: adaptRecipeToDiet remplace les exclus sans toucher à la liste blanche', () => {
  const diet = { excl: DEFAULT_EXCL, white: DEFAULT_WHITE };
  const bad = validateRecipe({
    id: 'bad-gratin',
    title: 'Gratin de courgette au beurre',
    portions: 2,
    prepMin: 10,
    cookMin: 20,
    storage: 'frigo',
    ingredients: [
      { name: 'Beurre', q: 20, u: 'g', group: 'Sans lactose & épicerie' },
      { name: 'Beurre de cacahuète', q: 15, u: 'g', group: 'Collations' },
      { name: 'Crème liquide', q: 20, u: 'cl', group: 'Sans lactose & épicerie' },
      { name: 'Courgette', q: 200, u: 'g', group: 'Féculents & légumes' },
      { name: 'Poivron rouge', q: 100, u: 'g', group: 'Féculents & légumes' },
      { name: 'Paprika', q: 1, u: 'c. à c.', group: 'Sans lactose & épicerie' }
    ],
    steps: [
      { text: 'Faites fondre le beurre avec la courgette et la crème liquide.', ingredients: ['Beurre', 'Courgette', 'Crème liquide'] }
    ]
  });

  const { recipe, replacements } = adaptRecipeToDiet(bad, diet);
  assert.ok(replacements.length >= 4);
  assert.deepEqual(checkRecipeAllergens(recipe, diet), []);
  assert.ok(recipe.ingredients.some((i) => i.name === 'Beurre de cacahuète'));
  assert.ok(recipe.ingredients.some((i) => /huile d'olive/i.test(i.name)));
  assert.ok(recipe.ingredients.some((i) => /crème de soja/i.test(i.name)));
  assert.ok(recipe.ingredients.some((i) => /haricots verts/i.test(i.name)));
  assert.ok(recipe.ingredients.some((i) => /carottes/i.test(i.name)));
  assert.ok(recipe.ingredients.some((i) => /curcuma/i.test(i.name)));
  assert.ok(recipe.steps[0].text.includes("fondre l'huile d'olive"), `Elision manquante : ${recipe.steps[0].text}`);
  // validateRecipe must still succeed (step ingredient links updated coherently)
  const validated = validateRecipe(recipe);
  assert.equal(validated.steps[0].ingredients.length, 3);
});

test('V2 Lot B: dailyLogs extras, buildWeekSnapshot et mergeStates V2', () => {
  const ref = new Date(2026, 11, 30); // Wed 2026-12-30
  assert.equal(isoWeekId(ref), '2026-W53');
  const wedIso = dateForWeekDay(2, ref);
  assert.equal(wedIso, '2026-12-30');

  const state = normalizeState(defaultData);
  state.meals['2_0'].status = 'eaten';
  state.dailyLogs[wedIso] = {
    date: wedIso,
    weightKg: 73.2,
    sleepHours: 7.5,
    energy: 8,
    waterMl: 1500,
    extras: [{ id: 'ex1', label: 'Shaker whey', kcal: 120, p: 24, c: 2, f: 1.5 }],
    updatedAt: '2026-12-30T12:00:00.000Z'
  };

  const baseStats = computeDayNutrition(state, 2, resolveMeal);
  const withExtras = computeDayNutrition(state, 2, resolveMeal, wedIso);
  assert.equal(withExtras.extrasCount, 1);
  assert.equal(withExtras.planned.kcal, baseStats.planned.kcal + 120);
  assert.equal(withExtras.eaten.p, baseStats.eaten.p + 24);

  const snap = buildWeekSnapshot(state, resolveMeal, ref);
  assert.equal(snap.weekId, '2026-W53');
  assert.equal(snap.avgWeightKg, 73.2);
  assert.equal(snap.avgSleepHours, 7.5);
  assert.ok(snap.mealsEaten === 1);

  const remote = createEmptyState();
  remote.updatedAt = '2026-12-30T11:00:00.000Z';
  remote.dailyLogs['2026-12-28'] = {
    date: '2026-12-28',
    weightKg: 73.6,
    sleepHours: 8,
    energy: 9,
    waterMl: 2000,
    extras: [],
    updatedAt: '2026-12-28T20:00:00.000Z'
  };
  remote.weekHistory = [{ ...snap, weekId: '2026-W52', avgKcal: 2400, archivedAt: '2026-12-27T20:00:00.000Z' }];
  state.weekHistory = [snap];

  const merged = mergeStates(state, remote);
  assert.ok(merged.dailyLogs['2026-12-30']);
  assert.ok(merged.dailyLogs['2026-12-28']);
  assert.deepEqual(merged.weekHistory.map((w) => w.weekId), ['2026-W53', '2026-W52']);
});

test('V2 Lots A/C: garde-manger ignoré au calcul des courses et tri cochés en bas', () => {
  const state = createEmptyState();
  state.pantry = ["huile d'olive", 'moutarde'];
  state.recipes.r1 = validateRecipe({
    id: 'r1',
    title: 'Poulet moutarde',
    portions: 1,
    prepMin: 5,
    cookMin: 10,
    storage: 'frigo',
    ingredients: [
      { name: "Huile d'olive", q: 1, u: 'c. à s.', group: 'Sans lactose & épicerie' },
      { name: 'Moutarde', q: 1, u: 'c. à s.', group: 'Sans lactose & épicerie' },
      { name: 'Poulet (dés)', q: 150, u: 'g', group: 'Protéines & poisson' }
    ],
    steps: [{ text: 'Cuire 10 min.', ingredients: [] }]
  });
  state.meals['0_2'] = { id: 'm1', recipeId: 'r1', portions: 1, status: 'todo' };
  const res = syncShoppingFromPlanning(state, resolveMeal, '2026-12-30T10:00:00.000Z');
  assert.equal(res.skippedPantry, 2);
  assert.equal(res.added, 1);
  assert.equal(res.shopping[0].name, 'Poulet (dés)');

  const sorted = sortShoppingItems([
    { id: '1', done: true },
    { id: '2', done: false },
    { id: '3', done: true }
  ]);
  assert.deepEqual(sorted.map((x) => x.id), ['2', '1', '3']);
});
