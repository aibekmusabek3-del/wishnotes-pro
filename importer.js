/* Banto — Импорт заметок и скриншотов в структурированные карточки (AI Vision + оффлайн-парсер текста) */
let importerFiles = []; // [{ dataUrl, name, mime }]
let importerParsed = null; // { target: 'list'|'steam', listTitle, typeId, items[], steamGames[] }
let importerTab = 'shots'; // 'shots' | 'text'

function parseNotesTextBlock(rawText, state) {
  const lines = String(rawText || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return { target: 'list', listTitle: 'Импорт из заметок', typeId: state.types[0]?.id || '', items: [], steamGames: [] };

  const joinedLow = rawText.toLowerCase();
  const isSteam = /\bsteam\b|скачан[оа]?|библиотека\s+steam/i.test(joinedLow) && !/₸|¥|\$|₽|юан|тенге|pinduoduo|kaspi/i.test(joinedLow);

  if (isSteam) {
    let curStatus = 'library';
    const steamGames = [];
    for (const line of lines) {
      if (/^скачан[оа]?[:\s]*$/i.test(line)) { curStatus = 'downloaded'; continue; }
      if (/^библиотека[:\s]*$/i.test(line)) { curStatus = 'library'; continue; }
      if (/^пройден[оа]?[:\s]*$/i.test(line)) { curStatus = 'completed'; continue; }
      if (/^(вишлист|хочу)[:\s]*$/i.test(line)) { curStatus = 'wishlist'; continue; }
      if (/^steam\b/i.test(line) && line.length < 22) continue;
      const cleaned = line.replace(/^[\d.)\-•*]+\s*/, '').trim();
      if (!cleaned) continue;
      const urlM = cleaned.match(/https?:\/\/[^\s"'<>]+/i);
      const url = urlM ? urlM[0] : '';
      const title = cleaned.replace(url, '').replace(/\s+/g, ' ').trim();
      if (title) steamGames.push({ title, status: curStatus, tag: 'Steam', hours: '', url, note: 'Импортировано из заметок' });
    }
    return { target: 'steam', listTitle: 'Steam', typeId: '', items: [], steamGames };
  }

  let listTitle = 'Импорт из заметок';
  let startIdx = 0;
  // First line treated as title if it has no leading numbering, no price, and no URL
  if (lines.length > 1 && !/^[\d.)\-•*]/.test(lines[0]) && !/https?:\/\//i.test(lines[0]) && !/\d+\s*(¥|₸|\$|₽|к|k|тыс|юан|тг)/i.test(lines[0])) {
    listTitle = lines[0].slice(0, 60);
    startIdx = 1;
  }

  const items = [];
  let lastItem = null;
  for (let i = startIdx; i < lines.length; i++) {
    const raw = lines[i];
    // Standalone URL attaches to previous item
    if (/^https?:\/\/\S+$/i.test(raw) && lastItem) {
      lastItem.links = lastItem.links || [];
      lastItem.links.push({ id: uid('lnk'), label: detectStore(raw).label, url: raw });
      continue;
    }
    const stripped = raw.replace(/^(\d+[.)\-]\s*|[-•*]\s*)/, '').trim();
    if (!stripped) continue;
    const d = parseDraftItemFromText(stripped, state);
    lastItem = {
      title: d.title,
      series: d.series,
      price: d.price,
      currency: d.currency,
      priority: d.priority,
      isCombo: d.isCombo,
      note: d.note,
      links: (d.links || []).filter((l) => l.url)
    };
    items.push(lastItem);
  }

  const guess = parseDraftItemFromText(listTitle + ' ' + rawText.slice(0, 200), state);
  const matchedList = (state.lists || []).find((l) => l.id === guess.listId);
  return {
    target: 'list',
    listTitle,
    typeId: matchedList?.typeId || state.types[0]?.id || '',
    items,
    steamGames: []
  };
}

async function analyzeScreenshotsWithGemini(files, state) {
  const key = (state.settings.geminiApiKey || '').trim();
  if (!key) throw new Error('Добавь Gemini API Key (бесплатный на aistudio.google.com/apikey) или перейди на вкладку «Из текста».');

  const prompt = `Проанализируй все приложенные скриншоты заметок пользователя и преобразуй их в чистый структурированный JSON БЕЗ markdown-обёртки и пояснений.
Если это скриншоты библиотеки/списков игр Steam (есть слова Steam, Скачано, Библиотека, игры), верни:
{"target":"steam","listTitle":"Steam","steamGames":[{"title":"","status":"downloaded|library|completed|wishlist","tag":"","note":""}],"items":[]}
Иначе (список товаров / хотелок / покупок) верни:
{"target":"list","listTitle":"Название списка","items":[{"title":"","series":"","price":0,"currency":"₸|¥|$|₽","priority":"high|medium|low","isCombo":false,"note":"","url":""}],"steamGames":[]}
Правила:
- Сохраняй структуру, порядок и названия как в заметке пользователя.
- Цены извлекай числом без пробелов (150к = 150000).
- Если валюта не указана, ставь "₸".
- Если в тексте видна ссылка (Pinduoduo, Kaspi, WB, Ozon, AliExpress, Steam), запиши её в url.`;

  const parts = [{ text: prompt }];
  for (const f of files) {
    const base64 = f.dataUrl.split(',')[1] || '';
    parts.push({ inlineData: { mimeType: f.mime || 'image/webp', data: base64 } });
  }

  const resp = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(key)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ role: 'user', parts }] })
    }
  );
  if (!resp.ok) throw new Error(`Gemini API: ${describeGeminiHttpError(resp.status)}`);
  const data = await resp.json();
  let txt = extractGeminiText(data);
  txt = txt.replace(/```json\s*/gi, '').replace(/```/g, '').trim();
  const startBrace = txt.indexOf('{');
  const endBrace = txt.lastIndexOf('}');
  if (startBrace >= 0 && endBrace > startBrace) txt = txt.slice(startBrace, endBrace + 1);
  let parsed;
  try {
    parsed = JSON.parse(txt);
  } catch {
    throw new Error('Gemini вернул нераспознаваемый ответ — попробуй ещё раз или вкладку «Из текста»');
  }

  const items = Array.isArray(parsed.items) ? parsed.items.map((it) => ({
    title: String(it.title || 'Товар').trim(),
    series: String(it.series || '').trim(),
    price: Number(it.price) || 0,
    currency: ['₸', '¥', '$', '₽'].includes(it.currency) ? it.currency : '₸',
    priority: ['high', 'medium', 'low'].includes(it.priority) ? it.priority : 'medium',
    isCombo: !!it.isCombo,
    note: String(it.note || '').trim(),
    links: it.url ? [{ id: uid('lnk'), label: detectStore(it.url).label, url: String(it.url).trim() }] : []
  })) : [];

  const steamGames = Array.isArray(parsed.steamGames) ? parsed.steamGames.map((g) => ({
    title: String(g.title || 'Игра').trim(),
    status: ['downloaded', 'library', 'completed', 'wishlist'].includes(g.status) ? g.status : 'library',
    tag: String(g.tag || 'Steam').trim(),
    hours: '',
    url: '',
    note: String(g.note || '').trim()
  })) : [];

  return {
    target: parsed.target === 'steam' || (steamGames.length > 0 && !items.length) ? 'steam' : 'list',
    listTitle: String(parsed.listTitle || 'Импорт из заметок').trim(),
    typeId: state.types[0]?.id || '',
    items,
    steamGames
  };
}

function openNotesImporterModal(startTab = 'shots') {
  importerTab = startTab;
  importerFiles = [];
  importerParsed = null;

  const render = () => {
    const hasKey = !!(state.settings.geminiApiKey || '').trim();

    if (importerParsed) {
      const p = importerParsed;
      const isSteam = p.target === 'steam';
      const rowsHtml = isSteam
        ? p.steamGames.map((g, i) => `
          <label class="imp-row">
            <input type="checkbox" class="imp-chk" data-i="${i}" checked />
            <div class="imp-row-main">
              <b>${esc(g.title)}</b>
              <span>${esc((STEAM_STATUSES[g.status] || STEAM_STATUSES.library).label)}${g.note ? ' · ' + esc(g.note) : ''}</span>
            </div>
          </label>`).join('')
        : p.items.map((it, i) => `
          <label class="imp-row">
            <input type="checkbox" class="imp-chk" data-i="${i}" checked />
            <div class="imp-row-main">
              <b>${esc(it.title)}</b>
              <span>${it.price > 0 ? formatMoney(it.price, it.currency) : 'без цены'}${it.series ? ' · ' + esc(it.series) : ''}${it.links?.length ? ' · ссылка' : ''}</span>
            </div>
          </label>`).join('');

      openModal(`
        <h2 class="sheet-title">Предпросмотр импорта</h2>
        ${!isSteam ? `
          <div class="field"><label>Название списка</label><input id="imp-list-title" type="text" value="${esc(p.listTitle)}" /></div>
          <div class="field"><label>Категория</label><select id="imp-list-type">${state.types.map((t) => `<option value="${esc(t.id)}" ${t.id === p.typeId ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></div>
        ` : `<p class="budget-sub" style="margin:-6px 0 10px">Будет добавлено в отдельную вкладку <b>Steam</b>:</p>`}
        <div class="imp-preview-list">${rowsHtml || '<p class="budget-sub">Ничего не найдено — попробуй уточнить текст.</p>'}</div>
        <p class="budget-sub" style="margin-top:8px">Тяжёлые скрины заметки в Banto не сохраняются — остаются только чистые карточки. Оригиналы в Галерее телефона при желании удали вручную.</p>
        <div class="btn-row">
          <button type="button" class="btn btn-secondary" id="imp-back">Назад</button>
          <button type="button" class="btn btn-primary" id="imp-commit">Создать в Banto</button>
        </div>
      `);

      $('#imp-back').addEventListener('click', () => { importerParsed = null; render(); });
      $('#imp-commit').addEventListener('click', async () => {
        const checkedIdx = new Set($$('.imp-chk:checked').map((c) => Number(c.dataset.i)));
        if (isSteam) {
          const picked = p.steamGames.filter((_, i) => checkedIdx.has(i));
          state.steamGames = state.steamGames || [];
          for (const g of picked.reverse()) {
            state.steamGames.unshift({
              id: uid('steam'), title: g.title, status: g.status, tag: g.tag || 'Steam',
              hours: '', url: g.url || '', note: g.note || '', photos: [],
              createdAt: Date.now(), updatedAt: Date.now()
            });
          }
          importerFiles = []; importerParsed = null;
          await persist(); closeModal(); switchTab('steam');
          showToast(`Добавлено в Steam: ${picked.length}`);
        } else {
          const picked = p.items.filter((_, i) => checkedIdx.has(i));
          const title = $('#imp-list-title').value.trim() || p.listTitle || 'Импорт из заметок';
          const typeId = $('#imp-list-type').value || state.types[0]?.id || '';
          const nl = {
            id: uid('list'), title, typeId, subtype: '', pinned: false, updatedAt: Date.now(),
            items: picked.map((it) => ({
              id: uid('item'), title: it.title, series: it.series || '', isCombo: !!it.isCombo,
              price: Number(it.price) || 0, currency: it.currency || '₸', status: 'saved',
              priority: it.priority || 'medium', note: it.note || '', photos: [],
              links: it.links || [], createdAt: Date.now()
            }))
          };
          state.lists.unshift(nl);
          importerFiles = []; importerParsed = null;
          await persist(); closeModal(); openList(nl.id);
          showToast(`Создан список: ${picked.length} поз. (скриншоты удалены из памяти)`);
        }
      });
      return;
    }

    openModal(`
      <h2 class="sheet-title">Скрины заметок → карточки</h2>
      <div class="seg-row" style="margin-bottom:12px">
        <button type="button" class="seg-btn ${importerTab === 'shots' ? 'active' : ''}" id="imp-tab-shots">Из скринов (AI)</button>
        <button type="button" class="seg-btn ${importerTab === 'text' ? 'active' : ''}" id="imp-tab-text">Из текста (оффлайн)</button>
      </div>

      ${importerTab === 'shots' ? `
        <p class="budget-sub" style="margin:0 0 10px">Загрузи до 10 скринов из Заметок или Steam. ИИ сам перенесёт текст, цены, ссылки и статусы, а сами скриншоты из памяти Banto сразу удалит.</p>
        ${!hasKey ? `
          <div class="field">
            <label>Нужен Gemini API Key (бесплатный на aistudio.google.com/apikey)</label>
            <input id="imp-api-key" type="password" placeholder="Вставь ключ — сохранится только на телефоне" />
          </div>
        ` : `<p class="budget-sub" style="color:var(--ok);margin:-2px 0 8px">Ключ Gemini подключён — можно разбирать скрины.</p>`}
        <div class="editor-photos" id="imp-thumbs">
          ${importerFiles.map((f, i) => `<div class="editor-photo-item"><img src="${f.dataUrl}" alt=""/><button type="button" data-imp-del="${i}">×</button></div>`).join('')}
          ${importerFiles.length < 10 ? `<button type="button" class="editor-photo-add" id="imp-pick-files"><span style="font-size:20px;line-height:1">+</span><span>Скрины</span></button>` : ''}
        </div>
        <input id="imp-file-input" type="file" accept="image/*" multiple class="hidden" />
        <p class="budget-sub" style="margin-top:8px">Важно: браузер не имеет доступа к удалению оригиналов из Галереи телефона — внутри Banto они не сохраняются, а с телефона их можно удалить после проверки.</p>
        <div class="btn-row">
          <button type="button" class="btn btn-secondary" id="imp-cancel">Закрыть</button>
          <button type="button" class="btn btn-primary" id="imp-run-ai">Разобрать с ИИ</button>
        </div>
      ` : `
        <p class="budget-sub" style="margin:0 0 10px">Работает <b>бесплатно и оффлайн</b>: скопируй текст из Заметок (или через Google Объектив) и вставь сюда — приложение само соберёт список или Steam-коллекцию.</p>
        <div class="field">
          <textarea id="imp-raw-text" style="min-height:145px" placeholder="Пример:
Первичные покупки
1. Barbatos Lupus FM 240 юаней Gundam: IBO срочно
2. M.2 SSD + корпус 150к
https://mobile.yangkeduo.com/..."></textarea>
        </div>
        <div class="btn-row">
          <button type="button" class="btn btn-secondary" id="imp-demo-txt">Пример</button>
          <button type="button" class="btn btn-primary" id="imp-parse-txt">Преобразовать</button>
        </div>
      `}
    `);

    $('#imp-tab-shots').addEventListener('click', () => { importerTab = 'shots'; render(); });
    $('#imp-tab-text').addEventListener('click', () => { importerTab = 'text'; render(); });

    if (importerTab === 'shots') {
      $('#imp-cancel').addEventListener('click', closeModal);
      $('#imp-pick-files')?.addEventListener('click', () => $('#imp-file-input').click());
      $('#imp-file-input')?.addEventListener('change', async (e) => {
        for (const f of Array.from(e.target.files || []).slice(0, 10 - importerFiles.length)) {
          try {
            const dataUrl = await compressImageFile(f, 1600, 0.85);
            importerFiles.push({ dataUrl, name: f.name, mime: dataUrl.startsWith('data:image/webp') ? 'image/webp' : 'image/jpeg' });
          } catch (err) { showToast(err.message); }
        }
        e.target.value = '';
        render();
      });
      $('#modal-content').querySelectorAll('[data-imp-del]').forEach((b) => b.addEventListener('click', () => {
        importerFiles.splice(Number(b.dataset.impDel), 1); render();
      }));
      $('#imp-run-ai').addEventListener('click', async () => {
        const inlineKey = $('#imp-api-key')?.value?.trim();
        if (inlineKey) { state.settings.geminiApiKey = inlineKey; await persist(); }
        if (!importerFiles.length) return showToast('Сначала выбери скрины');
        const btn = $('#imp-run-ai');
        btn.disabled = true; btn.textContent = 'Разбираю…';
        try {
          importerParsed = await analyzeScreenshotsWithGemini(importerFiles, state);
          // Immediately clear temporary raw images from RAM after AI parsed them!
          importerFiles = [];
          render();
        } catch (err) {
          btn.disabled = false; btn.textContent = 'Разобрать с ИИ';
          showToast(err.message);
        }
      });
    } else {
      $('#imp-demo-txt').addEventListener('click', () => {
        $('#imp-raw-text').value = 'Gundam покупки\n1. Barbatos Lupus FM 240 юаней Gundam: IBO срочно\n2. Bael HG 160¥ Gundam: IBO\n3. Сет M.2 SSD + корпус 150к';
      });
      $('#imp-parse-txt').addEventListener('click', () => {
        const txt = $('#imp-raw-text').value.trim();
        if (!txt) return showToast('Вставь текст заметки');
        importerParsed = parseNotesTextBlock(txt, state);
        render();
      });
    }
  };

  render();
}
