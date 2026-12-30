import { DAYS, STORAGE_LABELS } from '../constants.js';
import { checkRecipeAllergens } from '../diet.js';
import { esc, norm } from '../utils.js';

export function renderRecipeCards(state, filters = {}, armedDeleteId = null) {
  const query = norm(filters.query || '').trim();
  const storageFilter = filters.storage || 'all';
  const allRecipes = Object.values(state.recipes || {}).sort((a, b) =>
    String(a.title).localeCompare(String(b.title), 'fr')
  );

  const filtered = allRecipes.filter((r) => {
    if (storageFilter !== 'all' && r.storage !== storageFilter) return false;
    if (!query) return true;
    const hay = norm(
      `${r.title} ${(r.ingredients || []).map((i) => i.name).join(' ')}`
    );
    return hay.includes(query);
  });

  const dayOpts = DAYS.map((d, i) => `<option value="${i}">${esc(d)}</option>`).join('');
  const slotOpts = (state.slots || [])
    .map((s, i) => `<option value="${i}">${esc(s.label)}</option>`)
    .join('');

  return filtered.length
    ? filtered
        .map((r) => {
          const hits = checkRecipeAllergens(r, state.diet);
          const totalMin = (Number(r.prepMin) || 0) + (Number(r.cookMin) || 0);
          const isArmed = armedDeleteId === r.id;
          return `<article class="card recipe-card">
            <div class="recipe-card-body">
              <div class="card-title-row">
                <h3>${esc(r.title)}</h3>
                <span class="badge">${esc(STORAGE_LABELS[r.storage] || r.storage)}</span>
              </div>
              <div class="badges">
                <span class="badge num">${totalMin} min</span>
                <span class="badge num">${r.portions} portion(s)</span>
                <span class="badge num">${(r.steps || []).length} étape(s)</span>
                ${r.nutritionPerPortion ? `<span class="badge ok num">${r.nutritionPerPortion.kcal} kcal · ${Math.round(r.nutritionPerPortion.p)}g P</span>` : ''}
                ${hits.length ? `<span class="badge err">⚠ Exclu : ${esc(hits.join(', '))}</span>` : ''}
              </div>
              <p class="muted" style="font-size:0.86rem">${esc((r.ingredients || []).map((i) => i.name).join(', '))}</p>
            </div>
            <div class="row">
              <button type="button" class="pri" data-act="cook-recipe" data-id="${esc(r.id)}" style="flex:1">Cuisiner</button>
              ${hits.length ? `<button type="button" class="warn-btn" data-act="adapt-recipe" data-id="${esc(r.id)}">Adapter</button>` : ''}
              <button type="button" class="soft" data-act="edit-recipe" data-id="${esc(r.id)}">Éditer</button>
              <button type="button" class="${isArmed ? 'danger' : 'soft'}" data-act="del-recipe" data-id="${esc(r.id)}">${isArmed ? 'Confirmer ?' : 'Supprimer'}</button>
            </div>
            <div class="recipe-plan-row">
              <select id="plan-d-${esc(r.id)}" aria-label="Jour">${dayOpts}</select>
              <select id="plan-s-${esc(r.id)}" aria-label="Créneau">${slotOpts}</select>
              <button type="button" class="soft" data-act="plan-recipe" data-id="${esc(r.id)}">Planifier</button>
            </div>
          </article>`;
        })
        .join('')
    : `<div class="card"><p class="muted">Aucune recette ne correspond à votre filtre.</p></div>`;
}

export function renderRecipesView(state, filters = {}, armedDeleteId = null, armedBatchDeleteIdx = null) {
  const storageFilter = filters.storage || 'all';
  const allRecipes = Object.values(state.recipes || {});

  const filterChips = [
    ['all', 'Toutes'],
    ['frigo', 'Frigo'],
    ['congelo', 'Congélo'],
    ['minute', 'Minute'],
    ['placard', 'Placard']
  ]
    .map(
      ([val, label]) =>
        `<button type="button" data-act="recipe-storage" data-val="${val}" class="${storageFilter === val ? 'on' : ''}">${esc(label)}</button>`
    )
    .join('');

  const cardsHtml = renderRecipeCards(state, filters, armedDeleteId);

  const batchHtml = (state.prepSessions || [])
    .map((session, sIdx) => {
      const linkedCount = (session.linkedKeys || []).length;
      const doneCount = (session.steps || []).filter((s) => s.done).length;
      const totalSteps = (session.steps || []).length;
      const isArmed = armedBatchDeleteIdx === sIdx;
      return `<article class="card stack">
        <div class="card-title-row">
          <div>
            <h3>${esc(session.title)}</h3>
            <p class="muted" style="font-size:0.84rem">${doneCount}/${totalSteps} étapes cochées${linkedCount ? ` · ${linkedCount} repas liés` : ''}</p>
          </div>
          <div class="row" style="gap:6px">
            <button type="button" class="pri" data-act="cook-batch" data-idx="${sIdx}">Lancer en live</button>
            <button type="button" class="soft" data-act="edit-batch" data-idx="${sIdx}">Éditer</button>
            <button type="button" class="${isArmed ? 'danger' : 'soft'}" data-act="del-batch" data-idx="${sIdx}">${isArmed ? 'Confirmer ?' : 'Supprimer'}</button>
          </div>
        </div>
        <div>
          ${(session.steps || [])
            .map(
              (st, stepIdx) => `<div class="chk-row">
                <label class="chk-label">
                  <input type="checkbox" data-act="batch-chk" data-session="${sIdx}" data-step="${stepIdx}" ${st.done ? 'checked' : ''}>
                  <span class="${st.done ? 'dn' : ''}">${esc(st.text)}</span>
                </label>
              </div>`
            )
            .join('')}
        </div>
      </article>`;
    })
    .join('');

  return `<div class="view-head">
      <div>
        <h1>Recettes & Batch-Prep</h1>
        <p>${allRecipes.length} recettes structurées compatibles avec le mode cuisine pas à pas et le calcul exact des courses.</p>
      </div>
      <div class="row">
        <button type="button" class="soft" data-act="open-import">Importer JSON / Gemini</button>
        <button type="button" class="pri" data-act="new-recipe">+ Nouvelle recette</button>
      </div>
    </div>

    <div class="filter-bar">
      <input type="search" id="recipe-search" placeholder="Rechercher un titre ou un ingrédient…" value="${esc(filters.query || '')}" aria-label="Rechercher une recette">
      <div class="chips" role="group" aria-label="Filtrer par conservation">${filterChips}</div>
    </div>

    <div class="grid-cards" id="recipes-grid">${cardsHtml}</div>

    <section class="section-block">
      <div class="card-title-row" style="margin-bottom:10px">
        <h2>Sessions de batch-prep</h2>
        <button type="button" class="soft" data-act="new-batch">+ Nouveau batch</button>
      </div>
      <div class="grid-cards">${batchHtml || '<div class="card"><p class="muted">Aucune session de batch-prep configurée.</p></div>'}</div>
    </section>`;
}
