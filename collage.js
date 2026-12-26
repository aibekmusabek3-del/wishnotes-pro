/* Banto — Студия коллажей: склейка, расстановка порознь и зеркалирование (100% оффлайн Canvas) */
let collageState = null;

function makeDemoMechaDataUrl(title, sub, color1, color2, facingRight = true) {
  const dir = facingRight ? 1 : -1;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 700">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${color1}"/>
        <stop offset="100%" stop-color="#0b0d1a"/>
      </linearGradient>
    </defs>
    <rect width="600" height="700" rx="28" fill="url(#bg)"/>
    <g transform="translate(300,330) scale(${dir},1)">
      <path d="M-90,-150 L-20,-210 L40,-180 L110,-230 L70,-120 L130,-40 L75,15 L110,160 L20,160 L0,60 L-25,160 L-100,160 L-70,10 L-120,-60 Z" fill="${color2}" fill-opacity="0.92"/>
      <polygon points="35,-145 95,-125 45,-105" fill="#fff7d6"/>
      <path d="M-15,-45 L145,-125 L155,-105 L-5,-15 Z" fill="#f8fafc" fill-opacity="0.88"/>
    </g>
    <text x="300" y="590" fill="#ffffff" font-family="sans-serif" font-size="38" font-weight="800" text-anchor="middle">${title}</text>
    <text x="300" y="632" fill="#cbd5e1" font-family="sans-serif" font-size="22" text-anchor="middle">${sub}</text>
  </svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

function loadImgElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Не удалось загрузить фото'));
    img.src = src;
  });
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function getCollageCanvasSize(layout, count) {
  if (layout === 'col') return { w: 1080, h: count <= 2 ? 1440 : 1820 };
  if (layout === 'grid') return { w: 1280, h: 1280 };
  if (layout === 'apart') return { w: 1680, h: 860 };
  if (count >= 4) return { w: 1920, h: 720 };
  if (count === 3) return { w: 1800, h: 780 };
  return { w: 1600, h: 900 };
}

function computeCollageRects(cw, ch, count, layout, pad, gap) {
  const n = Math.max(1, count);
  const iw = Math.max(40, cw - pad * 2);
  const ih = Math.max(40, ch - pad * 2);

  if (layout === 'col') {
    const slotH = (ih - gap * (n - 1)) / n;
    return Array.from({ length: n }, (_, i) => ({
      x: pad,
      y: pad + i * (slotH + gap),
      w: iw,
      h: Math.max(20, slotH)
    }));
  }

  if (layout === 'grid' && n >= 2) {
    const cols = 2;
    const rows = Math.ceil(n / 2);
    const slotW = (iw - gap * (cols - 1)) / cols;
    const slotH = (ih - gap * (rows - 1)) / rows;
    return Array.from({ length: n }, (_, i) => {
      const r = Math.floor(i / 2);
      const c = i % 2;
      const isOddLast = n % 2 === 1 && i === n - 1;
      return {
        x: isOddLast ? pad + (iw - slotW) / 2 : pad + c * (slotW + gap),
        y: pad + r * (slotH + gap),
        w: Math.max(20, slotW),
        h: Math.max(20, slotH)
      };
    });
  }

  // row / apart
  const slotW = (iw - gap * (n - 1)) / n;
  return Array.from({ length: n }, (_, i) => ({
    x: pad + i * (slotW + gap),
    y: pad,
    w: Math.max(20, slotW),
    h: ih
  }));
}

function paintCollageBackground(ctx, cw, ch, bgKey) {
  ctx.clearRect(0, 0, cw, ch);
  if (bgKey === 'transparent') return;
  if (bgKey === 'aurora') {
    const g = ctx.createLinearGradient(0, 0, cw, ch);
    g.addColorStop(0, '#1e1142');
    g.addColorStop(0.5, '#0b1936');
    g.addColorStop(1, '#2d1230');
    ctx.fillStyle = g;
  } else if (bgKey === 'crimson') {
    const g = ctx.createLinearGradient(0, 0, cw, ch);
    g.addColorStop(0, '#3a0d1c');
    g.addColorStop(0.5, '#0e0a15');
    g.addColorStop(1, '#311a0c');
    ctx.fillStyle = g;
  } else if (bgKey === 'light') {
    ctx.fillStyle = '#f3f4f8';
  } else if (bgKey === 'slate') {
    ctx.fillStyle = '#1b2034';
  } else {
    ctx.fillStyle = '#090913';
  }
  ctx.fillRect(0, 0, cw, ch);
}

function renderCollageCanvas() {
  const c = document.getElementById('cs-canvas');
  if (!c || !collageState) return;
  const st = collageState;
  const ctx = c.getContext('2d');
  const { w: cw, h: ch } = getCollageCanvasSize(st.layout, st.slots.length);
  c.width = cw;
  c.height = ch;

  c.classList.toggle('is-transparent', st.bg === 'transparent');
  paintCollageBackground(ctx, cw, ch, st.bg);

  if (!st.slots.length) {
    ctx.fillStyle = st.bg === 'light' ? '#475569' : '#9aa0c8';
    ctx.font = '600 38px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Добавь 2–4 фото для склейки', cw / 2, ch / 2 - 10);
    ctx.font = '400 24px sans-serif';
    ctx.fillText('Можно отзеркалить и разнести порознь', cw / 2, ch / 2 + 34);
    return;
  }

  const rects = computeCollageRects(cw, ch, st.slots.length, st.layout, st.pad, st.gap);

  st.slots.forEach((slot, i) => {
    const r = rects[i];
    if (!r || !slot.img) return;
    ctx.save();
    roundRectPath(ctx, r.x, r.y, r.w, r.h, st.radius);
    ctx.clip();

    if (st.bg !== 'transparent' && st.slotTint) {
      ctx.fillStyle = st.bg === 'light' ? 'rgba(15,23,42,0.05)' : 'rgba(255,255,255,0.045)';
      ctx.fillRect(r.x, r.y, r.w, r.h);
    }

    const cx = r.x + r.w / 2 + (slot.ox || 0);
    const cy = r.y + r.h / 2 + (slot.oy || 0);
    ctx.translate(cx, cy);
    ctx.scale((slot.flipX ? -1 : 1) * (slot.scale || 1), (slot.flipY ? -1 : 1) * (slot.scale || 1));

    const iw = slot.img.naturalWidth || slot.img.width || 1;
    const ih = slot.img.naturalHeight || slot.img.height || 1;
    const baseScale = st.fit === 'cover' ? Math.max(r.w / iw, r.h / ih) : Math.min(r.w / iw, r.h / ih);
    const dw = iw * baseScale;
    const dh = ih * baseScale;
    ctx.drawImage(slot.img, -dw / 2, -dh / 2, dw, dh);
    ctx.restore();

    if (i === st.selected && st.showSelHint) {
      ctx.save();
      roundRectPath(ctx, r.x, r.y, r.w, r.h, st.radius);
      ctx.strokeStyle = 'rgba(245,184,46,0.55)';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.restore();
    }
  });

  // Divider between 2 items in row / apart
  if ((st.layout === 'row' || st.layout === 'apart') && st.slots.length === 2 && st.divider !== 'none') {
    const midX = cw / 2;
    ctx.save();
    if (st.divider === 'line') {
      ctx.strokeStyle = st.bg === 'light' ? 'rgba(15,23,42,0.22)' : 'rgba(255,255,255,0.28)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(midX, st.pad + 20);
      ctx.lineTo(midX, ch - st.pad - 20);
      ctx.stroke();
    } else if (st.divider === 'vs') {
      ctx.fillStyle = st.bg === 'light' ? '#111827' : '#f5b82e';
      ctx.beginPath();
      ctx.arc(midX, ch / 2, 44, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = st.bg === 'light' ? '#ffffff' : '#111018';
      ctx.font = '900 32px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('VS', midX, ch / 2 + 2);
    }
    ctx.restore();
  }
}

function exportCollageDataUrl(forDownload = false) {
  if (!collageState || !collageState.slots.length) return null;
  const prevHint = collageState.showSelHint;
  collageState.showSelHint = false;
  renderCollageCanvas();
  const c = document.getElementById('cs-canvas');
  let mime = collageState.bg === 'transparent' ? 'image/png' : (forDownload ? 'image/png' : 'image/webp');
  let url = c.toDataURL(mime, 0.9);
  if (!forDownload && mime === 'image/webp' && !url.startsWith('data:image/webp')) {
    url = c.toDataURL('image/jpeg', 0.9);
  }
  collageState.showSelHint = prevHint;
  renderCollageCanvas();
  return url;
}

function renderCollageSlotsBar() {
  const bar = document.getElementById('cs-slots');
  const panel = document.getElementById('cs-slot-controls');
  if (!bar || !panel || !collageState) return;
  const st = collageState;

  const chips = st.slots.map((s, i) => `
    <button type="button" class="cs-slot-chip ${i === st.selected ? 'active' : ''}" data-cs-sel="${i}">
      <img src="${s.src}" alt="" style="transform:scale(${s.flipX ? -1 : 1},${s.flipY ? -1 : 1})" />
      <span>#${i + 1}${s.flipX ? ' ⇆' : ''}</span>
    </button>`).join('');
  const addBtn = st.slots.length < 4
    ? `<button type="button" class="cs-slot-add" id="cs-add-file">+ Фото</button>`
    : '';
  const demoBtn = st.slots.length === 0
    ? `<button type="button" class="cs-slot-add" id="cs-add-demo">Демо</button>`
    : '';
  bar.innerHTML = chips + addBtn + demoBtn;

  bar.querySelectorAll('[data-cs-sel]').forEach((b) => b.addEventListener('click', () => {
    st.selected = Number(b.dataset.csSel);
    renderCollageSlotsBar();
    renderCollageCanvas();
  }));
  document.getElementById('cs-add-file')?.addEventListener('click', () => document.getElementById('cs-file-input')?.click());
  document.getElementById('cs-add-demo')?.addEventListener('click', async () => {
    const d1 = makeDemoMechaDataUrl('BARBATOS', 'Gundam: IBO', '#2a1230', '#f5b82e', true);
    const d2 = makeDemoMechaDataUrl('BAEL', 'Gundam: IBO', '#10243d', '#60a5fa', true);
    await addCollageSources([d1, d2]);
    st.layout = 'apart';
    st.gap = 120;
    if (st.slots[1]) st.slots[1].flipX = true;
    syncCollageGlobalInputs();
    renderCollageSlotsBar();
    renderCollageCanvas();
  });

  const sel = st.slots[st.selected];
  if (!sel) {
    panel.innerHTML = `<div class="budget-sub" style="text-align:center;padding:6px 0">Добавь 2–4 скриншота с телефона, из списков или нажми <b>«Демо»</b>.</div>`;
    return;
  }

  panel.innerHTML = `
    <div class="cs-act-row">
      <button type="button" class="seg-btn ${sel.flipX ? 'active' : ''}" id="cs-flipx">⇆ Отзеркалить</button>
      <button type="button" class="seg-btn ${sel.flipY ? 'active' : ''}" id="cs-flipy">⇅ Верх/низ</button>
      <button type="button" class="seg-btn cs-narrow" id="cs-move-l" ${st.selected === 0 ? 'disabled' : ''}>←</button>
      <button type="button" class="seg-btn cs-narrow" id="cs-move-r" ${st.selected >= st.slots.length - 1 ? 'disabled' : ''}>→</button>
      <button type="button" class="seg-btn cs-narrow cs-del" id="cs-remove-slot">×</button>
    </div>
    <div class="cs-sliders-mini">
      <div class="range-row"><span class="cs-lbl">Масштаб</span><input id="cs-scale" type="range" min="50" max="220" value="${Math.round((sel.scale || 1) * 100)}" /><span class="range-val" id="cs-scale-v">${Math.round((sel.scale || 1) * 100)}%</span></div>
      <div class="range-row"><span class="cs-lbl">Сдвиг ↔</span><input id="cs-ox" type="range" min="-220" max="220" value="${sel.ox || 0}" /><span class="range-val" id="cs-ox-v">${sel.ox || 0}</span></div>
      <div class="range-row"><span class="cs-lbl">Сдвиг ↕</span><input id="cs-oy" type="range" min="-180" max="180" value="${sel.oy || 0}" /><span class="range-val" id="cs-oy-v">${sel.oy || 0}</span></div>
    </div>
  `;

  document.getElementById('cs-flipx').addEventListener('click', () => {
    sel.flipX = !sel.flipX;
    renderCollageSlotsBar();
    renderCollageCanvas();
  });
  document.getElementById('cs-flipy').addEventListener('click', () => {
    sel.flipY = !sel.flipY;
    renderCollageSlotsBar();
    renderCollageCanvas();
  });
  document.getElementById('cs-move-l').addEventListener('click', () => {
    if (st.selected <= 0) return;
    const i = st.selected;
    [st.slots[i - 1], st.slots[i]] = [st.slots[i], st.slots[i - 1]];
    st.selected = i - 1;
    renderCollageSlotsBar();
    renderCollageCanvas();
  });
  document.getElementById('cs-move-r').addEventListener('click', () => {
    if (st.selected >= st.slots.length - 1) return;
    const i = st.selected;
    [st.slots[i + 1], st.slots[i]] = [st.slots[i], st.slots[i + 1]];
    st.selected = i + 1;
    renderCollageSlotsBar();
    renderCollageCanvas();
  });
  document.getElementById('cs-remove-slot').addEventListener('click', () => {
    st.slots.splice(st.selected, 1);
    st.selected = Math.max(0, Math.min(st.selected, st.slots.length - 1));
    renderCollageSlotsBar();
    renderCollageCanvas();
  });
  document.getElementById('cs-scale').addEventListener('input', (e) => {
    sel.scale = Number(e.target.value) / 100;
    document.getElementById('cs-scale-v').textContent = e.target.value + '%';
    renderCollageCanvas();
  });
  document.getElementById('cs-ox').addEventListener('input', (e) => {
    sel.ox = Number(e.target.value);
    document.getElementById('cs-ox-v').textContent = String(sel.ox);
    renderCollageCanvas();
  });
  document.getElementById('cs-oy').addEventListener('input', (e) => {
    sel.oy = Number(e.target.value);
    document.getElementById('cs-oy-v').textContent = String(sel.oy);
    renderCollageCanvas();
  });
}

function syncCollageGlobalInputs() {
  if (!collageState) return;
  const st = collageState;
  const gapInp = document.getElementById('cs-gap');
  const padInp = document.getElementById('cs-pad');
  const radInp = document.getElementById('cs-rad');
  if (gapInp) { gapInp.value = String(st.gap); document.getElementById('cs-gap-v').textContent = st.gap + 'px'; }
  if (padInp) { padInp.value = String(st.pad); document.getElementById('cs-pad-v').textContent = st.pad + 'px'; }
  if (radInp) { radInp.value = String(st.radius); document.getElementById('cs-rad-v').textContent = st.radius + 'px'; }
  document.querySelectorAll('#cs-layout-seg button').forEach((b) => b.classList.toggle('active', b.dataset.lay === st.layout));
  document.querySelectorAll('#cs-fit-seg button').forEach((b) => b.classList.toggle('active', b.dataset.fit === st.fit));
  document.querySelectorAll('#cs-div-seg button').forEach((b) => b.classList.toggle('active', b.dataset.div === st.divider));
  document.querySelectorAll('#cs-bg-row button').forEach((b) => b.classList.toggle('active', b.dataset.bg === st.bg));
}

async function addCollageSources(srcs) {
  if (!collageState) return;
  for (const src of srcs) {
    if (collageState.slots.length >= 4) break;
    try {
      const img = await loadImgElement(src);
      collageState.slots.push({ src, img, flipX: false, flipY: false, scale: 1, ox: 0, oy: 0 });
    } catch (err) {
      showToast(err.message);
    }
  }
  collageState.selected = Math.max(0, Math.min(collageState.selected, collageState.slots.length - 1));
  renderCollageSlotsBar();
  renderCollageCanvas();
}

function collectAllListPhotos() {
  const out = [];
  if (!state?.lists) return out;
  for (const l of state.lists) {
    for (const it of l.items) {
      for (const p of it.photos || []) {
        if (p) out.push({ src: p, label: it.title || l.title });
      }
    }
  }
  return out;
}

function closeCollageStudio() {
  const ov = document.getElementById('collage-overlay');
  if (ov) {
    ov.classList.add('hidden');
    ov.innerHTML = '';
  }
  collageState = null;
}

async function openCollageStudio({ initialPhotos = [], onSave = null, title = 'Студия коллажей' } = {}) {
  const ov = document.getElementById('collage-overlay');
  if (!ov) return;

  collageState = {
    slots: [],
    selected: 0,
    layout: 'row',
    fit: 'contain',
    divider: 'none',
    bg: 'obsidian',
    gap: 48,
    pad: 32,
    radius: 22,
    slotTint: true,
    showSelHint: true,
    onSave
  };

  ov.innerHTML = `
    <div class="cs-shell">
      <header class="top-bar cs-top">
        <button type="button" class="icon-btn glass" id="cs-close" aria-label="Закрыть">
          <svg viewBox="0 0 24 24"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>
        </button>
        <div class="top-title-wrap" style="text-align:center">
          <h2 class="cs-title">${esc(title)}</h2>
          <span class="page-subtitle">Склейка, отступ порознь, зеркало</span>
        </div>
        <button type="button" class="icon-btn glass" id="cs-pick-existing" title="Выбрать из списков" aria-label="Из списков">
          <svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2.5"/><circle cx="9" cy="10" r="1.5"/><path d="M21 15l-5-5-6 6"/></svg>
        </button>
      </header>

      <div class="cs-canvas-wrap glass">
        <canvas id="cs-canvas"></canvas>
      </div>

      <div class="cs-scroll">
        <div id="cs-picker-drawer" class="cs-picker hidden glass"></div>

        <div class="cs-slots-row" id="cs-slots"></div>
        <div class="settings-card cs-card" id="cs-slot-controls"></div>

        <div class="settings-card cs-card">
          <div class="settings-group-title">Расположение и расстояние</div>
          <div class="seg-row" id="cs-layout-seg" style="margin-bottom:8px">
            <button type="button" class="seg-btn active" data-lay="row">Рядом</button>
            <button type="button" class="seg-btn" data-lay="apart">Порознь</button>
            <button type="button" class="seg-btn" data-lay="col">Столбик</button>
            <button type="button" class="seg-btn" data-lay="grid">2×2</button>
          </div>
          <div class="range-row"><span class="cs-lbl">Порознь</span><input id="cs-gap" type="range" min="0" max="260" value="48" /><span class="range-val" id="cs-gap-v">48px</span></div>
          <div class="range-row"><span class="cs-lbl">Поля</span><input id="cs-pad" type="range" min="0" max="110" value="32" /><span class="range-val" id="cs-pad-v">32px</span></div>
          <div class="range-row"><span class="cs-lbl">Углы</span><input id="cs-rad" type="range" min="0" max="72" value="22" /><span class="range-val" id="cs-rad-v">22px</span></div>

          <div class="cs-inline-row">
            <div class="seg-row" id="cs-fit-seg" style="flex:1.15">
              <button type="button" class="seg-btn active" data-fit="contain">Целиком</button>
              <button type="button" class="seg-btn" data-fit="cover">Заполнить</button>
            </div>
            <div class="seg-row" id="cs-div-seg" style="flex:1">
              <button type="button" class="seg-btn active" data-div="none">Нет</button>
              <button type="button" class="seg-btn" data-div="line">|</button>
              <button type="button" class="seg-btn" data-div="vs">VS</button>
            </div>
          </div>

          <div class="cs-bg-row" id="cs-bg-row">
            <button type="button" class="cs-bg-sw active" data-bg="obsidian" title="OLED тёмный" style="background:#090913"></button>
            <button type="button" class="cs-bg-sw" data-bg="slate" title="Графит" style="background:#1b2034"></button>
            <button type="button" class="cs-bg-sw" data-bg="aurora" title="Aurora градиент" style="background:linear-gradient(135deg,#2d1863,#0b254a,#4c1842)"></button>
            <button type="button" class="cs-bg-sw" data-bg="crimson" title="Crimson градиент" style="background:linear-gradient(135deg,#5a1326,#100b18,#5a2c10)"></button>
            <button type="button" class="cs-bg-sw" data-bg="light" title="Светлый" style="background:#f3f4f8"></button>
            <button type="button" class="cs-bg-sw cs-bg-alpha" data-bg="transparent" title="Прозрачный PNG"></button>
          </div>
        </div>
      </div>

      <div class="cs-footer glass-strong">
        <button type="button" class="btn btn-secondary" id="cs-download">PNG ↓</button>
        ${onSave ? `<button type="button" class="btn btn-secondary" id="cs-save-replace">Заменить все</button>` : ''}
        <button type="button" class="btn btn-primary" id="cs-save-main">${onSave ? 'В товар' : 'Готово (PNG)'}</button>
      </div>
      <input id="cs-file-input" type="file" accept="image/*" multiple class="hidden" />
    </div>
  `;
  ov.classList.remove('hidden');

  document.getElementById('cs-close').addEventListener('click', closeCollageStudio);

  document.getElementById('cs-pick-existing').addEventListener('click', () => {
    const dr = document.getElementById('cs-picker-drawer');
    if (!dr.classList.contains('hidden')) { dr.classList.add('hidden'); return; }
    const photos = collectAllListPhotos();
    if (!photos.length) {
      dr.innerHTML = `<div class="budget-sub">В списках пока нет загруженных фото — нажми <b>«+ Фото»</b> или <b>«Демо»</b>.</div>`;
    } else {
      dr.innerHTML = `<div class="cs-picker-grid">${photos.map((p, i) => `<button type="button" class="cs-pick-thumb" data-pi="${i}" title="${esc(p.label)}"><img src="${p.src}" alt=""/></button>`).join('')}</div>`;
      dr.querySelectorAll('[data-pi]').forEach((b) => b.addEventListener('click', async () => {
        if (collageState.slots.length >= 4) return showToast('Макс. 4 фото в коллаже');
        await addCollageSources([photos[Number(b.dataset.pi)].src]);
        dr.classList.add('hidden');
      }));
    }
    dr.classList.remove('hidden');
  });

  document.getElementById('cs-file-input').addEventListener('change', async (e) => {
    const pp = PHOTO_PRESETS[state.settings.photoPreset || 'high'] || PHOTO_PRESETS.high;
    const files = Array.from(e.target.files || []).slice(0, Math.max(0, 4 - collageState.slots.length));
    e.target.value = '';
    const srcs = [];
    for (const f of files) {
      try { srcs.push(await compressImageFile(f, pp.maxDim, pp.quality)); }
      catch (err) { showToast(err.message); }
    }
    if (srcs.length) await addCollageSources(srcs);
  });

  document.querySelectorAll('#cs-layout-seg button').forEach((b) => b.addEventListener('click', () => {
    collageState.layout = b.dataset.lay;
    if (b.dataset.lay === 'apart') collageState.gap = Math.max(collageState.gap, 130);
    else if (b.dataset.lay === 'row' && collageState.gap > 100) collageState.gap = 36;
    syncCollageGlobalInputs();
    renderCollageCanvas();
  }));
  document.querySelectorAll('#cs-fit-seg button').forEach((b) => b.addEventListener('click', () => {
    collageState.fit = b.dataset.fit;
    syncCollageGlobalInputs();
    renderCollageCanvas();
  }));
  document.querySelectorAll('#cs-div-seg button').forEach((b) => b.addEventListener('click', () => {
    collageState.divider = b.dataset.div;
    syncCollageGlobalInputs();
    renderCollageCanvas();
  }));
  document.querySelectorAll('#cs-bg-row button').forEach((b) => b.addEventListener('click', () => {
    collageState.bg = b.dataset.bg;
    syncCollageGlobalInputs();
    renderCollageCanvas();
  }));

  document.getElementById('cs-gap').addEventListener('input', (e) => {
    collageState.gap = Number(e.target.value);
    document.getElementById('cs-gap-v').textContent = collageState.gap + 'px';
    renderCollageCanvas();
  });
  document.getElementById('cs-pad').addEventListener('input', (e) => {
    collageState.pad = Number(e.target.value);
    document.getElementById('cs-pad-v').textContent = collageState.pad + 'px';
    renderCollageCanvas();
  });
  document.getElementById('cs-rad').addEventListener('input', (e) => {
    collageState.radius = Number(e.target.value);
    document.getElementById('cs-rad-v').textContent = collageState.radius + 'px';
    renderCollageCanvas();
  });

  const downloadPng = () => {
    const url = exportCollageDataUrl(true);
    if (!url) return showToast('Сначала добавь фото');
    const a = document.createElement('a');
    a.href = url;
    a.download = `wishnotes-collage-${Date.now()}.png`;
    a.click();
    showToast('Коллаж скачан (PNG)');
  };
  document.getElementById('cs-download').addEventListener('click', downloadPng);
  document.getElementById('cs-save-replace')?.addEventListener('click', () => {
    const url = exportCollageDataUrl(false);
    if (!url) return showToast('Сначала добавь фото');
    onSave?.(url, 'replace');
    closeCollageStudio();
  });
  document.getElementById('cs-save-main').addEventListener('click', () => {
    const url = exportCollageDataUrl(false);
    if (!url) return showToast('Сначала добавь фото');
    if (onSave) {
      onSave(url, 'add');
      closeCollageStudio();
    } else {
      downloadPng();
    }
  });

  if (initialPhotos && initialPhotos.length) {
    await addCollageSources(initialPhotos.slice(0, 4));
  } else {
    renderCollageSlotsBar();
    renderCollageCanvas();
  }
}
