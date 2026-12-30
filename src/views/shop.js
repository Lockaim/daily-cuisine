import { SHOP_GROUPS } from '../constants.js';
import { findExcludedHits } from '../diet.js';
import { sortShoppingItems } from '../shopping.js';
import { esc } from '../utils.js';

export function renderShopView(state, shopMode = false) {
  const list = state.shopping || [];
  const baseOrder = Array.isArray(state.shopGroupOrder) && state.shopGroupOrder.length
    ? state.shopGroupOrder
    : SHOP_GROUPS;
  const groups = [...new Set([...baseOrder, ...list.map((i) => i.group || 'Autres')])];
  const checkedCount = list.filter((i) => i.done).length;
  const pct = list.length ? Math.round((checkedCount / list.length) * 100) : 0;
  const pantry = state.pantry || [];

  const headerHtml = shopMode
    ? `<div class="view-head shop-mode-head">
        <div style="flex:1;min-width:200px">
          <h1>Mode magasin</h1>
          <p>${checkedCount} / ${list.length} articles dans le panier (${pct} %)</p>
          <div class="track" style="margin-top:8px"><div class="fill" style="width:${pct}%"></div></div>
        </div>
        <button type="button" class="pri" data-act="shop-mode">Quitter le mode magasin</button>
      </div>`
    : `<div class="view-head">
        <div>
          <h1>Liste de courses</h1>
          <p>${checkedCount} / ${list.length} articles cochés. Vos quantités manuelles ne sont jamais écrasées.</p>
        </div>
        <button type="button" class="pri" data-act="shop-mode">Mode magasin</button>
      </div>`;

  const addBar = shopMode
    ? ''
    : `<section class="card stack">
        <div class="row grow">
          <input type="text" id="shop-name" placeholder="Ajouter un article (ex. Concombre, œufs…)" aria-label="Article">
          <input type="text" id="shop-qty" placeholder="Quantité (ex. 500 g)" aria-label="Quantité">
          <select id="shop-group" aria-label="Rayon">${groups.map((g) => `<option value="${esc(g)}">${esc(g)}</option>`).join('')}</select>
          <button type="button" class="pri" data-act="shop-add" style="flex:0 0 auto">Ajouter</button>
        </div>
        <div class="row">
          <button type="button" class="soft" data-act="shop-gen">Calculer depuis le planning</button>
          <button type="button" class="soft" data-act="shop-copy">Copier la liste</button>
          <button type="button" class="soft" data-act="shop-uncheck">Tout décocher</button>
        </div>
      </section>`;

  const pantrySection = shopMode
    ? ''
    : `<details class="card section-block pantry-drawer">
        <summary>Garde-manger — déjà en stock (${pantry.length})</summary>
        <p class="muted" style="font-size:0.84rem;margin:8px 0">Ces basiques ne sont pas re-suggérés automatiquement lors du calcul depuis le planning.</p>
        <div class="badges" style="margin-bottom:10px">
          ${pantry.map((item) => `<span class="badge ok pantry-chip">${esc(item)} <button type="button" class="chip-x" data-act="pantry-del" data-val="${esc(item)}" aria-label="Retirer ${esc(item)}">×</button></span>`).join('') || '<span class="muted">Aucun basique enregistré.</span>'}
        </div>
        <div class="row">
          <input type="text" id="pantry-input" placeholder="Ex. Riz basmati, sel, épices…" aria-label="Ajouter au garde-manger" style="flex:1">
          <button type="button" class="soft" data-act="pantry-add">Ajouter au stock</button>
        </div>
      </details>`;

  const sections = groups
    .map((group, gIdx) => {
      const items = sortShoppingItems(list.filter((i) => (i.group || 'Autres') === group));
      if (!items.length) return '';
      const controls = shopMode
        ? ''
        : `<button type="button" class="icon-btn soft order-btn" data-act="shop-group-move" data-g="${esc(group)}" data-d="-1" ${gIdx === 0 ? 'disabled' : ''} aria-label="Monter ${esc(group)}">↑</button>
           <button type="button" class="icon-btn soft order-btn" data-act="shop-group-move" data-g="${esc(group)}" data-d="1" ${gIdx === groups.length - 1 ? 'disabled' : ''} aria-label="Descendre ${esc(group)}">↓</button>`;

      return `<article class="card ${shopMode ? 'shop-mode-card' : ''}">
        <div class="card-title-row" style="margin-bottom:6px">
          <h3>${esc(group)}</h3>
          <div class="row" style="gap:4px">
            <span class="badge num">${items.filter((i) => i.done).length}/${items.length}</span>
            ${controls}
          </div>
        </div>
        ${items
          .map((item) => {
            const hits = findExcludedHits(item.name, state.diet);
            return `<div class="chk-row ${shopMode ? 'shop-big-row' : ''}">
              <label class="chk-label">
                <input type="checkbox" data-act="shop-chk" data-id="${esc(item.id)}" ${item.done ? 'checked' : ''}>
                <span class="${item.done ? 'dn' : ''}">
                  ${esc(item.name)}${item.qty ? `<span class="chk-qty">${esc(item.qty)}</span>` : ''}
                  ${item.auto && !shopMode ? '<span class="badge info" style="margin-left:6px">auto</span>' : ''}
                  ${hits.length ? '<span class="badge err" style="margin-left:6px">⚠ exclu</span>' : ''}
                </span>
              </label>
              ${shopMode ? '' : `<div class="row" style="gap:4px;flex-wrap:nowrap">
                <button type="button" class="icon-btn soft" data-act="shop-edit" data-id="${esc(item.id)}" aria-label="Modifier ${esc(item.name)}" style="width:36px;min-height:36px;font-size:0.95rem">✎</button>
                <button type="button" class="icon-btn soft" data-act="shop-del" data-id="${esc(item.id)}" aria-label="Supprimer ${esc(item.name)}" style="width:36px;min-height:36px">×</button>
              </div>`}
            </div>`;
          })
          .join('')}
      </article>`;
    })
    .filter(Boolean)
    .join('');

  return `${headerHtml}
    ${addBar}
    <div class="grid-cards section-block ${shopMode ? 'shop-mode-grid' : ''}">${sections || '<div class="card"><p class="muted">Votre liste est vide. Cliquez sur « Calculer depuis le planning ».</p></div>'}</div>
    ${pantrySection}`;
}
