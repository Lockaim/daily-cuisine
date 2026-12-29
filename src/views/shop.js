import { SHOP_GROUPS } from '../constants.js';
import { findExcludedHits } from '../diet.js';
import { esc } from '../utils.js';

export function renderShopView(state) {
  const list = state.shopping || [];
  const groups = [...new Set([...SHOP_GROUPS, ...list.map((i) => i.group || 'Autres')])];
  const checkedCount = list.filter((i) => i.done).length;

  const addBar = `<section class="card stack">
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

  const sections = groups
    .map((group) => {
      const items = list.filter((i) => (i.group || 'Autres') === group);
      if (!items.length) return '';
      return `<article class="card">
        <div class="card-title-row" style="margin-bottom:6px">
          <h3>${esc(group)}</h3>
          <span class="badge num">${items.filter((i) => i.done).length}/${items.length}</span>
        </div>
        ${items
          .map((item) => {
            const hits = findExcludedHits(item.name, state.diet);
            return `<div class="chk-row">
              <label class="chk-label">
                <input type="checkbox" data-act="shop-chk" data-id="${esc(item.id)}" ${item.done ? 'checked' : ''}>
                <span class="${item.done ? 'dn' : ''}">
                  ${esc(item.name)}${item.qty ? `<span class="chk-qty">${esc(item.qty)}</span>` : ''}
                  ${item.auto ? '<span class="badge info" style="margin-left:6px">auto</span>' : ''}
                  ${hits.length ? `<span class="badge err" style="margin-left:6px">⚠ exclu</span>` : ''}
                </span>
              </label>
              <button type="button" class="icon-btn soft" data-act="shop-del" data-id="${esc(item.id)}" aria-label="Supprimer ${esc(item.name)}" style="width:36px;min-height:36px">×</button>
            </div>`;
          })
          .join('')}
      </article>`;
    })
    .filter(Boolean)
    .join('');

  return `<div class="view-head">
      <div>
        <h1>Liste de courses</h1>
        <p>${checkedCount} / ${list.length} articles cochés. Vos quantités saisies à la main ne sont jamais écrasées.</p>
      </div>
    </div>
    ${addBar}
    <div class="grid-cards section-block">${sections || '<div class="card"><p class="muted">Votre liste est vide. Cliquez sur « Calculer depuis le planning ».</p></div>'}</div>`;
}
