/* Banto — Отдельная библиотека игр Steam (скрины коллекций, статусы «Скачано / Библиотека») */
const STEAM_STATUSES = {
  downloaded: { label: 'Скачано', color: '#34d399', order: 0 },
  library: { label: 'Библиотека', color: '#66c0f4', order: 1 },
  completed: { label: 'Пройдено', color: '#a78bfa', order: 2 },
  wishlist: { label: 'Вишлист', color: '#f5b82e', order: 3 }
};

let steamFilterStatus = 'all';
let steamSearch = '';
let steamViewMode = 'grid'; // 'grid' | 'feed'
let steamEditorCtx = null;

function extractSteamAppId(url) {
  const m = String(url || '').match(/store\.steampowered\.com\/app\/(\d+)/i);
  return m ? m[1] : '';
}

function createSteamPlaceholder(title, statusKey = 'library') {
  const st = STEAM_STATUSES[statusKey] || STEAM_STATUSES.library;
  const raw = String(title || 'Steam').trim();
  const clipped = raw.length > 20 ? raw.slice(0, 19).trim() + '…' : raw;
  const safe = clipped.replace(/[<>&"]/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 340">
    <defs>
      <linearGradient id="sg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#1b2838"/>
        <stop offset="55%" stop-color="#121a28"/>
        <stop offset="100%" stop-color="#0b101b"/>
      </linearGradient>
    </defs>
    <rect width="600" height="340" fill="url(#sg)"/>
    <circle cx="520" cy="70" r="120" fill="${st.color}" fill-opacity="0.16"/>
    <circle cx="80" cy="290" r="110" fill="#66c0f4" fill-opacity="0.12"/>
    <rect x="26" y="24" width="548" height="292" rx="22" fill="none" stroke="${st.color}" stroke-opacity="0.35" stroke-width="2.5" stroke-dasharray="10 8"/>
    <text x="300" y="158" fill="#ffffff" font-family="sans-serif" font-size="30" font-weight="800" text-anchor="middle">${safe}</text>
    <text x="300" y="198" fill="${st.color}" font-family="sans-serif" font-size="18" font-weight="700" text-anchor="middle">STEAM · ${st.label.toUpperCase()}</text>
  </svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

function renderSteamView() {
  const games = state.steamGames || [];
  const counts = { all: games.length, downloaded: 0, library: 0, completed: 0, wishlist: 0 };
  for (const g of games) if (counts[g.status] !== undefined) counts[g.status]++;

  const sub = $('#steam-subtitle');
  if (sub) sub.textContent = `${games.length} шт. · Скачано ${counts.downloaded} · Библиотека ${counts.library}`;

  const chipsEl = $('#steam-status-chips');
  if (chipsEl) {
    let ch = `<button class="chip glass ${steamFilterStatus === 'all' ? 'active' : ''}" data-sst="all">Все · ${counts.all}</button>`;
    for (const [k, info] of Object.entries(STEAM_STATUSES)) {
      ch += `<button class="chip glass ${steamFilterStatus === k ? 'active' : ''}" data-sst="${k}">
        <span class="dot" style="background:${info.color};color:${info.color}"></span>${info.label} · ${counts[k]}
      </button>`;
    }
    chipsEl.innerHTML = ch;
    chipsEl.querySelectorAll('[data-sst]').forEach((b) => b.addEventListener('click', () => {
      steamFilterStatus = b.dataset.sst;
      renderSteamView();
    }));
  }

  const layoutBtn = $('#btn-steam-layout');
  if (layoutBtn) layoutBtn.classList.toggle('active', steamViewMode === 'feed');

  const q = steamSearch.trim().toLowerCase();
  const filtered = games
    .filter((g) => steamFilterStatus === 'all' || g.status === steamFilterStatus)
    .filter((g) => !q || (g.title || '').toLowerCase().includes(q) || (g.tag || '').toLowerCase().includes(q) || (g.note || '').toLowerCase().includes(q))
    .sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));

  const container = $('#steam-container');
  if (!container) return;
  if (!filtered.length) {
    container.innerHTML = `<div class="empty-state">
      <div class="empty-emoji">🎮</div>
      <h3>Коллекция Steam пуста</h3>
      <p>Нажми <b>«+ Скрин»</b>, чтобы сразу закинуть скриншот из Steam с пометкой <b>«Скачано»</b> или <b>«Библиотека»</b>.</p>
    </div>`;
    return;
  }

  const cls = steamViewMode === 'feed' ? 'steam-feed' : 'steam-grid';
  container.innerHTML = `<div class="${cls}">
    ${filtered.map((g) => {
      const st = STEAM_STATUSES[g.status] || STEAM_STATUSES.library;
      const cover = g.photos?.[0] || createSteamPlaceholder(g.title, g.status);
      const countPhotos = g.photos?.length || 0;
      const appId = extractSteamAppId(g.url);
      return `<article class="steam-card glass" data-game-id="${esc(g.id)}">
        <div class="steam-cover" data-steam-zoom="${esc(g.id)}">
          <img src="${cover}" alt="${esc(g.title)}" loading="lazy" />
          <button type="button" class="steam-status-pill" data-cycle-game="${esc(g.id)}" style="--st-col:${st.color}" title="Сменить статус">
            <span class="dot" style="background:${st.color}"></span>${st.label}
          </button>
          ${countPhotos > 1 ? `<span class="steam-photo-cnt">${countPhotos} фото</span>` : ''}
        </div>
        <div class="steam-card-body" data-edit-game="${esc(g.id)}">
          <div class="steam-title">${esc(g.title || 'Без названия')}</div>
          <div class="steam-meta-row">
            ${g.tag ? `<span class="steam-tag">${esc(g.tag)}</span>` : ''}
            ${g.hours ? `<span class="steam-hours">${esc(g.hours)} ч.</span>` : ''}
            ${appId ? `<span class="steam-appid">#${esc(appId)}</span>` : ''}
          </div>
          ${g.note ? `<div class="steam-note">${esc(g.note)}</div>` : ''}
        </div>
      </article>`;
    }).join('')}
  </div>`;

  container.querySelectorAll('[data-cycle-game]').forEach((btn) => btn.addEventListener('click', async (e) => {
    e.stopPropagation();
    const g = (state.steamGames || []).find((x) => x.id === btn.dataset.cycleGame);
    if (!g) return;
    const keys = Object.keys(STEAM_STATUSES);
    const next = keys[(keys.indexOf(g.status) + 1) % keys.length];
    g.status = next;
    g.updatedAt = Date.now();
    await persist();
    renderSteamView();
    showToast(`${g.title}: ${STEAM_STATUSES[next].label}`);
  }));

  container.querySelectorAll('[data-edit-game]').forEach((el) => el.addEventListener('click', () => {
    const g = (state.steamGames || []).find((x) => x.id === el.dataset.editGame);
    if (g) openSteamGameEditor(g);
  }));

  container.querySelectorAll('[data-steam-zoom]').forEach((el) => el.addEventListener('click', () => {
    const g = (state.steamGames || []).find((x) => x.id === el.dataset.steamZoom);
    if (!g) return;
    if (g.photos?.length) {
      $('#lightbox-img').src = g.photos[0];
      $('#lightbox-caption').textContent = `${g.title} · ${(STEAM_STATUSES[g.status] || STEAM_STATUSES.library).label}`;
      $('#lightbox').classList.remove('hidden');
    } else {
      openSteamGameEditor(g);
    }
  }));
}

function openSteamGameEditor(existing = null, preset = {}) {
  const isNew = !existing;
  steamEditorCtx = {
    existing,
    status: existing?.status || preset.status || 'downloaded',
    photos: existing ? [...(existing.photos || [])] : [...(preset.photos || [])]
  };

  const renderPhotos = () => {
    const el = $('#sg-photos');
    if (!el) return;
    el.innerHTML = steamEditorCtx.photos.map((src, i) => `
      <div class="editor-photo-item"><img src="${src}" alt=""/><button type="button" data-sg-del="${i}">×</button></div>`).join('')
      + (steamEditorCtx.photos.length < 4
        ? `<button type="button" class="editor-photo-add" id="sg-add-photo"><span style="font-size:20px;line-height:1">+</span><span>Скрин</span></button>`
        : '');
    el.querySelectorAll('[data-sg-del]').forEach((b) => b.addEventListener('click', () => {
      steamEditorCtx.photos.splice(Number(b.dataset.sgDel), 1);
      renderPhotos();
    }));
    $('#sg-add-photo')?.addEventListener('click', () => $('#sg-file-input').click());
  };

  openModal(`
    <h2 class="sheet-title">${isNew ? 'Добавить в Steam' : 'Редактировать игру'}</h2>
    <div class="field"><label>Название игры или подборки</label><input id="sg-title" type="text" value="${esc(existing?.title || preset.title || '')}" placeholder="Например: Cyberpunk 2077, Коллекция Экшн…" /></div>
    <div class="field">
      <label>Статус в Steam</label>
      <div class="seg-row" id="sg-status-seg">
        ${Object.entries(STEAM_STATUSES).map(([k, v]) => `<button type="button" class="seg-btn ${steamEditorCtx.status === k ? 'active' : ''}" data-sg-st="${k}">${v.label}</button>`).join('')}
      </div>
    </div>
    <div class="field-row">
      <div class="field"><label>Раздел / тег</label><input id="sg-tag" type="text" value="${esc(existing?.tag || '')}" placeholder="Шутер, Хоррор, Скрин…" /></div>
      <div class="field narrow"><label>Часов</label><input id="sg-hours" type="number" inputmode="decimal" value="${existing?.hours || ''}" placeholder="0" /></div>
    </div>
    <div class="field"><label>Ссылка Steam (необязательно)</label><input id="sg-url" type="text" value="${esc(existing?.url || '')}" placeholder="https://store.steampowered.com/app/…" /></div>
    <div class="field">
      <label>Скриншоты Steam (до 4 шт.)</label>
      <div class="editor-photos" id="sg-photos"></div>
      <button type="button" class="btn btn-secondary" id="sg-open-collage" style="height:36px;width:100%;font-size:12.5px;margin-top:8px">⇆ Коллаж: склеить и отзеркалить скрины</button>
      <input id="sg-file-input" type="file" accept="image/*" multiple class="hidden" />
    </div>
    <div class="field"><label>Подпись / заметка</label><textarea id="sg-note" placeholder="Скачано, моды, впечатления…">${esc(existing?.note || preset.note || '')}</textarea></div>
    <div class="btn-row">
      ${!isNew ? `<button type="button" class="btn btn-danger" id="sg-delete" style="flex:0 0 92px">Удалить</button>` : ''}
      <button type="button" class="btn btn-primary" id="sg-save">Сохранить</button>
    </div>
  `);

  renderPhotos();
  $('#sg-status-seg').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
    steamEditorCtx.status = b.dataset.sgSt;
    $('#sg-status-seg').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
  }));
  $('#sg-file-input').addEventListener('change', async (e) => {
    const pp = PHOTO_PRESETS[state.settings.photoPreset || 'high'] || PHOTO_PRESETS.high;
    for (const f of Array.from(e.target.files || []).slice(0, 4 - steamEditorCtx.photos.length)) {
      try { steamEditorCtx.photos.push(await compressImageFile(f, pp.maxDim, pp.quality)); }
      catch (err) { showToast(err.message); }
    }
    e.target.value = '';
    renderPhotos();
  });
  $('#sg-open-collage').addEventListener('click', () => {
    openCollageStudio({
      initialPhotos: steamEditorCtx.photos,
      title: 'Коллаж Steam',
      onSave: (dataUrl, mode) => {
        if (mode === 'replace') steamEditorCtx.photos = [dataUrl];
        else if (steamEditorCtx.photos.length < 4) steamEditorCtx.photos.push(dataUrl);
        else steamEditorCtx.photos[0] = dataUrl;
        renderPhotos();
        showToast('Коллаж добавлен');
      }
    });
  });
  $('#sg-delete')?.addEventListener('click', async () => {
    if (!confirm(`Удалить «${existing.title}» из Steam?`)) return;
    state.steamGames = (state.steamGames || []).filter((x) => x.id !== existing.id);
    await persist(); closeModal(); renderSteamView(); showToast('Удалено из Steam');
  });
  $('#sg-save').addEventListener('click', async () => {
    state.steamGames = state.steamGames || [];
    const payload = {
      id: existing ? existing.id : uid('steam'),
      title: $('#sg-title').value.trim() || 'Игра Steam',
      status: steamEditorCtx.status,
      tag: $('#sg-tag').value.trim(),
      hours: $('#sg-hours').value.trim(),
      url: $('#sg-url').value.trim(),
      note: $('#sg-note').value.trim(),
      photos: steamEditorCtx.photos,
      createdAt: existing ? existing.createdAt : Date.now(),
      updatedAt: Date.now()
    };
    if (existing) {
      const idx = state.steamGames.findIndex((x) => x.id === existing.id);
      if (idx >= 0) state.steamGames[idx] = payload;
    } else {
      state.steamGames.unshift(payload);
    }
    await persist();
    closeModal();
    renderSteamView();
    showToast(existing ? 'Сохранено в Steam' : 'Добавлено в Steam');
  });
}
