import { SHOP_GROUPS } from './constants.js';
import { computeNeeds } from './nutrition.js';

function dietBlock(diet) {
  const excl = (diet?.excl || []).join(', ') || 'aucune exclusion';
  const white = (diet?.white || []).join(', ') || 'aucune exception';
  return [
    `Contraintes alimentaires STRICTES :`,
    `- Ingrédients interdits : ${excl}.`,
    `- Exceptions autorisées (liste blanche) : ${white}.`
  ].join('\n');
}

function nutritionBlock(profile) {
  const n = computeNeeds(profile);
  if (!n) return 'Objectifs nutritionnels : non renseignés.';
  const lines = [
    `Objectifs journaliers calculés :`,
    `- Énergie cible : ${Math.round(n.target)} kcal/jour (BMR ${Math.round(n.bmr)} kcal, TDEE ${Math.round(n.tdee)} kcal)`,
    `- Protéines : ${Math.round(n.p)} g (${n.proteinPerKg} g/kg)`,
    `- Glucides : ${Math.round(n.c)} g`,
    `- Lipides : ${Math.round(n.f)} g`,
    `- Fibres : ${Math.round(n.fiber)} g | Eau : ${n.waterL.toFixed(1)} L`
  ];
  if (n.sex === 'f' && n.cyclePhase !== 'none') {
    lines.push(`- Ajustement cycle (${n.cyclePhase}) : ${n.cycleTip}`);
  }
  return lines.join('\n');
}

export function buildRecipePrompt(state) {
  return [
    `Convertis la recette ci-dessous au format JSON unifié Daily Cuisine.`,
    ``,
    dietBlock(state?.diet),
    ``,
    `Réponds UNIQUEMENT avec un bloc JSON valide, sans texte avant ni après :`,
    `{`,
    `  "recipes": [`,
    `    {`,
    `      "title": "Poulet crème de soja et champignons",`,
    `      "portions": 4,`,
    `      "prepMin": 15,`,
    `      "cookMin": 20,`,
    `      "storage": "frigo",`,
    `      "prepNote": "Se conserve 3 jours au frigo ou se congèle.",`,
    `      "nutritionPerPortion": { "kcal": 580, "p": 46, "c": 55, "f": 18 },`,
    `      "ingredients": [`,
    `        { "name": "Blancs de poulet", "q": 600, "u": "g", "group": "Protéines & poisson" },`,
    `        { "name": "Crème de soja", "q": 25, "u": "cl", "group": "Sans lactose & épicerie" }`,
    `      ],`,
    `      "steps": [`,
    `        { "text": "Dorez le poulet 6 min à feu vif.", "ingredients": ["Blancs de poulet"] },`,
    `        { "text": "Ajoutez la crème de soja et laissez mijoter 10 min.", "ingredients": ["Crème de soja"] }`,
    `      ]`,
    `    }`,
    `  ]`,
    `}`,
    ``,
    `Règles :`,
    `- "storage" vaut exactement : frigo, congelo, placard ou minute.`,
    `- "prepMin" et "cookMin" sont des entiers en minutes.`,
    `- "q" est un nombre (0.5 et non "1/2"), "u" est l'unité ("" pour un élément compté).`,
    `- "group" vaut exactement : ${SHOP_GROUPS.slice(0, 5).join(', ')}.`,
    `- Vérifie que kcal ≈ 4*p + 4*c + 9*f (écart < 3 %).`,
    `- Chaque nom dans "steps[].ingredients" correspond exactement à un nom de "ingredients".`,
    `- Écris chaque durée avec un seul nombre et une unité ("10 min", "90 min") pour les minuteurs auto.`,
    `- Remplace tout ingrédient interdit par une alternative de la liste blanche si nécessaire.`,
    ``,
    `Recette :`
  ].join('\n');
}

export function buildWeekPrompt(state) {
  const slotLabels = (state?.slots || []).map((s) => `${s.id} (${s.time} ${s.label})`).join(', ');
  return [
    `Tu es mon assistant de nutrition et de planification de repas. Propose un planning hebdomadaire équilibré riche en protéines, pensé pour du batch cooking.`,
    ``,
    nutritionBlock(state?.profile),
    ``,
    dietBlock(state?.diet),
    ``,
    `Créneaux disponibles : ${slotLabels}.`,
    ``,
    `Réponds UNIQUEMENT avec un bloc JSON valide, sans texte avant ni après :`,
    `{`,
    `  "recipes": [`,
    `    {`,
    `      "id": "poulet-champi",`,
    `      "title": "Poulet crème de soja et champignons + riz",`,
    `      "portions": 4,`,
    `      "prepMin": 15,`,
    `      "cookMin": 20,`,
    `      "storage": "frigo",`,
    `      "prepNote": "Batch du dimanche.",`,
    `      "nutritionPerPortion": { "kcal": 620, "p": 48, "c": 65, "f": 17 },`,
    `      "ingredients": [`,
    `        { "name": "Blancs de poulet", "q": 600, "u": "g", "group": "Protéines & poisson" },`,
    `        { "name": "Riz basmati", "q": 300, "u": "g", "group": "Féculents & légumes" }`,
    `      ],`,
    `      "steps": [`,
    `        { "text": "Faites cuire le riz 11 min dans l'eau bouillante.", "ingredients": ["Riz basmati"] },`,
    `        { "text": "Dorez le poulet 6 min à la poêle.", "ingredients": ["Blancs de poulet"] }`,
    `      ]`,
    `    }`,
    `  ],`,
    `  "week": [`,
    `    { "day": "Lundi", "slot": "midi", "recipeId": "poulet-champi", "portions": 1, "storage": "frigo" }`,
    `  ]`,
    `}`,
    ``,
    `Règles :`,
    `- "day" vaut : Lundi, Mardi, Mercredi, Jeudi, Vendredi, Samedi ou Dimanche.`,
    `- "slot" vaut l'un des identifiants de créneau ci-dessus.`,
    `- "storage" vaut exactement : frigo, congelo, placard ou minute.`,
    `- Respecte au mieux l'objectif calorique et les protéines par jour (4*p + 4*c + 9*f ≈ kcal).`,
    `- Chaque durée est écrite avec un nombre simple ("10 min") pour les minuteurs automatiques.`,
    `- Zéro ingrédient interdit.`
  ].join('\n');
}
