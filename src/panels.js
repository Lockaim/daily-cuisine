import {
  DAYS,
  GIST_FILE,
  STATUS_LABELS,
  STATUS_ORDER,
  STORAGE_LABELS,
  VALID_STORAGES
} from './constants.js';
import { findExcludedHits } from './diet.js';
import { buildRecipePrompt, buildWeekPrompt } from './prompts.js';
import {
  formatIngredientLine,
  normalizeIngredient,
  resolveMeal,
  sanitizeNutrition,
  validateRecipe
} from './recipes.js';
import { esc, slugify, uid } from './utils.js';

export function openMealPanel(state, key) {
  const panel = document.getElementById('panel');
  if (!panel) return;
  const [dayStr, slotStr] = key.split('_');
  const d = Number(dayStr);
  const s = Number(slotStr);
  const slot = state.slots?.[s];
  const raw = state.meals?.[key] || {};
  const meal = resolveMeal(state, key) || {
    recipeId: null,
    title: '',
    portions: 1,
    ingredients: [],
    prepNote: '',
    storage: 'minute',
    status: 'todo',
    prepTimeMin: 0,
    datePrep: '',
    nutrition: null
  };

  const recipesList = Object.values(state.recipes || {}).sort((a, b) =>
    a.title.localeCompare(b.title, 'fr')
  );

  const recipeOpts = `<option value="">— Repas libre (sans recette liée) —</option>${recipesList
    .map((r) => `<option value="${esc(r.id)}" ${meal.recipeId === r.id ? 'selected' : ''}>${esc(r.title)}</option>`)
    .join('')}`;

  const storageOpts = VALID_STORAGES.map(
    (v) => `<option value="${v}" ${meal.storage === v ? 'selected' : ''}>${esc(STORAGE_LABELS[v])}</option>`
  ).join('');

  const statusOpts = STATUS_ORDER.map(
    (v) => `<option value="${v}" ${meal.status === v ? 'selected' : ''}>${esc(STATUS_LABELS[v])}</option>`
  ).join('');

  const ingLines = (meal.ingredients || []).map(formatIngredientLine).join('\n');
  const nut = raw.nutrition || meal.nutrition || {};
  const linked = Boolean(meal.recipeId && state.recipes?.[meal.recipeId]);

  panel.hidden = false;
  panel.innerHTML = `<div class="panel-head">
      <div>
        <h2>${esc(DAYS[d] || '')} · ${esc(slot?.time || '')}</h2>
        <p class="muted" style="font-size:0.84rem">${esc(slot?.label || '')}</p>
      </div>
      <button type="button" class="icon-btn soft" data-act="close-panel" aria-label="Fermer">✕</button>
    </div>

    <div id="panel-alert"></div>

    <label class="field">Recette liée
      <select id="mf-recipe">${recipeOpts}</select>
    </label>

    <label class="field">Titre affiché (optionnel si lié)
      <input type="text" id="mf-title" value="${esc(linked ? (raw.title || '') : meal.title)}" placeholder="${esc(linked ? meal.recipe.title : 'Nom du repas')}">
    </label>

    <div class="two-col">
      <label class="field">Portions
        <input type="number" id="mf-portions" min="0.5" max="20" step="0.5" value="${esc(meal.portions || 1)}">
      </label>
      <label class="field">Stockage
        <select id="mf-storage">${storageOpts}</select>
      </label>
    </div>

    <div class="two-col">
      <label class="field">Statut
        <select id="mf-status">${statusOpts}</select>
      </label>
      <label class="field">Date de prépa
        <input type="date" id="mf-dateprep" value="${esc(meal.datePrep || '')}">
      </label>
    </div>

    <label class="field">Note de préparation / réchauffage
      <textarea id="mf-note" rows="2">${esc(meal.prepNote || '')}</textarea>
    </label>

    <div id="mf-free-block" ${linked ? 'hidden' : ''}>
      <label class="field">Ingrédients (un par ligne, repas libre)
        <textarea id="mf-ings" rows="5">${esc(ingLines)}</textarea>
      </label>
      <div class="four-col" style="margin-top:8px">
        <label class="field">kcal<input type="number" id="mf-kcal" min="0" value="${esc(nut.kcal ?? '')}"></label>
        <label class="field">Prot.<input type="number" id="mf-p" min="0" step="0.1" value="${esc(nut.p ?? '')}"></label>
        <label class="field">Gluc.<input type="number" id="mf-c" min="0" step="0.1" value="${esc(nut.c ?? '')}"></label>
        <label class="field">Lip.<input type="number" id="mf-f" min="0" step="0.1" value="${esc(nut.f ?? '')}"></label>
      </div>
    </div>

    <div class="row">
      <button type="button" class="pri" data-act="save-meal" style="flex:1">Enregistrer</button>
      ${linked ? `<button type="button" class="soft" data-act="cook-meal" data-k="${esc(key)}">Cuisiner</button>` : ''}
    </div>

    <div class="row">
      <button type="button" class="soft" data-act="save-as-recipe" style="flex:1">Enregistrer comme recette</button>
      <button type="button" class="danger" data-act="clear-meal">Vider</button>
    </div>

    <div>
      <div class="muted" style="font-size:0.82rem;margin-bottom:6px">Copier ce créneau vers un autre jour</div>
      <div class="days-copy">
        ${DAYS.map((n, j) => `<button type="button" class="soft" data-act="dup-meal" data-d="${j}" title="${esc(n)}">${esc(n.slice(0, 2))}</button>`).join('')}
      </div>
    </div>`;

  updateMealPanelAlert(state);
}

export function closeMealPanel() {
  const panel = document.getElementById('panel');
  if (panel) panel.hidden = true;
}

export function updateMealPanelAlert(state) {
  const el = document.getElementById('panel-alert');
  if (!el) return;
  const recipeId = document.getElementById('mf-recipe')?.value || '';
  const title = document.getElementById('mf-title')?.value || '';
  const ingText = recipeId && state.recipes?.[recipeId]
    ? (state.recipes[recipeId].ingredients || []).map((i) => i.name).join('\n')
    : (document.getElementById('mf-ings')?.value || '');
  const hits = findExcludedHits(`${title}\n${ingText}`, state.diet);
  el.innerHTML = hits.length
    ? `<div class="alert err">⚠ Ingrédient exclu détecté : ${esc(hits.join(', '))}</div>`
    : '';
}

export function readMealForm(existingId = null) {
  const recipeId = document.getElementById('mf-recipe')?.value || '';
  const title = document.getElementById('mf-title')?.value.trim() || '';
  const portions = Math.max(0.5, Number(document.getElementById('mf-portions')?.value) || 1);
  const storage = document.getElementById('mf-storage')?.value || 'minute';
  const status = document.getElementById('mf-status')?.value || 'todo';
  const datePrep = document.getElementById('mf-dateprep')?.value || null;
  const prepNote = document.getElementById('mf-note')?.value.trim() || '';

  if (recipeId) {
    return {
      id: existingId || uid(),
      recipeId,
      ...(title ? { title } : {}),
      portions,
      storage,
      status,
      datePrep,
      prepNote
    };
  }

  const ingredients = (document.getElementById('mf-ings')?.value || '')
    .split('\n')
    .map(normalizeIngredient)
    .filter(Boolean);
  const nutrition = sanitizeNutrition({
    kcal: Number(document.getElementById('mf-kcal')?.value),
    p: Number(document.getElementById('mf-p')?.value),
    c: Number(document.getElementById('mf-c')?.value),
    f: Number(document.getElementById('mf-f')?.value)
  });

  return {
    id: existingId || uid(),
    recipeId: null,
    title: title || 'Repas libre',
    portions,
    storage,
    status,
    datePrep,
    prepNote,
    ingredients,
    nutrition
  };
}

export function openRecipeDialog(state, recipeId = null) {
  const dlg = document.getElementById('dlg');
  if (!dlg) return;
  const existing = recipeId ? state.recipes?.[recipeId] : null;
  const r = existing || {
    id: '',
    title: '',
    portions: 2,
    prepMin: 10,
    cookMin: 15,
    storage: 'frigo',
    prepNote: '',
    nutritionPerPortion: null,
    ingredients: [{ name: '', q: null, u: '', group: '' }],
    steps: [{ text: '', ingredients: [] }]
  };

  const nut = r.nutritionPerPortion || {};
  const ingText = (r.ingredients || [])
    .filter((i) => i.name)
    .map(formatIngredientLine)
    .join('\n');
  const stepText = (r.steps || [])
    .map((s) => s.text)
    .filter(Boolean)
    .join('\n');

  dlg.innerHTML = `<div class="dlg-head">
      <h2>${existing ? 'Modifier la recette' : 'Nouvelle recette'}</h2>
      <button type="button" class="icon-btn soft" data-act="close-dlg" aria-label="Fermer">✕</button>
    </div>
    <div id="rf-alert"></div>
    <div class="dlg-section">
      <input type="hidden" id="rf-id" value="${esc(r.id || '')}">
      <label class="field">Titre
        <input type="text" id="rf-title" value="${esc(r.title)}" placeholder="Ex. Poulet citron & riz basmati">
      </label>
      <div class="four-col">
        <label class="field">Portions<input type="number" id="rf-portions" min="1" value="${esc(r.portions)}"></label>
        <label class="field">Prépa (min)<input type="number" id="rf-prep" min="0" value="${esc(r.prepMin)}"></label>
        <label class="field">Cuisson (min)<input type="number" id="rf-cook" min="0" value="${esc(r.cookMin)}"></label>
        <label class="field">Stockage
          <select id="rf-storage">
            ${VALID_STORAGES.map((s) => `<option value="${s}" ${r.storage === s ? 'selected' : ''}>${esc(STORAGE_LABELS[s])}</option>`).join('')}
          </select>
        </label>
      </div>
      <label class="field">Note de préparation / conservation
        <input type="text" id="rf-note" value="${esc(r.prepNote || '')}" placeholder="Ex. Se conserve 3 jours au frigo">
      </label>
      <label class="field">Ingrédients (un par ligne, ex. « 150 g poulet (dés) »)
        <textarea id="rf-ings" rows="5">${esc(ingText)}</textarea>
      </label>
      <label class="field">Étapes (une par ligne — toute durée type « 10 min » crée un minuteur)
        <textarea id="rf-steps" rows="5">${esc(stepText)}</textarea>
      </label>
      <div class="four-col">
        <label class="field">kcal / port.<input type="number" id="rf-kcal" min="0" value="${esc(nut.kcal ?? '')}"></label>
        <label class="field">Prot. (g)<input type="number" id="rf-p" min="0" step="0.1" value="${esc(nut.p ?? '')}"></label>
        <label class="field">Gluc. (g)<input type="number" id="rf-c" min="0" step="0.1" value="${esc(nut.c ?? '')}"></label>
        <label class="field">Lip. (g)<input type="number" id="rf-f" min="0" step="0.1" value="${esc(nut.f ?? '')}"></label>
      </div>
      <div class="row">
        <button type="button" class="pri" data-act="save-recipe" style="flex:1">Enregistrer la recette</button>
        <button type="button" class="soft" data-act="close-dlg">Annuler</button>
      </div>
    </div>`;

  updateRecipeDialogAlert(state);
  dlg.showModal();
}

export function updateRecipeDialogAlert(state) {
  const el = document.getElementById('rf-alert');
  if (!el) return;
  const title = document.getElementById('rf-title')?.value || '';
  const ings = document.getElementById('rf-ings')?.value || '';
  const hits = findExcludedHits(`${title}\n${ings}`, state.diet);
  el.innerHTML = hits.length
    ? `<div class="alert err" style="margin-bottom:10px">⚠ Ingrédient exclu détecté : ${esc(hits.join(', '))}</div>`
    : '';
}

export function readRecipeDialogForm() {
  const rawId = document.getElementById('rf-id')?.value.trim();
  const title = document.getElementById('rf-title')?.value.trim();
  const portions = Number(document.getElementById('rf-portions')?.value) || 1;
  const prepMin = Number(document.getElementById('rf-prep')?.value) || 0;
  const cookMin = Number(document.getElementById('rf-cook')?.value) || 0;
  const storage = document.getElementById('rf-storage')?.value || 'minute';
  const prepNote = document.getElementById('rf-note')?.value.trim() || '';
  const ingredients = (document.getElementById('rf-ings')?.value || '')
    .split('\n')
    .map(normalizeIngredient)
    .filter(Boolean);
  const steps = (document.getElementById('rf-steps')?.value || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((text) => ({ text, ingredients: [] }));
  const nutritionPerPortion = sanitizeNutrition({
    kcal: Number(document.getElementById('rf-kcal')?.value),
    p: Number(document.getElementById('rf-p')?.value),
    c: Number(document.getElementById('rf-c')?.value),
    f: Number(document.getElementById('rf-f')?.value)
  });

  return validateRecipe({
    id: rawId || slugify(title),
    title,
    portions,
    prepMin,
    cookMin,
    storage,
    prepNote,
    ingredients,
    steps,
    nutritionPerPortion,
    updatedAt: new Date().toISOString()
  });
}

export function openImportDialog(state) {
  const dlg = document.getElementById('dlg');
  if (!dlg) return;
  dlg.innerHTML = `<div class="dlg-head">
      <h2>Importer JSON / Gemini</h2>
      <button type="button" class="icon-btn soft" data-act="close-dlg" aria-label="Fermer">✕</button>
    </div>
    <div class="dlg-section">
      <p class="muted" style="font-size:0.88rem">Copiez un prompt pré-rempli avec vos besoins actuels et votre garde-fou alimentaire, collez la réponse JSON de Gemini ci-dessous. Les formats <strong>Daily</strong> et <strong>CookLive</strong> sont aussi acceptés.</p>
      <div class="row">
        <button type="button" class="soft" data-act="copy-prompt-recipe" style="flex:1">Copier prompt Recette</button>
        <button type="button" class="soft" data-act="copy-prompt-week" style="flex:1">Copier prompt Semaine</button>
      </div>
      <label class="field">JSON à importer
        <textarea id="imp-json" rows="9" spellcheck="false" placeholder='{"recipes": [...], "week": [...]}'></textarea>
      </label>
      <div class="row">
        <button type="button" class="pri" data-act="run-import" style="flex:1">Importer</button>
        <button type="button" class="soft" data-act="close-dlg">Fermer</button>
      </div>
      <div id="imp-msg" role="status" class="muted" style="font-size:0.86rem"></div>
    </div>`;
  dlg.showModal();
  // Pré-remplissage possible via helpers exportés
  void buildRecipePrompt;
  void buildWeekPrompt;
  void state;
}

export function openSettingsDialog(state, cloudCfg) {
  const dlg = document.getElementById('dlg');
  if (!dlg) return;
  const excl = (state.diet?.excl || []).join(', ');
  const white = (state.diet?.white || []).join(', ');

  dlg.innerHTML = `<div class="dlg-head">
      <h2>Paramètres</h2>
      <button type="button" class="icon-btn soft" data-act="close-dlg" aria-label="Fermer">✕</button>
    </div>

    <div class="dlg-section">
      <h3>Créneaux horaires</h3>
      ${(state.slots || [])
        .map(
          (s, i) => `<div class="slot-row">
            <input type="time" id="st-time-${i}" value="${esc(s.time)}" aria-label="Heure créneau ${i + 1}">
            <input type="text" id="st-label-${i}" value="${esc(s.label)}" aria-label="Libellé créneau ${i + 1}">
          </div>`
        )
        .join('')}
    </div>

    <div class="dlg-section">
      <h3>Garde-fou alimentaire (séparés par des virgules)</h3>
      <label class="field">Ingrédients exclus
        <textarea id="set-excl" rows="3">${esc(excl)}</textarea>
      </label>
      <label class="field">Liste blanche (exceptions autorisées)
        <textarea id="set-white" rows="2">${esc(white)}</textarea>
      </label>
      <button type="button" class="pri" data-act="save-settings">Enregistrer créneaux & garde-fou</button>
    </div>

    <div class="dlg-section">
      <h3>Synchronisation GitHub Gist (${esc(GIST_FILE)})</h3>
      <p class="muted" style="font-size:0.84rem">Collez un jeton GitHub avec la seule permission <strong>Gists</strong> (lecture/écriture). Le Gist ID est optionnel : il est découvert ou créé automatiquement.</p>
      <label class="field">Jeton GitHub (stocké localement uniquement)
        <input type="password" id="set-token" value="${esc(cloudCfg.token || '')}" autocomplete="off" placeholder="ghp_... ou github_pat_...">
      </label>
      <label class="field">Gist ID (optionnel — auto-découvert si vide)
        <input type="text" id="set-gist" value="${esc(cloudCfg.gistId || '')}" autocomplete="off" placeholder="Laissez vide pour auto-détection">
      </label>
      <div class="row">
        <button type="button" class="pri" data-act="save-cloud" style="flex:1">Connecter & synchroniser</button>
        <button type="button" class="soft" data-act="logout-cloud">Déconnecter</button>
      </div>
    </div>

    <div class="dlg-section">
      <h3>Prompts Gemini & Import rapide</h3>
      <div class="row">
        <button type="button" class="soft" data-act="copy-prompt-recipe" style="flex:1">Copier prompt Recette</button>
        <button type="button" class="soft" data-act="copy-prompt-week" style="flex:1">Copier prompt Semaine</button>
        <button type="button" class="soft" data-act="open-import">Importer JSON</button>
      </div>
    </div>

    <div class="dlg-section">
      <h3>Sauvegarde & semaine</h3>
      <div class="row">
        <button type="button" class="soft" data-act="export-json">Exporter .json</button>
        <button type="button" class="soft" data-act="copy-json">Copier JSON</button>
        <label class="field" style="flex:1;margin:0">
          <span class="muted" style="font-size:0.78rem">Restaurer un fichier (unifié, Daily ou CookLive)</span>
          <input type="file" id="set-file" accept=".json,application/json">
        </label>
      </div>
      <div class="row">
        <button type="button" class="soft" data-act="new-week">Nouvelle semaine (statuts à zéro)</button>
        <button type="button" class="soft" data-act="copy-tv-link">Copier le lien TV</button>
        <button type="button" class="danger" data-act="reset-all">Réinitialiser</button>
      </div>
    </div>`;

  dlg.showModal();
}
