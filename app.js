/* Banto — главный контроллер, полупрозрачный UI, свайпы, Steam, Агент и настройки */
let state = null;
let currentTab = 'home';
let activeTypeId = 'all';
let activeSubtype = 'all';
let searchQuery = '';
let activeListId = null;
let toastTimer = null;
let editorCtx = null;

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

const ACCENTS = [
  { hex: '#8ab4f8', name: 'Небо', grad: 'linear-gradient(135deg, #9ec5fe 0%, #7aa2f7 100%)' },
  { hex: '#a5b4fc', name: 'Лаванда', grad: 'linear-gradient(135deg, #b8c2ff 0%, #8e96e8 100%)' },
  { hex: '#6ee7b7', name: 'Шалфей', grad: 'linear-gradient(135deg, #86e6c3 0%, #52b89a 100%)' },
  { hex: '#d4b886', name: 'Песок', grad: 'linear-gradient(135deg, #e0c89c 0%, #c4a46d 100%)' },
  { hex: '#e5989b', name: 'Пудра', grad: 'linear-gradient(135deg, #eab0b2 0%, #cc7e84 100%)' }
];

const PHOTO_PRESETS = {
  eco: { maxDim: 960, quality: 0.72, label: 'Экономия (960 px)' },
  balanced: { maxDim: 1280, quality: 0.82, label: 'Баланс (1280 px)' },
  high: { maxDim: 1920, quality: 0.88, label: 'Макс. OnePlus 13 (1920 px)' }
};

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function extractFirstUrl(text) {
  const m = String(text || '').match(/https?:\/\/[^\s"'<>]+/i);
  return m ? m[0] : '';
}

function showToast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2400);
}

async function persist() {
  try { await saveState(state); }
  catch (e) { console.error(e); showToast('Ошибка сохранения: проверь память'); }
}

function applyAppearance() {
  const s = state.settings;
  document.body.dataset.theme = s.theme || 'aurora';
  document.body.dataset.template = s.cardTemplate || 'glass';
  document.body.dataset.surface = s.bgSurface || 'smooth';
  document.body.classList.toggle('low-fx', !!s.lowFx);
  const blurPx = Number(s.blurPx ?? 22);
  const alpha = Number(s.glassAlpha ?? 0.065);
  document.documentElement.style.setProperty('--blur', `blur(${blurPx}px) saturate(130%)`);
  document.documentElement.style.setProperty('--glass-bg', `rgba(148, 163, 184, ${alpha})`);

  // Custom theme override (imported .json theme pack!)
  const custom = (state.customThemes || []).find((ct) => ct.id === s.theme);
  const bgEl = $('.aurora-bg');
  const o1 = $('.orb-1'); const o2 = $('.orb-2'); const o3 = $('.orb-3');
  if (custom) {
    if (bgEl && custom.bg) bgEl.style.background = custom.bg;
    if (o1 && custom.orb1) o1.style.background = `radial-gradient(circle, ${custom.orb1} 0%, transparent 70%)`;
    if (o2 && custom.orb2) o2.style.background = `radial-gradient(circle, ${custom.orb2} 0%, transparent 70%)`;
    if (o3 && custom.orb3) o3.style.background = `radial-gradient(circle, ${custom.orb3} 0%, transparent 70%)`;
    if (custom.accent) {
      document.documentElement.style.setProperty('--accent', custom.accent);
      document.documentElement.style.setProperty('--accent-grad', custom.accentGrad || custom.accent);
      document.documentElement.style.setProperty('--accent-dim', custom.accent + '2e');
    }
  } else {
    if (bgEl) bgEl.style.background = '';
    if (o1) o1.style.background = '';
    if (o2) o2.style.background = '';
    if (o3) o3.style.background = '';
  }

  const agentEnabled = s.enableAgent !== false;
  const agentNavBtn = $('.nav-btn[data-tab="agent"]');
  if (agentNavBtn) agentNavBtn.classList.toggle('hidden', !agentEnabled);
  $('#view-agent')?.classList.toggle('agent-disabled', !agentEnabled);
  const banner = $('#home-assistant-banner');
  if (banner && (!agentEnabled || s.showBanner !== true)) banner.classList.add('hidden');
  if (!agentEnabled && currentTab === 'agent') switchTab('home', true);
  else if (typeof syncPagerPosition === 'function') syncPagerPosition(true);

  if (!custom || !custom.accent) {
    const acc = ACCENTS.find((a) => a.hex === s.accent) || ACCENTS[0];
    document.documentElement.style.setProperty('--accent', acc.hex);
    document.documentElement.style.setProperty('--accent-grad', acc.grad);
    document.documentElement.style.setProperty('--accent-dim', acc.hex + '2e');
  }
}

function getType(typeId) {
  return state.types.find((t) => t.id === typeId) || state.types[0] || { id: 'none', name: 'Другое', color: '#94a3b8', limitKzt: 0, subtypes: [] };
}

function getList(listId) {
  return state.lists.find((l) => l.id === listId) || null;
}

function listTotalKzt(list, includeBought = false) {
  const rates = state.settings.ratesToKzt || DEFAULT_RATES_TO_KZT;
  return list.items.reduce((s, it) => {
    if (!includeBought && it.status === 'bought') return s;
    return s + toBaseKzt(it.price, it.currency || '₸', rates);
  }, 0);
}

function firstPhotosFromList(list, limit = 2) {
  const out = [];
  for (const it of list.items) {
    for (const p of it.photos || []) {
      if (p) out.push(p);
      if (out.length >= limit) return out;
    }
  }
  return out;
}

function dbSizeEstimate() {
  const bytes = new Blob([JSON.stringify(state)]).size;
  const photosCount = state.lists.reduce((a, l) => a + l.items.reduce((b, i) => b + (i.photos?.length || 0), 0), 0);
  const itemsCount = state.lists.reduce((a, l) => a + l.items.length, 0);
  return { kb: (bytes / 1024).toFixed(1), photosCount, itemsCount };
}

/* ==================== RENDERING ==================== */

function renderAll() {
  applyAppearance();
  renderHome();
  if (currentTab === 'items') renderAllItems();
  if (currentTab === 'steam' && typeof renderSteamView === 'function') renderSteamView();
  if (currentTab === 'budget') renderBudget();
  if (currentTab === 'agent' && state.settings.enableAgent !== false) renderAgentFeed();
  if (activeListId) renderListDetail();
}

function renderTypeChips() {
  const chips = $('#type-chips');
  let html = `<button class="chip glass ${activeTypeId === 'all' ? 'active' : ''}" data-type="all">Все</button>`;
  for (const t of state.types) {
    html += `<button class="chip glass ${activeTypeId === t.id ? 'active' : ''}" data-type="${esc(t.id)}">
      <span class="dot" style="background:${esc(t.color)};color:${esc(t.color)}"></span>${esc(t.name)}
    </button>`;
  }
  html += `<button class="chip glass chip-edit-pill" data-open-cats="1">Изм.</button>`;
  chips.innerHTML = html;
  chips.querySelectorAll('.chip[data-type]').forEach((btn) => btn.addEventListener('click', () => {
    activeTypeId = btn.dataset.type; activeSubtype = 'all'; renderHome();
  }));
  chips.querySelector('[data-open-cats]')?.addEventListener('click', openTypesManager);

  const subWrap = $('#subtype-chips-wrap');
  const subEl = $('#subtype-chips');
  if (activeTypeId === 'all') { subWrap.classList.add('hidden'); return; }
  const t = getType(activeTypeId);
  if (!t.subtypes?.length) { subWrap.classList.add('hidden'); return; }
  subWrap.classList.remove('hidden');
  let sh = `<button class="chip chip-sub glass ${activeSubtype === 'all' ? 'active' : ''}" data-sub="all">Все подтипы</button>`;
  for (const s of t.subtypes) {
    sh += `<button class="chip chip-sub glass ${activeSubtype === s ? 'active' : ''}" data-sub="${esc(s)}">${esc(s)}</button>`;
  }
  sh += `<button class="chip chip-sub glass chip-edit-pill" data-open-cats="1">Изм.</button>`;
  subEl.innerHTML = sh;
  subEl.querySelectorAll('.chip[data-sub]').forEach((btn) => btn.addEventListener('click', () => {
    activeSubtype = btn.dataset.sub; renderHome();
  }));
  subEl.querySelector('[data-open-cats]')?.addEventListener('click', openTypesManager);
}

function listMatchesFilter(list) {
  if (activeTypeId !== 'all' && list.typeId !== activeTypeId) return false;
  if (activeSubtype !== 'all' && list.subtype !== activeSubtype) return false;
  const q = searchQuery.trim().toLowerCase();
  if (!q) return true;
  if ((list.title || '').toLowerCase().includes(q) || (list.subtype || '').toLowerCase().includes(q)) return true;
  if (getType(list.typeId).name.toLowerCase().includes(q)) return true;
  return list.items.some((it) =>
    (it.title || '').toLowerCase().includes(q) ||
    (it.series || '').toLowerCase().includes(q) ||
    (it.note || '').toLowerCase().includes(q) ||
    (it.links || []).some((l) => (l.url || '').toLowerCase().includes(q) || (l.label || '').toLowerCase().includes(q))
  );
}

function renderListCard(list) {
  const t = getType(list.typeId);
  const count = list.items.length;
  const bought = list.items.filter((i) => i.status === 'bought').length;
  const snippet = list.items.slice(0, 4).map((i, idx) => `${idx + 1}. ${i.title}`).join('  ') || 'Пусто — нажми, чтобы добавить';
  const totalKzt = listTotalKzt(list, false);
  const photos = firstPhotosFromList(list, 2);

  const initial = esc(((list.title || 'С').trim()[0] || 'С').toUpperCase());
  let thumb = `<div class="list-thumb"><span class="list-thumb-empty" style="color:${esc(t.color)}">${initial}</span></div>`;
  if (photos.length === 1) thumb = `<div class="list-thumb"><img src="${photos[0]}" alt="" loading="lazy"/></div>`;
  else if (photos.length >= 2) thumb = `<div class="list-thumb grid-2"><img src="${photos[0]}" alt="" loading="lazy"/><img src="${photos[1]}" alt="" loading="lazy"/></div>`;

  const tagLabel = list.subtype ? `${t.name} · ${list.subtype}` : t.name;

  return `<article class="list-card" data-list-id="${esc(list.id)}">
    <div class="list-card-body">
      <h3 class="list-card-title">${esc(list.title || 'Без названия')}</h3>
      <p class="list-card-snippet">${esc(snippet)}</p>
      <div class="list-card-meta">
        <span>${formatDateShort(list.updatedAt)} · ${bought}/${count}</span>
        ${totalKzt > 0 ? `<span class="price-badge">≈ ${esc(formatMoney(totalKzt, '₸'))}</span>` : ''}
        <span class="folder-tag"><span class="tag-dot" style="background:${esc(t.color)}"></span>${esc(tagLabel)}</span>
      </div>
    </div>
    ${thumb}
  </article>`;
}

function renderHome() {
  renderTypeChips();
  const banner = $('#home-assistant-banner');
  if (state.settings.enableAgent === false || state.settings.showBanner !== true) {
    banner.classList.add('hidden');
  } else {
    banner.classList.remove('hidden');
    const info = agentStatusBannerText(state);
    banner.innerHTML = `<div class="ab-left"><div class="ab-spark">•</div><div class="ab-text">${info.text}</div></div><span class="ab-cta">Открыть ›</span>`;
    banner.onclick = () => {
      switchTab('agent');
      runAgentQuery(info.query, null, false);
    };
  }

  const vaultOn = state.settings.enableVault !== false;
  const archivedLists = state.lists.filter((l) => l.archived);
  const visibleLists = vaultOn ? state.lists.filter((l) => !l.archived) : state.lists;

  const totalItems = visibleLists.reduce((a, l) => a + l.items.length, 0);
  const totalKzt = agentCollectUnbought(state).reduce((s, x) => s + x.kzt, 0);
  $('#home-subtitle').textContent = `${visibleLists.length} списков · ${totalItems} поз. · ≈ ${formatMoney(totalKzt, '₸')}`;

  const filtered = visibleLists.filter(listMatchesFilter).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const pinned = filtered.filter((l) => l.pinned);
  const regular = filtered.filter((l) => !l.pinned);
  const container = $('#lists-container');

  let vaultHtml = '';
  if (vaultOn && archivedLists.length) {
    vaultHtml = `<button type="button" class="menu-item glass" id="btn-home-vault" style="margin-top:12px"><span>Banto Vault · в архиве: ${archivedLists.length}</span><span>›</span></button>`;
  }

  if (!filtered.length) {
    container.innerHTML = `<div class="empty-state"><h3>Пока пусто</h3><p>Нажми кнопку «+» справа внизу, чтобы создать первую подборку.</p></div>${vaultHtml}`;
    $('#btn-home-vault')?.addEventListener('click', openVaultModal);
    return;
  }
  let html = '';
  if (pinned.length) {
    html += `<div class="section-label"><span>Закреплённые</span><span>${pinned.length}</span></div>`;
    html += `<div class="list-group glass">${pinned.map(renderListCard).join('')}</div>`;
  }
  if (regular.length) {
    if (pinned.length) html += `<div class="section-label"><span>Остальные</span><span>${regular.length}</span></div>`;
    html += `<div class="list-group glass">${regular.map(renderListCard).join('')}</div>`;
  }
  container.innerHTML = html + vaultHtml;
  container.querySelectorAll('.list-card').forEach((card) => card.addEventListener('click', () => openList(card.dataset.listId)));
  $('#btn-home-vault')?.addEventListener('click', openVaultModal);
}

function renderPhotoBlock(photos, title) {
  if (!photos?.length) {
    return `<div class="photo-single" data-edit-trigger="1"><img src="${createPlaceholderSvg(title)}" alt="${esc(title)}"/></div>`;
  }
  if (photos.length === 1) {
    return `<div class="photo-single" data-zoom-src="${photos[0]}" data-zoom-cap="${esc(title)}"><img src="${photos[0]}" alt="${esc(title)}" loading="lazy"/></div>`;
  }
  const show = photos.slice(0, 4);
  return `<div class="photo-grid count-${show.length}">
    ${show.map((src, i) => `<div class="photo-cell" data-zoom-src="${src}" data-zoom-cap="${esc(title)} (${i + 1})">
      <img src="${src}" alt="${esc(title)}" loading="lazy"/><span class="photo-idx">${i + 1}</span>
    </div>`).join('')}
  </div>`;
}

function renderLinksBlock(links) {
  const valid = (links || []).filter((l) => (l.url || '').trim() || (l.label || '').trim());
  if (!valid.length) return '';
  return `<div class="links-stack">
    ${valid.map((l, idx) => {
      const rawUrl = (l.url || '').trim();
      const href = rawUrl ? normalizeUrl(rawUrl) : '';
      const st = detectStore(href);
      const displayLabel = l.label ? `${idx + 1}. ${l.label}` : (href ? st.label : `${idx + 1}. Без ссылки`);
      return `<div class="link-pill" data-open-url="${esc(href)}">
        <div class="link-pill-info">
          <div class="link-pill-label"><span class="store-tag ${st.cls}">${esc(st.label)}</span><span>${esc(displayLabel)}</span></div>
          <div class="link-pill-url">${esc(rawUrl || 'Нажми карандаш, чтобы вставить ссылку')}</div>
        </div>
        ${href ? `<div class="link-pill-actions">
          <button class="link-action-btn copy-btn" data-copy-url="${esc(href)}" title="Копировать">
            <svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 012-2h9"/></svg>
          </button>
          <a class="link-action-btn" href="${esc(href)}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()" title="Открыть">
            <svg viewBox="0 0 24 24"><path d="M10 13a5 5 0 007.07 0l2.83-2.83a5 5 0 00-7.07-7.07L11 4.93"/><path d="M14 11a5 5 0 00-7.07 0L4.1 13.83a5 5 0 007.07 7.07L13 19.07"/></svg>
          </a>
        </div>` : ''}
      </div>`;
    }).join('')}
  </div>`;
}

function renderListDetail() {
  const list = getList(activeListId);
  if (!list) { closeList(); return; }
  const t = getType(list.typeId);
  const rates = state.settings.ratesToKzt || DEFAULT_RATES_TO_KZT;
  $('#detail-title-input').value = list.title || '';
  $('#btn-detail-pin').classList.toggle('active', !!list.pinned);
  $('#btn-toggle-bought').classList.toggle('active', !!state.settings.hideBoughtInLists);

  const totalKzt = listTotalKzt(list, false);
  const boughtCount = list.items.filter((i) => i.status === 'bought').length;
  $('#detail-meta').innerHTML = `
    <span>${formatDateShort(list.updatedAt)}</span><span>·</span>
    <span>${boughtCount}/${list.items.length} ✓</span>
    ${totalKzt > 0 ? `<span>·</span><span class="price-badge">Осталось ≈ ${esc(formatMoney(totalKzt, '₸'))}</span>` : ''}
    <button id="btn-change-list-type"><span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:${esc(t.color)};margin-right:4px"></span>${esc(t.name)}${list.subtype ? ' / ' + esc(list.subtype) : ''}</button>
  `;
  $('#btn-change-list-type')?.addEventListener('click', () => openListSettingsModal(list));

  const items = state.settings.hideBoughtInLists ? list.items.filter((i) => i.status !== 'bought') : list.items;
  const container = $('#detail-items-container');
  if (!items.length) {
    container.innerHTML = `<div class="empty-state"><div class="empty-emoji">📸</div><h3>Список пуст</h3><p>Нажми <b>«Фото»</b>, <b>«Сет»</b> или <b>«+»</b>, чтобы добавить товары.</p></div>`;
    return;
  }

  container.innerHTML = items.map((it, idx) => {
    const isBought = it.status === 'bought';
    const cur = it.currency || '₸';
    const p = Number(it.price) || 0;
    const convKzt = cur !== '₸' && p > 0 ? toBaseKzt(p, cur, rates) : 0;
    const badges = [];
    if (it.series) badges.push(`<span class="series-badge">${esc(it.series)}</span>`);
    if (it.isCombo) badges.push(`<span class="combo-badge">Сет (${(it.photos || []).length})</span>`);
    if (it.status === 'saving') badges.push(`<span class="prio-badge prio-saving">Коплю</span>`);
    if (it.priority === 'high' && !isBought) badges.push(`<span class="prio-badge prio-high">Важно</span>`);

    return `<div class="item-block ${it.isCombo ? 'combo-block' : ''} ${isBought ? 'bought' : ''}" data-item-id="${esc(it.id)}">
      <div class="item-header">
        <button class="check-circle ${isBought ? 'checked' : ''}" data-toggle-id="${esc(it.id)}">
          ${isBought ? `<svg viewBox="0 0 24 24"><path d="M5 13l4.5 4.5L19 7"/></svg>` : ''}
        </button>
        <div class="item-head-main" data-edit-id="${esc(it.id)}">
          <div class="item-num-row">
            <span class="item-title-text">${idx + 1}. ${esc(it.title || 'Без названия')}</span>
            ${p > 0 ? `<div class="item-price-stack"><span class="item-price-text">${esc(formatMoney(p, cur))}</span>${convKzt > 0 ? `<span class="item-price-conv">≈ ${esc(formatMoney(convKzt, '₸'))}</span>` : ''}</div>` : ''}
          </div>
          ${badges.length ? `<div class="item-subline">${badges.join('')}</div>` : ''}
          ${it.note ? `<div class="item-note-text">${esc(it.note)}</div>` : ''}
        </div>
        <button class="item-edit-btn" data-edit-id="${esc(it.id)}">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/></svg>
        </button>
      </div>
      ${renderPhotoBlock(it.photos, it.title)}
      ${renderLinksBlock(it.links)}
    </div>`;
  }).join('');

  container.querySelectorAll('[data-toggle-id]').forEach((b) => b.addEventListener('click', async () => {
    const it = list.items.find((x) => x.id === b.dataset.toggleId);
    if (!it) return;
    it.status = it.status === 'bought' ? 'saved' : 'bought';
    list.updatedAt = Date.now();
    await persist(); renderListDetail(); renderHome();
  }));
  container.querySelectorAll('[data-edit-id]').forEach((el) => el.addEventListener('click', () => {
    const it = list.items.find((x) => x.id === el.dataset.editId);
    if (it) openItemEditor(list, it);
  }));
  container.querySelectorAll('[data-edit-trigger]').forEach((el) => el.addEventListener('click', () => {
    const id = el.closest('.item-block')?.dataset.itemId;
    const it = list.items.find((x) => x.id === id);
    if (it) openItemEditor(list, it);
  }));
  container.querySelectorAll('[data-zoom-src]').forEach((el) => el.addEventListener('click', () => {
    $('#lightbox-img').src = el.dataset.zoomSrc;
    $('#lightbox-caption').textContent = el.dataset.zoomCap || '';
    $('#lightbox').classList.remove('hidden');
  }));
  container.querySelectorAll('[data-copy-url]').forEach((btn) => btn.addEventListener('click', async (e) => {
    e.stopPropagation();
    try { await navigator.clipboard.writeText(btn.dataset.copyUrl); showToast('Ссылка скопирована'); }
    catch { showToast('Не удалось скопировать'); }
  }));
  container.querySelectorAll('.link-pill').forEach((pill) => pill.addEventListener('click', () => {
    if (pill.dataset.openUrl) window.open(pill.dataset.openUrl, '_blank', 'noopener,noreferrer');
  }));
}

function renderAllItems() {
  const statusF = $('#filter-status').value;
  const storeF = $('#filter-store').value;
  const sortM = $('#filter-sort').value;
  const rates = state.settings.ratesToKzt || DEFAULT_RATES_TO_KZT;
  const flat = [];

  const vaultOn = state.settings.enableVault !== false;
  for (const list of state.lists) {
    if (vaultOn && list.archived) continue;
    const type = getType(list.typeId);
    for (const item of list.items) {
      if (statusF !== 'all' && item.status !== statusF) continue;
      if (storeF !== 'all' && !(item.links || []).some((l) => detectStore(l.url).key === storeF)) continue;
      flat.push({ list, type, item, kzt: toBaseKzt(item.price, item.currency || '₸', rates) });
    }
  }
  const pr = { high: 0, medium: 1, low: 2 };
  flat.sort((a, b) => {
    if (sortM === 'price-base-asc') return a.kzt - b.kzt;
    if (sortM === 'price-base-desc') return b.kzt - a.kzt;
    if (sortM === 'priority') return (pr[a.item.priority] ?? 1) - (pr[b.item.priority] ?? 1);
    return (b.item.createdAt || 0) - (a.item.createdAt || 0);
  });

  $('#items-subtitle').textContent = `Позиций: ${flat.length}`;
  const container = $('#all-items-container');
  if (!flat.length) { container.innerHTML = `<div class="empty-state"><div class="empty-emoji">🔍</div><h3>Пусто</h3><p>Попробуй сбросить фильтры.</p></div>`; return; }

  container.innerHTML = flat.map(({ list, type, item, kzt }) => {
    const thumb = item.photos?.[0];
    const st = item.links?.find((l) => (l.url || '').trim());
    const storeInfo = st ? detectStore(st.url) : null;
    return `<div class="flat-item-card glass" data-jump-list="${esc(list.id)}">
      <div class="flat-thumb">${thumb ? `<img src="${thumb}" alt="" loading="lazy"/>` : `<span style="color:${esc(type.color)};font-weight:800;font-size:18px">${esc(((item.title || 'Т').trim()[0] || 'Т').toUpperCase())}</span>`}</div>
      <div class="flat-info">
        <div class="flat-title">${esc(item.title)}</div>
        <div class="flat-meta">${esc(list.title)}${item.series ? ' · ' + esc(item.series) : ''}</div>
        <div class="flat-bottom">
          <div style="display:flex;gap:5px;align-items:center">
            <span class="folder-tag"><span class="tag-dot" style="background:${esc(type.color)}"></span>${esc(type.name)}</span>
            ${storeInfo ? `<span class="store-tag ${storeInfo.cls}">${esc(storeInfo.label)}</span>` : ''}
          </div>
          ${kzt > 0 ? `<span class="price-badge" style="font-size:12.5px">≈ ${esc(formatMoney(kzt, '₸'))}</span>` : ''}
        </div>
      </div>
    </div>`;
  }).join('');
  container.querySelectorAll('.flat-item-card').forEach((c) => c.addEventListener('click', () => openList(c.dataset.jumpList)));
}

function renderBudget() {
  const rates = state.settings.ratesToKzt || DEFAULT_RATES_TO_KZT;
  const unbought = agentCollectUnbought(state);
  const totalKzt = unbought.reduce((s, x) => s + x.kzt, 0);
  const savedKzt = agentSavedTotalKzt(state);
  const vaultOn = state.settings.enableVault !== false;
  const boughtKzt = state.lists
    .filter((l) => !vaultOn || !l.archived)
    .reduce((s, l) => s + l.items.filter((i) => i.status === 'bought').reduce((a, i) => a + toBaseKzt(i.price, i.currency || '₸', rates), 0), 0);
  const pct = totalKzt > 0 ? Math.min(100, Math.round((savedKzt / totalKzt) * 100)) : 100;

  $('#budget-fx-label').textContent = 'Накопления и лимиты по категориям';

  const limits = agentCheckLimits(state);
  let html = `<div class="budget-hero">
    <div class="budget-hero-title">Общая цель (конвертировано в ₸)</div>
    <div class="budget-sum-row">
      <span class="budget-big">${esc(formatMoney(totalKzt, '₸'))}</span>
      <span class="budget-sub">Куплено: ${esc(formatMoney(boughtKzt, '₸'))}</span>
    </div>
    <div class="budget-sub" style="margin-top:6px">Отложено сейчас: <b>${esc(formatMoney(savedKzt, '₸'))}</b> (${pct}%)</div>
    <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
  </div>`;

  html += `<div class="section-label"><span>Лимиты по категориям</span><span>нажми для правки</span></div>`;
  for (const r of limits) {
    const fillCls = r.status === 'over' ? 'over' : r.status === 'warn' ? 'warn' : '';
    html += `<div class="budget-cat-card glass" data-open-types="1" style="cursor:pointer">
      <div class="budget-cat-top">
        <span class="budget-cat-name"><span class="type-color-dot" style="background:${esc(r.type.color)}"></span>${esc(r.type.name)}</span>
        <span class="budget-cat-val">${esc(formatMoney(r.spent, '₸'))}${r.limit ? ` / ${esc(formatMoney(r.limit, '₸'))}` : ''}</span>
      </div>
      ${r.limit ? `<div class="progress-track"><div class="progress-fill ${fillCls}" style="width:${Math.min(100, r.pct)}%"></div></div>` : `<div class="budget-sub" style="margin-top:4px">Лимит не задан</div>`}
    </div>`;
  }
  $('#budget-container').innerHTML = html;
  $('#budget-container').querySelectorAll('[data-open-types]').forEach((el) => el.addEventListener('click', openTypesManager));
}

/* ==================== AGENT TAB ==================== */

function renderAgentFeed() {
  const feed = $('#agent-feed');
  if (!state.chatHistory.length) {
    const welcome = buildLocalAgentReply(state, 'summary');
    state.chatHistory.push({ role: 'bot', ...welcome });
  }
  feed.innerHTML = state.chatHistory.map((m, idx) => {
    if (m.role === 'user') return `<div class="msg-bubble msg-user">${esc(m.text)}</div>`;
    const acts = (m.actions || []).map((a, ai) =>
      `<button class="msg-action-btn" data-mi="${idx}" data-ai="${ai}">${esc(a.label)}</button>`
    ).join('');
    return `<div class="msg-bubble msg-bot">
      <h4>${esc(m.title)}</h4>
      <div>${m.html}</div>
      ${acts ? `<div class="msg-action-row">${acts}</div>` : ''}
    </div>`;
  }).join('');

  feed.querySelectorAll('.msg-action-btn').forEach((btn) => btn.addEventListener('click', async () => {
    const act = state.chatHistory[Number(btn.dataset.mi)]?.actions?.[Number(btn.dataset.ai)];
    if (!act) return;
    if (act.query) runAgentQuery(act.query, act.label, true);
    else if (act.action === 'open_saved') openSavedMoneyModal();
    else if (act.action === 'open_types') openTypesManager();
    else if (act.action === 'open_item_draft') {
      const d = act.draft || {};
      let target = (state.lists || []).find((l) => l.id === d.listId) || state.lists[0];
      if (!target) {
        target = { id: uid('list'), title: 'Мои покупки', typeId: state.types[0]?.id || '', subtype: '', pinned: true, updatedAt: Date.now(), items: [] };
        state.lists.unshift(target);
      }
      openList(target.id);
      openItemEditor(target, null, {
        title: d.title || '',
        series: d.series || '',
        price: d.price || '',
        currency: d.currency || '₸',
        priority: d.priority || 'medium',
        isCombo: !!d.isCombo,
        note: d.note || '',
        links: Array.isArray(d.links) && d.links.length ? d.links.map((l) => ({ id: uid('lnk'), label: l.label || '', url: l.url || '' })) : [{ id: uid('lnk'), label: '', url: '' }]
      });
    }
    else if (act.action === 'merge_series' && act.series) await mergeSeriesIntoCombo(act.series);
  }));
  feed.scrollTop = feed.scrollHeight;
}

async function mergeSeriesIntoCombo(seriesName) {
  const groups = agentFindSeriesPairs(state);
  const g = groups.find((x) => x.series.toLowerCase() === seriesName.toLowerCase());
  if (!g || g.entries.length < 2) return;
  const targetList = g.entries[0].list;
  const mergedPhotos = [];
  const mergedLinks = [];
  let totalKzt = 0;
  const notes = [];
  const rates = state.settings.ratesToKzt || DEFAULT_RATES_TO_KZT;
  const idsToRemove = new Map();

  for (const e of g.entries) {
    for (const p of e.item.photos || []) if (mergedPhotos.length < 4) mergedPhotos.push(p);
    if (e.item.links?.length) {
      for (const l of e.item.links) mergedLinks.push({ ...l, label: l.label || e.item.title });
    } else {
      mergedLinks.push({ id: uid('lnk'), label: e.item.title, url: '' });
    }
    totalKzt += toBaseKzt(e.item.price, e.item.currency || '₸', rates);
    if (e.item.note) notes.push(`${e.item.title}: ${e.item.note}`);
    idsToRemove.set(e.item.id, e.list);
  }
  for (const [itemId, list] of idsToRemove.entries()) {
    list.items = list.items.filter((x) => x.id !== itemId);
    list.updatedAt = Date.now();
  }
  targetList.items.unshift({
    id: uid('combo'),
    title: `Сет: ${seriesName}`,
    series: seriesName,
    isCombo: true,
    price: Math.round(totalKzt),
    currency: '₸',
    status: 'saving',
    priority: 'high',
    note: notes.join('\n'),
    photos: mergedPhotos,
    links: mergedLinks,
    createdAt: Date.now()
  });
  await persist();
  showToast(`Серия «${seriesName}» собрана в один сет!`);
  openList(targetList.id);
}

async function runAgentQuery(query, displayLabel = null, showUserBubble = true) {
  if (showUserBubble) state.chatHistory.push({ role: 'user', text: displayLabel || query });
  let reply = null;
  const isPreset = ['affordable', 'combos', 'limits', 'top3', 'summary', 'create_card'].includes(query);
  if (!isPreset && (state.settings.geminiApiKey || '').trim()) {
    try {
      showToast('Агент думает…');
      reply = await askGeminiWithContext(state, query);
    } catch (err) {
      showToast(`Gemini: ${err?.message || 'недоступен'} — ответил локально`);
    }
  }
  if (!reply) reply = buildLocalAgentReply(state, query);
  state.chatHistory.push({ role: 'bot', ...reply });
  if (state.chatHistory.length > 30) state.chatHistory = state.chatHistory.slice(-30);
  await persist();
  renderAgentFeed();
}

/* ==================== NAVIGATION ==================== */

function getVisibleTabs() {
  const tabs = ['home', 'items', 'steam'];
  if (state?.settings?.enableAgent !== false) tabs.push('agent');
  tabs.push('budget');
  return tabs;
}

function getViewEl(tab) {
  return $(`#view-${tab}`);
}

function syncPagerPosition(instant = false) {
  const track = $('#pager-track');
  if (!track) return;
  const tabs = getVisibleTabs();
  const idx = Math.max(0, tabs.indexOf(currentTab));
  if (instant) track.classList.add('no-anim');
  else track.classList.remove('no-anim');
  track.style.transform = `translate3d(-${idx * 100}%, 0, 0)`;
  if (instant) {
    void track.offsetWidth;
    track.classList.remove('no-anim');
  }
}

function switchTab(tab, instant = false) {
  if (tab === 'agent' && state.settings.enableAgent === false) tab = 'home';
  currentTab = tab;
  $$('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));

  // Pre-render target tab before sliding so the card arrives already filled (zero blink!)
  if (tab === 'home') renderHome();
  if (tab === 'items') renderAllItems();
  if (tab === 'steam' && typeof renderSteamView === 'function') renderSteamView();
  if (tab === 'agent') renderAgentFeed();
  if (tab === 'budget') renderBudget();

  syncPagerPosition(instant === true);
}

function initSwipeNavigation() {
  const shell = $('#app');
  const track = $('#pager-track');
  if (!shell || !track) return;
  let sx = 0, sy = 0, startTime = 0, active = false, mode = null; // mode: 'tab' | 'back'
  let dx = 0, curDetail = null;

  const isBlocked = (target) => {
    if (!$('#modal-backdrop').classList.contains('hidden')) return true;
    if (!$('#collage-overlay').classList.contains('hidden')) return true;
    if (!$('#lightbox').classList.contains('hidden')) return true;
    return !!target.closest('input, textarea, select, .chips-scroll, .agent-quick-row, .cs-slots-row, .sub-tags, .filter-bar, [data-no-swipe]');
  };

  shell.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1 || isBlocked(e.target)) { active = false; return; }
    sx = e.touches[0].clientX;
    sy = e.touches[0].clientY;
    startTime = Date.now();
    dx = 0;
    mode = null;
    active = true;
    if (activeListId) {
      curDetail = $('#view-list-detail');
      if (sx < 44) mode = 'back';
      else active = false;
    } else {
      curDetail = null;
    }
  }, { passive: true });

  shell.addEventListener('touchmove', (e) => {
    if (!active) return;
    const curDx = e.touches[0].clientX - sx;
    const curDy = e.touches[0].clientY - sy;

    if (!mode) {
      if (Math.abs(curDy) > 12 && Math.abs(curDy) > Math.abs(curDx)) { active = false; return; }
      if (Math.abs(curDx) > 12 && Math.abs(curDx) > Math.abs(curDy) * 1.25) mode = 'tab';
      else return;
    }

    dx = curDx;
    if (mode === 'back' && curDetail) {
      if (dx < 0) dx = 0;
      curDetail.style.transition = 'none';
      curDetail.style.transform = `translate3d(${dx}px, 0, 0)`;
      return;
    }

    // 1:1 native ViewPager carousel drag — pages sit side-by-side, ZERO overlap!
    const tabs = getVisibleTabs();
    const idx = Math.max(0, tabs.indexOf(currentTab));
    const atStart = idx === 0 && dx > 0;
    const atEnd = idx === tabs.length - 1 && dx < 0;
    const effDx = (atStart || atEnd) ? dx * 0.22 : dx;
    const w = $('#pager-viewport')?.clientWidth || shell.clientWidth || 412;
    track.classList.add('is-dragging');
    track.style.transform = `translate3d(${-idx * w + effDx}px, 0, 0)`;
  }, { passive: true });

  const finishSwipe = () => {
    if (!active) return;
    const elapsed = Math.max(1, Date.now() - startTime);
    const velocity = Math.abs(dx) / elapsed;

    if (mode === 'back' && curDetail) {
      curDetail.style.transition = '';
      curDetail.style.transform = '';
      if (dx > 72 || (dx > 40 && velocity > 0.35)) closeList();
      active = false;
      mode = null;
      curDetail = null;
      return;
    }

    if (mode === 'tab') {
      track.classList.remove('is-dragging');
      const tabs = getVisibleTabs();
      const idx = Math.max(0, tabs.indexOf(currentTab));
      const w = $('#pager-viewport')?.clientWidth || shell.clientWidth || 412;
      const threshold = Math.min(82, w * 0.22);
      if ((dx < -threshold || (dx < -34 && velocity > 0.28)) && idx < tabs.length - 1) {
        switchTab(tabs[idx + 1], false);
      } else if ((dx > threshold || (dx > 34 && velocity > 0.28)) && idx > 0) {
        switchTab(tabs[idx - 1], false);
      } else {
        syncPagerPosition(false);
      }
    }
    active = false;
    mode = null;
    curDetail = null;
  };

  shell.addEventListener('touchend', finishSwipe, { passive: true });
  shell.addEventListener('touchcancel', finishSwipe, { passive: true });
  window.addEventListener('resize', () => syncPagerPosition(true));
}

function openList(listId) {
  activeListId = listId;
  $('#bottom-chrome').classList.add('hidden');
  $('#view-list-detail').classList.add('active');
  renderListDetail();
}

function closeList() {
  activeListId = null;
  $('#view-list-detail').classList.remove('active');
  $('#bottom-chrome').classList.remove('hidden');
  renderHome();
}

/* ==================== MODALS ==================== */

function openModal(html) { $('#modal-content').innerHTML = html; $('#modal-backdrop').classList.remove('hidden'); }
function closeModal() { $('#modal-backdrop').classList.add('hidden'); $('#modal-content').innerHTML = ''; editorCtx = null; }

function openCreateListModal() {
  const def = activeTypeId !== 'all' ? activeTypeId : (state.types[0]?.id || '');
  openModal(`
    <h2 class="sheet-title">Новая подборка</h2>
    <div class="field"><label>Название</label><input id="m-list-title" type="text" placeholder="Например: Одежда, Фигурки, Для ПК…" /></div>
    <div class="field-row">
      <div class="field"><label>Тип</label><select id="m-list-type">${state.types.map((t) => `<option value="${esc(t.id)}" ${t.id === def ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></div>
      <div class="field"><label>Подтип</label><select id="m-list-sub"></select></div>
    </div>
    <div class="btn-row"><button class="btn btn-secondary" id="m-cancel">Отмена</button><button class="btn btn-primary" id="m-create">Создать</button></div>
  `);
  const fill = () => {
    const t = getType($('#m-list-type').value);
    $('#m-list-sub').innerHTML = [`<option value="">Без подтипа</option>`].concat((t.subtypes || []).map((s) => `<option value="${esc(s)}">${esc(s)}</option>`)).join('');
  };
  fill();
  $('#m-list-type').addEventListener('change', fill);
  $('#m-cancel').addEventListener('click', closeModal);
  $('#m-create').addEventListener('click', async () => {
    const nl = { id: uid('list'), title: $('#m-list-title').value.trim() || 'Новый список', typeId: $('#m-list-type').value, subtype: $('#m-list-sub').value, pinned: false, updatedAt: Date.now(), items: [] };
    state.lists.unshift(nl); await persist(); closeModal(); openList(nl.id);
  });
}

function openListSettingsModal(list) {
  openModal(`
    <h2 class="sheet-title">Настройки списка</h2>
    <div class="field"><label>Название списка</label><input id="ls-title" type="text" value="${esc(list.title || '')}" placeholder="Название…" /></div>
    <div class="field-row">
      <div class="field"><label>Категория</label><select id="ls-type">${state.types.map((t) => `<option value="${esc(t.id)}" ${t.id === list.typeId ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></div>
      <div class="field"><label>Подтип</label><select id="ls-sub"></select></div>
    </div>
    <div class="btn-row"><button class="btn btn-primary" id="ls-save">Сохранить</button></div>
    <div class="menu-list" style="margin-top:12px">
      <button class="menu-item" id="ls-collage"><span>Склеить / отзеркалить фото (коллаж)</span><span>›</span></button>
      <button class="menu-item" id="ls-sort-price">Сортировать по цене (в ₸) ↓</button>
      <button class="menu-item" id="ls-share-txt">Скопировать список текстом</button>
      ${state.settings.enableVault !== false ? `<button class="menu-item" id="ls-archive"><span>${list.archived ? 'Восстановить из Banto Vault' : 'В архив (Banto Vault)'}</span><span>${list.archived ? '↺' : '›'}</span></button>` : ''}
      <button class="menu-item danger" id="ls-delete">Удалить список</button>
    </div>
  `);
  const fill = (sel) => {
    const t = getType($('#ls-type').value);
    $('#ls-sub').innerHTML = [`<option value="">Без подтипа</option>`].concat((t.subtypes || []).map((s) => `<option value="${esc(s)}" ${s === sel ? 'selected' : ''}>${esc(s)}</option>`)).join('');
  };
  fill(list.subtype);
  $('#ls-type').addEventListener('change', () => fill(''));
  $('#ls-save').addEventListener('click', async () => {
    const newTitle = $('#ls-title').value.trim();
    if (newTitle) list.title = newTitle;
    list.typeId = $('#ls-type').value; list.subtype = $('#ls-sub').value; list.updatedAt = Date.now();
    await persist(); closeModal(); renderListDetail(); renderHome(); showToast('Список обновлён');
  });
  $('#ls-collage').addEventListener('click', () => {
    closeModal();
    openCollageStudio({
      title: `Коллаж: ${list.title}`,
      onSave: async (dataUrl) => {
        list.items.unshift({
          id: uid('combo'),
          title: 'Коллаж / сравнение',
          series: '',
          isCombo: true,
          price: 0,
          currency: '₸',
          status: 'saved',
          priority: 'medium',
          note: 'Собран в студии коллажей',
          photos: [dataUrl],
          links: [],
          createdAt: Date.now()
        });
        list.updatedAt = Date.now();
        await persist(); renderListDetail(); renderHome();
        showToast('Коллаж сохранён в список');
      }
    });
  });
  $('#ls-sort-price').addEventListener('click', async () => {
    const r = state.settings.ratesToKzt;
    list.items.sort((a, b) => toBaseKzt(b.price, b.currency, r) - toBaseKzt(a.price, a.currency, r));
    await persist(); closeModal(); renderListDetail(); showToast('Отсортировано по цене');
  });
  $('#ls-share-txt').addEventListener('click', async () => {
    const txt = `${list.title}\n` + list.items.map((i, idx) => `${idx + 1}. ${i.title}${i.price ? ` — ${formatMoney(i.price, i.currency)}` : ''}${(i.links || []).map((l) => l.url ? `\n   ${l.url}` : '').join('')}`).join('\n');
    try { await navigator.clipboard.writeText(txt); showToast('Список скопирован'); } catch { showToast('Ошибка копирования'); }
    closeModal();
  });
  $('#ls-archive')?.addEventListener('click', async () => {
    list.archived = !list.archived;
    list.updatedAt = Date.now();
    await persist(); closeModal();
    if (list.archived) closeList();
    else { renderListDetail(); renderHome(); }
    showToast(list.archived ? 'Перенесено в Banto Vault' : 'Восстановлено из архива');
  });
  $('#ls-delete').addEventListener('click', async () => {
    if (!confirm(`Удалить «${list.title}»?`)) return;
    state.lists = state.lists.filter((l) => l.id !== list.id);
    await persist(); closeModal(); closeList(); showToast('Список удалён');
  });
}

function openItemEditor(list, existing = null, preset = {}) {
  const isNew = !existing;
  const photos = existing ? [...(existing.photos || [])] : [...(preset.photos || [])];
  const links = existing ? (existing.links || []).map((l) => ({ ...l })) : (preset.links ? preset.links.map((l) => ({ ...l })) : [{ id: uid('lnk'), label: '', url: '' }]);
  editorCtx = { list, existing, isCombo: existing ? !!existing.isCombo : !!preset.isCombo, status: existing ? existing.status : (preset.status || 'saved'), priority: existing ? existing.priority : (preset.priority || 'medium'), photos, links };

  const renderPhotosRow = () => {
    const el = $('#ed-photos'); if (!el) return;
    el.innerHTML = editorCtx.photos.map((src, i) => `<div class="editor-photo-item"><img src="${src}" alt=""/><button type="button" data-del-photo="${i}">×</button></div>`).join('')
      + (editorCtx.photos.length < 4 ? `<button type="button" class="editor-photo-add" id="ed-add-photo"><span style="font-size:20px;line-height:1">+</span><span>Скрин</span></button>` : '');
    el.querySelectorAll('[data-del-photo]').forEach((b) => b.addEventListener('click', () => { editorCtx.photos.splice(Number(b.dataset.delPhoto), 1); renderPhotosRow(); }));
    $('#ed-add-photo')?.addEventListener('click', () => $('#ed-file-input').click());
  };

  const renderLinksRows = () => {
    const el = $('#ed-links'); if (!el) return;
    el.innerHTML = editorCtx.links.map((lnk, i) => `<div class="editor-link-row" data-li="${i}">
      <div class="editor-link-top">
        <input type="text" class="lnk-label" value="${esc(lnk.label)}" placeholder="Подпись (напр. Бокс / Фигурка)" />
        <button type="button" class="editor-link-del" data-del-lnk="${i}">×</button>
      </div>
      <input type="text" class="lnk-url" value="${esc(lnk.url)}" placeholder="Ссылка Pinduoduo или текст целиком…" />
    </div>`).join('');
    el.querySelectorAll('.editor-link-row').forEach((row) => {
      const idx = Number(row.dataset.li);
      row.querySelector('.lnk-label').addEventListener('input', (e) => { editorCtx.links[idx].label = e.target.value; });
      row.querySelector('.lnk-url').addEventListener('input', (e) => {
        const raw = e.target.value; const found = extractFirstUrl(raw);
        if (found && found !== raw && raw.length > found.length + 3) { e.target.value = found; editorCtx.links[idx].url = found; showToast('Ссылка выделена'); }
        else editorCtx.links[idx].url = raw;
      });
    });
    el.querySelectorAll('[data-del-lnk]').forEach((b) => b.addEventListener('click', () => { editorCtx.links.splice(Number(b.dataset.delLnk), 1); renderLinksRows(); }));
  };

  openModal(`
    <h2 class="sheet-title">${isNew ? (editorCtx.isCombo ? 'Новый сет / связка' : 'Новый товар') : 'Редактировать'}</h2>
    <div class="field"><div class="seg-row" id="ed-mode-seg">
      <button type="button" class="seg-btn ${!editorCtx.isCombo ? 'active' : ''}" data-mode="single">Один товар</button>
      <button type="button" class="seg-btn ${editorCtx.isCombo ? 'active' : ''}" data-mode="combo">Сет / сочетание</button>
    </div></div>
    <div class="field"><label>Название</label><input id="ed-title" type="text" value="${esc(existing?.title || preset.title || '')}" placeholder="Например: Barbatos + Bael" /></div>
    <div class="field"><label>Аниме / серия (Агент сам найдёт пары!)</label><input id="ed-series" type="text" value="${esc(existing?.series || preset.series || '')}" placeholder="Например: Gundam: IBO, Overlord" /></div>
    <div class="field-row">
      <div class="field"><label>Цена</label><input id="ed-price" type="number" inputmode="decimal" value="${existing?.price || preset.price || ''}" placeholder="0" /></div>
      <div class="field narrow"><label>Валюта</label><select id="ed-currency">${Object.entries(CURRENCIES).map(([k, v]) => `<option value="${esc(k)}" ${(existing?.currency || preset.currency || '₸') === k ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select></div>
    </div>
    <div class="field"><label>Статус</label><div class="seg-row" id="ed-status-seg">
      <button type="button" class="seg-btn ${editorCtx.status === 'saved' ? 'active' : ''}" data-st="saved">Отложено</button>
      <button type="button" class="seg-btn ${editorCtx.status === 'saving' ? 'active' : ''}" data-st="saving">Коплю</button>
      <button type="button" class="seg-btn ${editorCtx.status === 'bought' ? 'active' : ''}" data-st="bought">Куплено ✓</button>
    </div></div>
    <div class="field"><label>Приоритет</label><div class="seg-row" id="ed-prio-seg">
      <button type="button" class="seg-btn ${editorCtx.priority === 'high' ? 'active' : ''}" data-pr="high">Важно</button>
      <button type="button" class="seg-btn ${editorCtx.priority === 'medium' ? 'active' : ''}" data-pr="medium">Обычно</button>
      <button type="button" class="seg-btn ${editorCtx.priority === 'low' ? 'active' : ''}" data-pr="low">Потом</button>
    </div></div>
    <div class="field"><label>Скриншоты (до 4 шт. · Ctrl+V на ПК)</label><div class="editor-photos" id="ed-photos"></div><button type="button" class="btn btn-secondary" id="ed-open-collage" style="height:36px;width:100%;font-size:12.5px;margin-top:8px">⇆ Коллаж: соединить, разнести и отзеркалить</button><input id="ed-file-input" type="file" accept="image/*" multiple class="hidden" /></div>
    <div class="field"><label>Ссылки</label><div id="ed-links"></div><button type="button" class="btn btn-secondary" id="ed-add-link" style="height:38px;width:100%;font-size:13.5px">+ Добавить ссылку</button></div>
    <div class="field"><label>Заметка</label><textarea id="ed-note" placeholder="Цвет, размер, комментарий…">${esc(existing?.note || preset.note || '')}</textarea></div>
    <div class="btn-row">${!isNew ? `<button type="button" class="btn btn-danger" id="ed-delete" style="flex:0 0 92px">Удалить</button>` : ''}<button type="button" class="btn btn-primary" id="ed-save">Сохранить</button></div>
  `);
  renderPhotosRow(); renderLinksRows(); editorCtx.refreshPhotos = renderPhotosRow;

  $('#ed-mode-seg').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { editorCtx.isCombo = b.dataset.mode === 'combo'; $('#ed-mode-seg').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b)); }));
  $('#ed-status-seg').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { editorCtx.status = b.dataset.st; $('#ed-status-seg').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b)); }));
  $('#ed-prio-seg').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { editorCtx.priority = b.dataset.pr; $('#ed-prio-seg').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b)); }));
  $('#ed-file-input').addEventListener('change', async (e) => {
    const pp = PHOTO_PRESETS[state.settings.photoPreset || 'high'] || PHOTO_PRESETS.high;
    for (const file of Array.from(e.target.files || []).slice(0, 4 - editorCtx.photos.length)) {
      try { editorCtx.photos.push(await compressImageFile(file, pp.maxDim, pp.quality)); } catch (err) { showToast(err.message); }
    }
    e.target.value = ''; renderPhotosRow();
  });
  $('#ed-add-link').addEventListener('click', () => { editorCtx.links.push({ id: uid('lnk'), label: '', url: '' }); renderLinksRows(); });
  $('#ed-open-collage').addEventListener('click', () => {
    openCollageStudio({
      initialPhotos: editorCtx.photos,
      title: 'Коллаж и зеркало',
      onSave: (dataUrl, mode) => {
        if (mode === 'replace') editorCtx.photos = [dataUrl];
        else if (editorCtx.photos.length < 4) editorCtx.photos.push(dataUrl);
        else editorCtx.photos[0] = dataUrl;
        editorCtx.isCombo = true;
        editorCtx.refreshPhotos?.();
        showToast(mode === 'replace' ? 'Фото заменено коллажем' : 'Коллаж добавлен');
      }
    });
  });
  $('#ed-delete')?.addEventListener('click', async () => {
    if (!confirm('Удалить товар?')) return;
    list.items = list.items.filter((x) => x.id !== existing.id); list.updatedAt = Date.now();
    await persist(); closeModal(); renderListDetail(); renderHome(); showToast('Удалено');
  });
  $('#ed-save').addEventListener('click', async () => {
    const payload = {
      id: existing ? existing.id : uid('item'),
      title: $('#ed-title').value.trim() || (editorCtx.isCombo ? 'Сет товаров' : 'Товар'),
      series: $('#ed-series').value.trim(),
      isCombo: editorCtx.isCombo || editorCtx.photos.length > 1,
      price: Number($('#ed-price').value) || 0,
      currency: $('#ed-currency').value,
      status: editorCtx.status,
      priority: editorCtx.priority,
      note: $('#ed-note').value.trim(),
      photos: editorCtx.photos,
      links: editorCtx.links.map((l) => ({ id: l.id || uid('lnk'), label: (l.label || '').trim(), url: (l.url || '').trim() })).filter((l) => l.url || l.label),
      createdAt: existing ? existing.createdAt : Date.now()
    };
    if (existing) { const i = list.items.findIndex((x) => x.id === existing.id); if (i >= 0) list.items[i] = payload; }
    else list.items.push(payload);
    list.updatedAt = Date.now(); await persist(); closeModal(); renderListDetail(); renderHome();
    showToast(existing ? 'Сохранено' : 'Товар добавлен');
  });
}

function openTypesManager() {
  const render = () => {
    openModal(`
      <h2 class="sheet-title">Категории и подтипы</h2>
      <p class="budget-sub" style="margin:-8px 0 12px">Меняй названия категорий и подтипов прямо в строках — сохраняется автоматически. Нажми на цветную точку, чтобы сменить цвет.</p>
      <div>
        ${state.types.map((t, idx) => `<div class="type-row" data-tm-card="${esc(t.id)}">
          <div class="type-row-head">
            <div class="type-name-wrap" style="flex:1;min-width:0">
              <button type="button" class="type-color-btn" data-color-type="${esc(t.id)}" title="Сменить цвет" style="background:${esc(t.color)}"></button>
              <input type="text" class="tm-name-inp" data-tid="${esc(t.id)}" value="${esc(t.name)}" aria-label="Название категории" />
            </div>
            <div class="tm-ctrl-btns">
              <button type="button" class="tm-mini-btn" data-move-type="${idx}" data-dir="-1" ${idx === 0 ? 'disabled' : ''} title="Выше">↑</button>
              <button type="button" class="tm-mini-btn" data-move-type="${idx}" data-dir="1" ${idx === state.types.length - 1 ? 'disabled' : ''} title="Ниже">↓</button>
              <button type="button" class="search-clear" data-del-type="${esc(t.id)}" title="Удалить">×</button>
            </div>
          </div>
          <div class="field" style="margin-bottom:8px"><input type="number" class="tm-lim" data-tid="${esc(t.id)}" value="${Number(t.limitKzt) || ''}" placeholder="Лимит в ₸ (0 = без лимита)" inputmode="numeric" style="padding:7px 10px;font-size:13px"/></div>
          <div class="sub-tags">
            ${(t.subtypes || []).map((s, si) => `<span class="sub-tag-pill"><input type="text" class="tm-sub-edit" data-sub-tid="${esc(t.id)}" data-sub-idx="${si}" value="${esc(s)}" aria-label="Название подтипа" /><button type="button" data-del-sub="${esc(t.id)}|||${esc(s)}">×</button></span>`).join('')}
          </div>
          <div class="tm-add-sub-row">
            <input type="text" class="tm-sub-inp" data-sub-inp="${esc(t.id)}" placeholder="Новый подтип…" />
            <button type="button" class="tm-mini-btn tm-sub-btn" data-add-sub="${esc(t.id)}">+ Подтип</button>
          </div>
        </div>`).join('')}
      </div>
      <div class="field" style="margin-top:10px"><label>Новая категория</label><div class="field-row"><input id="tm-new-name" type="text" placeholder="Одежда, Дом, Игры…"/><button class="btn btn-primary" id="tm-add-type" style="flex:0 0 110px;height:44px">Добавить</button></div></div>
    `);
    $('#modal-content').querySelectorAll('.tm-name-inp').forEach((inp) => inp.addEventListener('change', async () => {
      const val = inp.value.trim();
      if (!val) { inp.value = getType(inp.dataset.tid).name; return; }
      getType(inp.dataset.tid).name = val;
      await persist(); renderHome(); showToast('Категория переименована');
    }));
    $('#modal-content').querySelectorAll('[data-color-type]').forEach((btn) => btn.addEventListener('click', async () => {
      const t = getType(btn.dataset.colorType);
      const curIdx = TYPE_COLORS.indexOf(t.color);
      t.color = TYPE_COLORS[(curIdx + 1) % TYPE_COLORS.length];
      btn.style.background = t.color;
      await persist(); renderHome();
    }));
    $('#modal-content').querySelectorAll('[data-move-type]').forEach((btn) => btn.addEventListener('click', async () => {
      const i = Number(btn.dataset.moveType);
      const j = i + Number(btn.dataset.dir);
      if (j < 0 || j >= state.types.length) return;
      [state.types[i], state.types[j]] = [state.types[j], state.types[i]];
      await persist(); renderHome(); render();
    }));
    $('#modal-content').querySelectorAll('.tm-lim').forEach((inp) => inp.addEventListener('change', async () => {
      getType(inp.dataset.tid).limitKzt = Number(inp.value) || 0; await persist(); renderHome(); showToast('Лимит сохранён');
    }));
    $('#tm-add-type').addEventListener('click', async () => {
      const name = $('#tm-new-name').value.trim(); if (!name) return;
      state.types.push({ id: uid('t'), name, color: TYPE_COLORS[state.types.length % TYPE_COLORS.length], limitKzt: 0, subtypes: [] });
      await persist(); renderHome(); render(); showToast('Категория добавлена');
    });
    $('#modal-content').querySelectorAll('.tm-sub-edit').forEach((inp) => inp.addEventListener('change', async () => {
      const t = getType(inp.dataset.subTid);
      const si = Number(inp.dataset.subIdx);
      const oldSub = t.subtypes[si];
      const newSub = inp.value.trim();
      if (!newSub) { inp.value = oldSub; return; }
      t.subtypes[si] = newSub;
      for (const l of state.lists) if (l.typeId === t.id && l.subtype === oldSub) l.subtype = newSub;
      if (activeTypeId === t.id && activeSubtype === oldSub) activeSubtype = newSub;
      await persist(); renderHome(); showToast('Подтип переименован');
    }));
    if (activeTypeId !== 'all') {
      const activeCard = $('#modal-content').querySelector(`[data-tm-card="${activeTypeId}"]`);
      if (activeCard) setTimeout(() => activeCard.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
    }
    $('#modal-content').querySelectorAll('[data-add-sub]').forEach((b) => b.addEventListener('click', async () => {
      const tid = b.dataset.addSub;
      const inp = $('#modal-content').querySelector(`[data-sub-inp="${tid}"]`);
      const sub = (inp?.value || '').trim();
      if (!sub) return;
      const t = getType(tid);
      if (!t.subtypes.includes(sub)) t.subtypes.push(sub);
      await persist(); renderHome(); render(); showToast('Подтип добавлен');
    }));
    $('#modal-content').querySelectorAll('[data-del-sub]').forEach((b) => b.addEventListener('click', async () => {
      const [tid, sub] = b.dataset.delSub.split('|||'); const t = getType(tid);
      t.subtypes = t.subtypes.filter((x) => x !== sub); await persist(); renderHome(); render();
    }));
    $('#modal-content').querySelectorAll('[data-del-type]').forEach((b) => b.addEventListener('click', async () => {
      if (state.types.length <= 1) return showToast('Нужна хотя бы 1 категория');
      if (!confirm('Удалить категорию? Списки переедут в первую категорию.')) return;
      state.types = state.types.filter((x) => x.id !== b.dataset.delType);
      for (const l of state.lists) if (l.typeId === b.dataset.delType) { l.typeId = state.types[0].id; l.subtype = ''; }
      if (activeTypeId === b.dataset.delType) { activeTypeId = 'all'; activeSubtype = 'all'; }
      await persist(); renderHome(); render();
    }));
  };
  render();
}

function openFxModal() {
  const r = state.settings.ratesToKzt || DEFAULT_RATES_TO_KZT;
  openModal(`
    <h2 class="sheet-title">Курсы валют (к 1 ₸)</h2>
    <div class="field"><label>1 ¥ (CNY) в ₸</label><input id="fx-cny" type="number" step="0.01" value="${r['¥']}" /></div>
    <div class="field"><label>1 $ (USD) в ₸</label><input id="fx-usd" type="number" step="0.01" value="${r['$']}" /></div>
    <div class="field"><label>1 ₽ (RUB) в ₸</label><input id="fx-rub" type="number" step="0.01" value="${r['₽']}" /></div>
    <div class="btn-row">
      <button class="btn btn-secondary" id="fx-online">Обновить онлайн</button>
      <button class="btn btn-primary" id="fx-save">Сохранить</button>
    </div>
  `);
  $('#fx-online').addEventListener('click', async () => {
    try {
      const live = await fetchLiveRatesToKzt();
      state.settings.ratesToKzt = live;
      await persist(); closeModal(); renderAll(); showToast(`Курсы обновлены: 1¥ = ${live['¥']}₸`);
    } catch { showToast('Нет сети или API недоступен'); }
  });
  $('#fx-save').addEventListener('click', async () => {
    state.settings.ratesToKzt = {
      '₸': 1,
      '¥': Number($('#fx-cny').value) || 70,
      '$': Number($('#fx-usd').value) || 510,
      '₽': Number($('#fx-rub').value) || 5.3,
      updatedAt: Date.now()
    };
    await persist(); closeModal(); renderAll(); showToast('Курсы сохранены');
  });
}

function openSavedMoneyModal() {
  const sm = state.settings.savedMoney || {};
  openModal(`
    <h2 class="sheet-title">Сколько уже отложено</h2>
    ${Object.entries(CURRENCIES).map(([c, info]) => `<div class="field"><label>${esc(info.name)} (${esc(c)})</label><input type="number" class="sm-inp" data-cur="${esc(c)}" value="${Number(sm[c]) || 0}" inputmode="decimal" /></div>`).join('')}
    <div class="btn-row"><button class="btn btn-primary" id="sm-save">Сохранить</button></div>
  `);
  $('#sm-save').addEventListener('click', async () => {
    state.settings.savedMoney = state.settings.savedMoney || {};
    $$('.sm-inp').forEach((inp) => { state.settings.savedMoney[inp.dataset.cur] = Number(inp.value) || 0; });
    await persist(); closeModal(); renderAll(); showToast('Накопления обновлены');
  });
}

/* ==================== ОБШИРНЫЕ НАСТРОЙКИ ==================== */

function openVaultModal() {
  const archived = (state.lists || []).filter((l) => l.archived).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  openModal(`
    <h2 class="sheet-title">Banto Vault (архив)</h2>
    <p class="budget-sub" style="margin:-8px 0 12px">Завершённые и скрытые списки. Можно открыть, восстановить на главный экран или удалить.</p>
    ${archived.length ? `<div class="menu-list">
      ${archived.map((l) => `<div class="type-row" style="margin-bottom:0">
        <div class="type-row-head" style="margin-bottom:6px">
          <b>${esc(l.title || 'Без названия')}</b>
          <span class="budget-sub">${l.items.length} поз. · ${formatDateShort(l.updatedAt)}</span>
        </div>
        <div class="btn-row" style="margin-top:4px">
          <button type="button" class="btn btn-secondary" style="height:36px;font-size:12.5px" data-v-open="${esc(l.id)}">Открыть</button>
          <button type="button" class="btn btn-primary" style="height:36px;font-size:12.5px" data-v-restore="${esc(l.id)}">Восстановить</button>
        </div>
      </div>`).join('')}
    </div>` : `<div class="empty-state" style="padding:26px 12px"><p>В архиве пока пусто. Открой меню списка (⋮) → «В архив (Banto Vault)».</p></div>`}
    <div class="btn-row"><button type="button" class="btn btn-secondary" id="vault-close">Закрыть</button></div>
  `);
  $('#vault-close').addEventListener('click', closeModal);
  $('#modal-content').querySelectorAll('[data-v-open]').forEach((b) => b.addEventListener('click', () => {
    closeModal(); openList(b.dataset.vOpen);
  }));
  $('#modal-content').querySelectorAll('[data-v-restore]').forEach((b) => b.addEventListener('click', async () => {
    const l = getList(b.dataset.vRestore);
    if (!l) return;
    l.archived = false; l.updatedAt = Date.now();
    await persist(); renderHome(); openVaultModal(); showToast('Список восстановлен');
  }));
}

function openSettingsModal() {
  const s = state.settings;
  const agentEnabled = s.enableAgent !== false;
  const vaultEnabled = s.enableVault !== false;
  const vaultCount = (state.lists || []).filter((l) => l.archived).length;
  const st = dbSizeEstimate();
  const lastBak = s.lastBackupAt ? formatDateShort(s.lastBackupAt) : 'ещё не было';

  openModal(`
    <h2 class="sheet-title">Настройки Banto</h2>

    <div class="settings-card">
      <div class="settings-group-title">Тема и стекло</div>
      <div class="field">
        <label>Шаблон карточек</label>
        <div class="seg-row" id="set-tpl-seg">
          ${[['glass','Стекло'],['bento','Bento'],['magazine','Журнал'],['compact','Компакт']].map(([k,l]) => `<button class="seg-btn ${(s.cardTemplate||'glass')===k?'active':''}" data-tpl="${k}">${l}</button>`).join('')}
        </div>
      </div>
      <div class="field">
        <label>Поверхность фона (матовая, без точек)</label>
        <div class="seg-row" id="set-surf-seg">
          ${[['smooth','Чистая'],['waves','Волны'],['silk','Шёлк'],['ribs','Рельеф']].map(([k,l]) => `<button class="seg-btn ${(s.bgSurface||'smooth')===k?'active':''}" data-surf="${k}">${l}</button>`).join('')}
        </div>
      </div>
      <div class="field">
        <label>Встроенные темы</label>
        <div class="sub-tags" id="set-theme-seg">
          ${[['aurora','Aurora'],['cyber','Cyber'],['sunset','Sunset'],['tokyo','Tokyo'],['emerald','Emerald'],['stealth','OLED']].map(([k,l]) => `<button class="custom-theme-pill ${(s.theme||'aurora')===k?'active':''}" data-th="${k}">${l}</button>`).join('')}
          ${(state.customThemes || []).map((ct) => `<span class="custom-theme-pill ${(s.theme||'')===ct.id?'active':''}" data-th="${esc(ct.id)}">${esc(ct.name)} <button class="del-x" data-del-ct="${esc(ct.id)}" title="Удалить тему">×</button></span>`).join('')}
        </div>
      </div>
      <div class="btn-row" style="margin-top:4px;margin-bottom:12px">
        <button class="btn btn-secondary" id="set-import-theme" style="height:36px;font-size:12.5px">+ Встроить тему (.json)</button>
        <button class="btn btn-secondary" id="set-export-theme" style="height:36px;font-size:12.5px">Экспорт темы ↓</button>
      </div>
      <div class="btn-row" style="margin-top:-6px;margin-bottom:12px">
        <button class="btn btn-secondary" id="set-load-mecha-theme" style="height:34px;font-size:12px">Установить пак «Mecha Crimson» (Gundam)</button>
      </div>
      <div class="field">
        <label>Акцентный цвет</label>
        <div class="accent-swatches">
          ${ACCENTS.map((a) => `<button class="swatch ${(s.accent||'#8ab4f8')===a.hex?'active':''}" data-acc="${a.hex}" title="${a.name}" style="background:${a.grad}"></button>`).join('')}
        </div>
      </div>
      <div class="field">
        <label>Сила размытия стекла</label>
        <div class="range-row"><input id="set-blur" type="range" min="4" max="34" value="${Number(s.blurPx ?? 22)}" /><span class="range-val" id="set-blur-val">${Number(s.blurPx ?? 22)}px</span></div>
      </div>
      <div class="field" style="margin-bottom:4px">
        <label>Прозрачность карточек</label>
        <div class="range-row"><input id="set-alpha" type="range" min="3" max="18" value="${Math.round(Number(s.glassAlpha ?? 0.065) * 100)}" /><span class="range-val" id="set-alpha-val">${Math.round(Number(s.glassAlpha ?? 0.065) * 100)}%</span></div>
      </div>
      <div class="toggle-row">
        <div class="toggle-meta"><b>Режим экономии GPU</b><span>Останавливает плавное движение фона</span></div>
        <button class="switch ${s.lowFx ? 'on' : ''}" id="set-lowfx"></button>
      </div>
      <div class="toggle-row ${agentEnabled ? '' : 'hidden'}" id="set-banner-row">
        <div class="toggle-meta"><b>Баннер Агента на главном</b><span>По умолчанию выкл. — лимиты видны внутри «Агент» и «Бюджет»</span></div>
        <button class="switch ${s.showBanner === true ? 'on' : ''}" id="set-banner"></button>
      </div>
    </div>

    <div class="settings-card">
      <div class="settings-group-title">Фото и качество</div>
      <div class="field" style="margin-bottom:8px">
        <label>Сжатие новых скриншотов</label>
        <select id="set-photo-preset">
          ${Object.entries(PHOTO_PRESETS).map(([k, v]) => `<option value="${k}" ${(s.photoPreset||'high')===k?'selected':''}>${v.label}</option>`).join('')}
        </select>
      </div>
      <div class="menu-list">
        <button class="menu-item" id="set-open-collage"><span>⇆ Студия коллажей (склейка и зеркало)</span><span>›</span></button>
      </div>
    </div>

    <div class="settings-card">
      <div class="settings-group-title">Агент и AI</div>
      <div class="toggle-row" style="padding-top:2px;margin-bottom:8px">
        <div class="toggle-meta"><b>Включить Агента / Помощника</b><span>Локальный Агент бесплатен и без подписки. Выключи, чтобы скрыть вкладку и баннер</span></div>
        <button class="switch ${agentEnabled ? 'on' : ''}" id="set-enable-agent" aria-label="Включить или отключить Агента"></button>
      </div>
      <div id="set-agent-extra" class="${agentEnabled ? '' : 'hidden'}">
        <div class="field">
          <label>Gemini API Key (опционально · хранится только на телефоне)</label>
          <input id="set-gemini-key" type="password" value="${esc(s.geminiApiKey || '')}" placeholder="Пусто = работает быстрый локальный Агент" />
          <div class="budget-sub" style="margin-top:4px">Бесплатный ключ: <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer" style="color:var(--accent)">aistudio.google.com/apikey</a></div>
        </div>
      </div>
      <div class="menu-list">
        <button class="menu-item" id="set-types"><span>Категории, подтипы и лимиты</span><span>›</span></button>
        <button class="menu-item ${agentEnabled ? '' : 'hidden'}" id="set-clear-chat"><span>Очистить историю чата Агента</span><span>×</span></button>
      </div>
    </div>

    <div class="settings-card">
      <div class="settings-group-title">Данные, архив и бэкап</div>
      <div class="toggle-row" style="padding-top:2px;margin-bottom:8px">
        <div class="toggle-meta"><b>Banto Vault (архив)</b><span>Скрывает завершённые списки в архив с восстановлением</span></div>
        <button class="switch ${vaultEnabled ? 'on' : ''}" id="set-enable-vault" aria-label="Включить или отключить Banto Vault"></button>
      </div>
      <div class="stat-grid">
        <div class="stat-box"><b>${st.itemsCount}</b><span>товаров</span></div>
        <div class="stat-box"><b>${st.photosCount}</b><span>скринов</span></div>
        <div class="stat-box"><b>${st.kb} КБ</b><span>в базе</span></div>
      </div>
      <div class="budget-sub" style="margin-bottom:10px">Последний бэкап: <b>${lastBak}</b> · импорт совместим с обычными «Хотелками».</div>
      <div class="menu-list">
        <button class="menu-item ${vaultEnabled ? '' : 'hidden'}" id="set-open-vault"><span>Открыть Banto Vault (${vaultCount})</span><span>›</span></button>
        <button class="menu-item" id="set-import-notes"><span>Скрины заметок → карточки (AI / текст)</span><span>›</span></button>
        <button class="menu-item" id="set-export"><span>Экспорт базы (JSON + скрины)</span><span>↓</span></button>
        <button class="menu-item" id="set-share-bak"><span>Поделиться бэкапом (Telegram / Диск)</span><span>↗</span></button>
        <button class="menu-item" id="set-import"><span>Импорт из бэкапа (или «Хотелки»)</span><span>↑</span></button>
        <button class="menu-item danger" id="set-reset"><span>Сбросить всё до нуля</span><span>!</span></button>
      </div>
    </div>
  `);

  $('#set-tpl-seg').querySelectorAll('button').forEach((b) => b.addEventListener('click', async () => {
    s.cardTemplate = b.dataset.tpl; applyAppearance(); await persist();
    $('#set-tpl-seg').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
    showToast('Шаблон обновлён');
  }));
  $('#set-surf-seg').querySelectorAll('button').forEach((b) => b.addEventListener('click', async () => {
    s.bgSurface = b.dataset.surf; applyAppearance(); await persist();
    $('#set-surf-seg').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
    showToast('Поверхность фона обновлена');
  }));
  $('#set-theme-seg').querySelectorAll('[data-th]').forEach((b) => b.addEventListener('click', async (e) => {
    if (e.target.dataset.delCt) return;
    s.theme = b.dataset.th; applyAppearance(); await persist();
    $('#set-theme-seg').querySelectorAll('[data-th]').forEach((x) => x.classList.toggle('active', x === b));
  }));
  $('#set-theme-seg').querySelectorAll('[data-del-ct]').forEach((x) => x.addEventListener('click', async (e) => {
    e.stopPropagation();
    const id = x.dataset.delCt;
    state.customThemes = (state.customThemes || []).filter((ct) => ct.id !== id);
    if (s.theme === id) s.theme = 'aurora';
    applyAppearance(); await persist(); openSettingsModal(); showToast('Тема удалена');
  }));
  $('#set-import-theme').addEventListener('click', () => $('#input-import-theme').click());
  $('#set-export-theme').addEventListener('click', () => {
    const pack = {
      id: 'custom_' + Date.now().toString(36),
      name: 'Моя тема',
      bg: getComputedStyle($('.aurora-bg')).backgroundImage,
      accent: s.accent || '#8ab4f8',
      blurPx: Number(s.blurPx ?? 22),
      glassAlpha: Number(s.glassAlpha ?? 0.065),
      cardTemplate: s.cardTemplate || 'glass'
    };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json' }));
    a.download = 'banto-theme-custom.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    showToast('Пак темы скачан');
  });
  $('#set-load-mecha-theme').addEventListener('click', async () => {
    try {
      const resp = await fetch('./themes/mecha-crimson.json');
      if (!resp.ok) throw new Error('Не найден файл темы');
      const pack = await resp.json();
      state.customThemes = (state.customThemes || []).filter((c) => c.id !== pack.id);
      state.customThemes.push(pack);
      s.theme = pack.id;
      if (pack.cardTemplate) s.cardTemplate = pack.cardTemplate;
      if (pack.blurPx) s.blurPx = pack.blurPx;
      if (pack.glassAlpha) s.glassAlpha = pack.glassAlpha;
      applyAppearance(); await persist(); openSettingsModal();
      showToast('Установлена тема Mecha Crimson!');
    } catch (err) { showToast('Ошибка: ' + err.message); }
  });
  $('#modal-content').querySelectorAll('[data-acc]').forEach((sw) => sw.addEventListener('click', async () => {
    s.accent = sw.dataset.acc; applyAppearance(); await persist();
    $('#modal-content').querySelectorAll('[data-acc]').forEach((x) => x.classList.toggle('active', x === sw));
  }));
  $('#set-blur').addEventListener('input', async (e) => {
    s.blurPx = Number(e.target.value); $('#set-blur-val').textContent = s.blurPx + 'px'; applyAppearance(); await persist();
  });
  $('#set-alpha').addEventListener('input', async (e) => {
    s.glassAlpha = Number(e.target.value) / 100; $('#set-alpha-val').textContent = e.target.value + '%'; applyAppearance(); await persist();
  });
  $('#set-lowfx').addEventListener('click', async (e) => {
    s.lowFx = !s.lowFx; e.currentTarget.classList.toggle('on', s.lowFx); applyAppearance(); await persist();
  });
  $('#set-enable-agent').addEventListener('click', async (e) => {
    const enabled = s.enableAgent === false ? true : false;
    s.enableAgent = enabled;
    e.currentTarget.classList.toggle('on', enabled);
    $('#set-agent-extra')?.classList.toggle('hidden', !enabled);
    $('#set-clear-chat')?.classList.toggle('hidden', !enabled);
    $('#set-banner-row')?.classList.toggle('hidden', !enabled);
    applyAppearance(); await persist(); renderHome();
    showToast(enabled ? 'Агент включён (локально бесплатно)' : 'Агент скрыт');
  });
  $('#set-banner').addEventListener('click', async (e) => {
    s.bannerUserSet = true;
    s.showBanner = s.showBanner !== true;
    e.currentTarget.classList.toggle('on', s.showBanner);
    await persist(); renderHome();
  });
  $('#set-photo-preset').addEventListener('change', async (e) => {
    s.photoPreset = e.target.value; await persist(); showToast('Качество фото обновлено');
  });
  $('#set-open-collage').addEventListener('click', () => openCollageStudio({ title: 'Студия коллажей' }));
  let keySaveTimer = null;
  $('#set-gemini-key').addEventListener('input', (e) => {
    s.geminiApiKey = e.target.value.trim();
    clearTimeout(keySaveTimer);
    keySaveTimer = setTimeout(() => { persist(); }, 250);
  });
  $('#set-gemini-key').addEventListener('change', async (e) => {
    clearTimeout(keySaveTimer);
    s.geminiApiKey = e.target.value.trim(); await persist(); showToast(s.geminiApiKey ? 'Ключ сохранён локально' : 'Ключ очищен');
  });
  $('#set-types').addEventListener('click', openTypesManager);
  $('#set-clear-chat').addEventListener('click', async () => {
    state.chatHistory = []; await persist(); if (currentTab === 'agent') renderAgentFeed(); showToast('Чат очищен');
  });
  $('#set-enable-vault').addEventListener('click', async (e) => {
    const enabled = s.enableVault === false ? true : false;
    s.enableVault = enabled;
    e.currentTarget.classList.toggle('on', enabled);
    $('#set-open-vault')?.classList.toggle('hidden', !enabled);
    await persist(); renderHome();
    showToast(enabled ? 'Banto Vault включён' : 'Banto Vault выключен — все списки видны');
  });
  $('#set-open-vault').addEventListener('click', openVaultModal);
  $('#set-import-notes').addEventListener('click', () => openNotesImporterModal('shots'));
  $('#set-export').addEventListener('click', async () => {
    s.lastBackupAt = Date.now(); await persist(); downloadJsonBackup(state); showToast('Бэкап скачан');
  });
  $('#set-share-bak').addEventListener('click', async () => {
    try {
      const file = new File([JSON.stringify(state)], `banto-backup.json`, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ title: 'Бэкап Banto', files: [file] });
        s.lastBackupAt = Date.now(); await persist();
      } else {
        downloadJsonBackup(state); showToast('Скачано (Share недоступен)');
      }
    } catch { showToast('Отменено'); }
  });
  $('#set-import').addEventListener('click', () => { closeModal(); $('#input-import-json').click(); });
  $('#set-reset').addEventListener('click', async () => {
    if (!confirm('Удалить все списки и товары в Banto?')) return;
    state = { ...getDefaultState(), lists: [], chatHistory: [] };
    await persist(); closeModal(); renderAll(); showToast('База очищена');
  });
}

function handleIncomingShare() {
  const params = new URLSearchParams(location.search);
  const rawTitle = params.get('title') || '';
  const rawText = params.get('text') || '';
  const rawUrl = params.get('url') || extractFirstUrl(rawText) || '';
  if (!rawTitle && !rawText && !rawUrl) return;
  history.replaceState({}, '', location.pathname);
  if (!state.lists.length) state.lists.push({ id: uid('list'), title: 'Входящие ссылки', typeId: state.types[0]?.id || '', subtype: '', pinned: true, updatedAt: Date.now(), items: [] });
  const target = state.lists[0];
  openList(target.id);
  openItemEditor(target, null, { title: rawTitle, note: rawText !== rawUrl ? rawText : '', links: rawUrl ? [{ id: uid('lnk'), label: '', url: rawUrl }] : [{ id: uid('lnk'), label: '', url: '' }] });
  showToast('Ссылка получена');
}

/* ==================== BOOT ==================== */

async function init() {
  state = await loadState();
  await persist();
  applyAppearance();

  $$('.nav-btn').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tab)));
  $('#btn-fab').addEventListener('click', () => {
    if (currentTab === 'steam' && typeof openSteamGameEditor === 'function') openSteamGameEditor();
    else openCreateListModal();
  });
  $('#btn-steam-layout')?.addEventListener('click', () => {
    steamViewMode = steamViewMode === 'grid' ? 'feed' : 'grid';
    renderSteamView();
  });
  $('#btn-steam-quick-photo')?.addEventListener('click', () => $('#input-steam-photo').click());
  $('#steam-search-input')?.addEventListener('input', (e) => { steamSearch = e.target.value; renderSteamView(); });
  $('#input-steam-photo')?.addEventListener('change', async (e) => {
    const pp = PHOTO_PRESETS[state.settings.photoPreset || 'high'] || PHOTO_PRESETS.high;
    const out = [];
    for (const f of Array.from(e.target.files || []).slice(0, 4)) {
      try { out.push(await compressImageFile(f, pp.maxDim, pp.quality)); } catch (err) { showToast(err.message); }
    }
    e.target.value = '';
    if (out.length) openSteamGameEditor(null, { photos: out, status: 'downloaded' });
  });
  $('#btn-open-search').addEventListener('click', () => { $('#search-bar-wrap').classList.remove('hidden'); $('#global-search-input').focus(); });
  $('#btn-close-search').addEventListener('click', () => { searchQuery = ''; $('#global-search-input').value = ''; $('#search-bar-wrap').classList.add('hidden'); renderHome(); });
  $('#global-search-input').addEventListener('input', (e) => { searchQuery = e.target.value; renderHome(); });
  $('#btn-manage-types').addEventListener('click', openTypesManager);
  $('#btn-home-menu').addEventListener('click', openSettingsModal);

  ['#filter-status', '#filter-store', '#filter-sort'].forEach((s) => $(s).addEventListener('change', renderAllItems));
  $('#btn-items-reset').addEventListener('click', () => { $('#filter-status').value = 'all'; $('#filter-store').value = 'all'; $('#filter-sort').value = 'newest'; renderAllItems(); showToast('Фильтры сброшены'); });

  $('#btn-budget-goal').addEventListener('click', openSavedMoneyModal);

  $$('.q-chip').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.q === 'import_notes' && typeof openNotesImporterModal === 'function') {
      openNotesImporterModal('shots');
      return;
    }
    runAgentQuery(b.dataset.q, b.textContent, true);
  }));
  $('#agent-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const val = $('#agent-input').value.trim(); if (!val) return;
    $('#agent-input').value = '';
    runAgentQuery(val, val, true);
  });

  $('#btn-detail-back').addEventListener('click', closeList);
  $('#btn-detail-pin').addEventListener('click', async () => {
    const l = getList(activeListId); if (!l) return; l.pinned = !l.pinned; await persist(); renderListDetail(); renderHome();
  });
  $('#btn-detail-menu').addEventListener('click', () => { const l = getList(activeListId); if (l) openListSettingsModal(l); });
  $('#detail-title-input').addEventListener('input', async (e) => { const l = getList(activeListId); if (!l) return; l.title = e.target.value; l.updatedAt = Date.now(); await persist(); });
  $('#btn-add-item').addEventListener('click', () => { const l = getList(activeListId); if (l) openItemEditor(l, null, { isCombo: false }); });
  $('#btn-add-combo').addEventListener('click', () => { const l = getList(activeListId); if (l) openItemEditor(l, null, { isCombo: true, links: [{ id: uid('lnk'), label: 'Товар 1', url: '' }, { id: uid('lnk'), label: 'Товар 2', url: '' }] }); });
  $('#btn-quick-photo').addEventListener('click', () => $('#input-quick-photo').click());
  $('#input-quick-photo').addEventListener('change', async (e) => {
    const l = getList(activeListId); if (!l) return;
    const pp = PHOTO_PRESETS[state.settings.photoPreset || 'high'] || PHOTO_PRESETS.high;
    const out = [];
    for (const f of Array.from(e.target.files || []).slice(0, 4)) {
      try { out.push(await compressImageFile(f, pp.maxDim, pp.quality)); } catch (err) { showToast(err.message); }
    }
    e.target.value = ''; if (out.length) openItemEditor(l, null, { isCombo: out.length > 1, photos: out });
  });
  $('#btn-toggle-bought').addEventListener('click', async () => { state.settings.hideBoughtInLists = !state.settings.hideBoughtInLists; await persist(); renderListDetail(); });

  $('#input-import-theme').addEventListener('change', async (e) => {
    const file = e.target.files?.[0]; e.target.value = ''; if (!file) return;
    try {
      const pack = JSON.parse(await file.text());
      if (!pack || !pack.name) throw new Error('Нужно поле "name" в JSON темы');
      pack.id = pack.id || uid('theme');
      state.customThemes = (state.customThemes || []).filter((c) => c.id !== pack.id);
      state.customThemes.push(pack);
      state.settings.theme = pack.id;
      if (pack.cardTemplate) state.settings.cardTemplate = pack.cardTemplate;
      if (pack.blurPx) state.settings.blurPx = Number(pack.blurPx);
      if (pack.glassAlpha) state.settings.glassAlpha = Number(pack.glassAlpha);
      applyAppearance(); await persist();
      if (!$('#modal-backdrop').classList.contains('hidden')) openSettingsModal();
      showToast(`Тема «${pack.name}» встроена!`);
    } catch (err) { showToast('Ошибка темы: ' + err.message); }
  });

  $('#input-import-json').addEventListener('change', async (e) => {
    const file = e.target.files?.[0]; e.target.value = ''; if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      if (!parsed || !Array.isArray(parsed.lists) || !Array.isArray(parsed.types)) throw new Error('Неверный файл');
      state = normalizeImportedState(parsed);
      await persist(); activeTypeId = 'all'; activeSubtype = 'all'; renderAll(); showToast('База восстановлена');
    } catch (err) { showToast('Ошибка импорта: ' + err.message); }
  });

  window.addEventListener('paste', async (e) => {
    if (!editorCtx?.refreshPhotos) return;
    const imgItem = Array.from(e.clipboardData?.items || []).find((x) => x.type.startsWith('image/'));
    if (!imgItem) return;
    if (editorCtx.photos.length >= 4) return showToast('Макс. 4 скрина');
    const pp = PHOTO_PRESETS[state.settings.photoPreset || 'high'] || PHOTO_PRESETS.high;
    try { editorCtx.photos.push(await compressImageFile(imgItem.getAsFile(), pp.maxDim, pp.quality)); editorCtx.refreshPhotos(); showToast('Скрин вставлен'); }
    catch (err) { showToast(err.message); }
  });

  $('#modal-backdrop').addEventListener('click', (e) => { if (e.target.id === 'modal-backdrop') closeModal(); });
  $('#lightbox-close').addEventListener('click', () => $('#lightbox').classList.add('hidden'));
  $('#lightbox').addEventListener('click', (e) => { if (e.target.id === 'lightbox') $('#lightbox').classList.add('hidden'); });

  renderAll();
  // Pre-render all sibling slides once so the first swipe reveals populated pages immediately!
  renderAllItems();
  if (typeof renderSteamView === 'function') renderSteamView();
  if (state.settings.enableAgent !== false) renderAgentFeed();
  renderBudget();
  syncPagerPosition(true);
  initSwipeNavigation();
  // Battery saver for OnePlus 13: pause background orb animations when tab is hidden
  document.addEventListener('visibilitychange', () => {
    document.body.classList.toggle('tab-hidden', document.hidden);
  });
  handleIncomingShare();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').then((reg) => { reg.update().catch(() => {}); }).catch(() => {});
  }
}

init();
