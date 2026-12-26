/* Banto — встроенный умный помощник (100% локально + опционально Gemini API) */

function agentSavedTotalKzt(state) {
  const sm = state.settings.savedMoney || {};
  const rates = state.settings.ratesToKzt || DEFAULT_RATES_TO_KZT;
  return Object.entries(sm).reduce((sum, [cur, amt]) => sum + toBaseKzt(amt, cur, rates), 0);
}

function agentCollectUnbought(state) {
  const rates = state.settings.ratesToKzt || DEFAULT_RATES_TO_KZT;
  const vaultOn = state.settings.enableVault !== false;
  const out = [];
  for (const list of state.lists) {
    if (vaultOn && list.archived) continue;
    const type = state.types.find((t) => t.id === list.typeId) || { id: '', name: 'Другое', color: '#94a3b8' };
    for (const item of list.items) {
      if (item.status === 'bought') continue;
      const kzt = toBaseKzt(item.price, item.currency || '₸', rates);
      out.push({ list, type, item, kzt });
    }
  }
  return out;
}

function agentFindSeriesPairs(state) {
  const vaultOn = state.settings.enableVault !== false;
  const map = {};
  for (const list of state.lists) {
    if (vaultOn && list.archived) continue;
    for (const item of list.items) {
      const s = (item.series || '').trim();
      if (!s) continue;
      const key = s.toLowerCase();
      if (!map[key]) map[key] = { series: s, entries: [] };
      map[key].entries.push({ list, item });
    }
  }
  return Object.values(map).filter((g) => g.entries.length >= 2);
}

function agentCheckLimits(state) {
  const rates = state.settings.ratesToKzt || DEFAULT_RATES_TO_KZT;
  const vaultOn = state.settings.enableVault !== false;
  const results = [];
  for (const t of state.types) {
    const lim = Number(t.limitKzt) || 0;
    let spent = 0;
    for (const l of state.lists) {
      if (vaultOn && l.archived) continue;
      if (l.typeId !== t.id) continue;
      for (const it of l.items) {
        if (it.status === 'bought') continue;
        spent += toBaseKzt(it.price, it.currency || '₸', rates);
      }
    }
    const pct = lim > 0 ? Math.round((spent / lim) * 100) : 0;
    results.push({ type: t, spent, limit: lim, pct, status: lim > 0 ? (pct >= 100 ? 'over' : pct >= 80 ? 'warn' : 'ok') : 'none' });
  }
  return results;
}

function agentSuggestAffordable(state, overrideBudgetKzt = null) {
  const budget = overrideBudgetKzt !== null ? overrideBudgetKzt : agentSavedTotalKzt(state);
  const prioWeight = { high: 3, medium: 2, low: 1 };
  const items = agentCollectUnbought(state)
    .filter((x) => x.kzt > 0)
    .sort((a, b) => {
      const pw = (prioWeight[b.item.priority] || 2) - (prioWeight[a.item.priority] || 2);
      return pw !== 0 ? pw : a.kzt - b.kzt;
    });

  let rem = budget;
  const pick = [];
  for (const x of items) {
    if (x.kzt <= rem) {
      pick.push(x);
      rem -= x.kzt;
    }
  }
  return { budget, pick, leftover: rem };
}

function agentStatusBannerText(state) {
  const limits = agentCheckLimits(state);
  const over = limits.find((x) => x.status === 'over');
  if (over) {
    return {
      text: `Лимит «${over.type.name}» превышен (${over.pct}%) — открой Агента`,
      query: 'limits'
    };
  }
  const pairs = agentFindSeriesPairs(state).filter((g) => g.entries.some((e) => !e.item.isCombo));
  if (pairs.length) {
    return {
      text: `Нашёл <b>${pairs.length}</b> пар по серии («${pairs[0].series}») — собрать в сет?`,
      query: 'combos'
    };
  }
  const { budget, pick } = agentSuggestAffordable(state);
  if (budget > 0 && pick.length) {
    return {
      text: `На <b>${formatMoney(budget, '₸')}</b> можно взять <b>${pick.length}</b> поз. прямо сейчас`,
      query: 'affordable'
    };
  }
  const totalKzt = agentCollectUnbought(state).reduce((s, x) => s + x.kzt, 0);
  return {
    text: `Всего отложено к покупке: <b>${formatMoney(totalKzt, '₸')}</b>`,
    query: 'summary'
  };
}

function parseDraftItemFromText(rawText, state) {
  let text = String(rawText || '').trim();
  const urlMatch = text.match(/https?:\/\/[^\s"'<>]+/i);
  const url = urlMatch ? urlMatch[0] : '';
  if (url) text = text.replace(url, ' ').trim();

  // Strip command prefixes like "создай карточку", "добавь товар", "помоги с карточкой"
  const cleanCmd = text.replace(/^(создай|сделай|добавь|собери|помоги\s+(с|создать))\s+(новую\s+)?(карточку|товар|позицию|сет|заметку)[:\s,-]*/i, '').trim();
  if (cleanCmd) text = cleanCmd;

  // Detect currency & price
  let price = 0;
  let currency = '₸';
  const patterns = [
    { cur: '¥', re: /(\d+(?:[ \u00a0.,]\d+)?)\s*(?:¥|юаней|юаня|юань|юанем|юан|cny|rmb)/i },
    { cur: '¥', re: /¥\s*(\d+(?:[ \u00a0.,]\d+)?)/i },
    { cur: '$', re: /(\d+(?:[ \u00a0.,]\d+)?)\s*(?:\$|долларов|доллара|доллар|долл|usd)/i },
    { cur: '$', re: /\$\s*(\d+(?:[ \u00a0.,]\d+)?)/i },
    { cur: '₽', re: /(\d+(?:[ \u00a0.,]\d+)?)\s*(?:₽|рублей|рубля|рубль|руб|rub)/i },
    { cur: '₸', re: /(\d+(?:[ \u00a0.,]\d+)?)\s*(?:тыс\.?|к|k)(?=\s|$|,|\.)/i, mult: 1000 },
    { cur: '₸', re: /(\d[\d \u00a0]{1,9})\s*(?:₸|тенге|тг|kzt)/i }
  ];
  for (const p of patterns) {
    const m = text.match(p.re);
    if (m) {
      const rawNum = m[1].replace(/[ \u00a0]/g, '').replace(',', '.');
      const val = Number(rawNum);
      if (val > 0) {
        price = Math.round(val * (p.mult || 1));
        currency = p.cur;
        text = text.replace(m[0], ' ');
        break;
      }
    }
  }

  // Priority detection
  let priority = 'medium';
  if (/срочно|важно|горящ|приоритет\s*выс/i.test(text)) {
    priority = 'high';
    text = text.replace(/срочно|важно|горящ\w*/ig, ' ');
  } else if (/потом|не\s+срочно|низкий/i.test(text)) {
    priority = 'low';
    text = text.replace(/не\s+срочно|потом/ig, ' ');
  }

  // Combo detection
  const isCombo = /\+|сет\b|набор|комбо|пара\b|дуэт|бокс/i.test(text);

  // Series detection (check existing series first, then known anime/franchise names)
  let series = '';
  const knownSeries = Array.from(new Set(
    (state.lists || []).flatMap((l) => (l.items || []).map((i) => (i.series || '').trim()).filter(Boolean))
  ));
  const extraFranchises = ['Gundam: IBO', 'Gundam', 'Overlord', 'Knights & Magic', 'Evangelion', 'Naruto', 'One Piece', 'Jujutsu Kaisen', 'Chainsaw Man', 'Bleach', 'Star Wars'];
  for (const s of [...knownSeries, ...extraFranchises]) {
    if (s.length >= 3 && text.toLowerCase().includes(s.toLowerCase())) {
      series = s;
      break;
    }
  }
  if (!series && /barbatos|барбат|bael|баэл|ibo|iron[- ]blooded/i.test(text)) series = 'Gundam: IBO';

  // Remove matched series name from title so it stays crisp
  if (series) {
    const escaped = series.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const stripped = text.replace(new RegExp(escaped, 'ig'), ' ').replace(/\s+/g, ' ').trim();
    if (stripped.length >= 2) text = stripped;
  }

  // Target list guess
  let listId = state.lists[0]?.id || '';
  const lowerAll = (rawText || '').toLowerCase();
  const findList = (re) => (state.lists || []).find((l) => re.test((l.title || '').toLowerCase()));
  if (/gundam|гандам|mecha|меха|barbatos|bael|икаруг|ikaruga|mg|hg|rg|fm\b/.test(lowerAll)) {
    listId = (findList(/gundam|mecha|меха/) || state.lists[0])?.id || listId;
  } else if (/краск|маркер|кисть|нож|инструмент|кусач/.test(lowerAll)) {
    listId = (findList(/инструмент/) || state.lists[0])?.id || listId;
  } else if (/сет|бокс|акрил|полк|сочетан/.test(lowerAll)) {
    listId = (findList(/сочетан|комбо/) || state.lists[0])?.id || listId;
  }

  const title = text.replace(/\s+/g, ' ').replace(/^[\s,.:;-]+|[\s,.:;-]+$/g, '').slice(0, 80) || 'Новый товар';
  const noteParts = [];
  if (url) noteParts.push(`Источник: ${detectStore(url).label}`);
  return {
    title,
    series,
    price,
    currency,
    priority,
    isCombo,
    listId,
    note: noteParts.join(' · '),
    links: url ? [{ id: uid('lnk'), label: title.slice(0, 28), url }] : [{ id: uid('lnk'), label: '', url: '' }]
  };
}

function buildCardDraftReply(state, rawText) {
  const rates = state.settings.ratesToKzt || DEFAULT_RATES_TO_KZT;
  const draft = parseDraftItemFromText(rawText, state);
  const targetList = (state.lists || []).find((l) => l.id === draft.listId) || state.lists[0];
  const prioLbl = draft.priority === 'high' ? 'Важно' : draft.priority === 'low' ? 'Потом' : 'Обычно';
  const kzt = draft.price > 0 ? toBaseKzt(draft.price, draft.currency, rates) : 0;
  const storeLbl = draft.links?.[0]?.url ? detectStore(draft.links[0].url).label : '';

  return {
    title: 'Черновик карточки готов',
    html: `<div class="draft-preview">
      <div><b>${esc(draft.title)}</b>${draft.isCombo ? ' · <span class="draft-chip">Сет</span>' : ''}</div>
      <div class="draft-row">
        ${draft.price > 0 ? `<span>Цена: <b>${formatMoney(draft.price, draft.currency)}</b>${draft.currency !== '₸' ? ` (≈ ${formatMoney(kzt, '₸')})` : ''}</span>` : '<span>Цена не указана</span>'}
      </div>
      <div class="draft-row">
        <span>Список: <b>${esc(targetList?.title || '—')}</b></span>
        <span>· Приоритет: <b>${prioLbl}</b></span>
      </div>
      ${draft.series ? `<div class="draft-row">Серия: <b>${esc(draft.series)}</b></div>` : ''}
      ${storeLbl ? `<div class="draft-row">Магазин: <b>${esc(storeLbl)}</b></div>` : ''}
    </div>
    <p style="font-size:12px;color:var(--text-2);margin-top:6px">Нажми кнопку ниже — форма откроется заполненной, останется добавить скрин или коллаж и сохранить.</p>`,
    actions: [
      { label: 'Открыть готовую карточку', action: 'open_item_draft', draft },
      { label: 'Ещё черновик', query: 'create_card' }
    ]
  };
}

function buildCardHelperGuide() {
  return {
    title: 'Помощник создания карточки',
    html: `<p>Вставь сюда <b>ссылку</b> или опиши товар одной строкой — я разберу название, цену, валюту, серию, приоритет и нужный список:</p>
      <p style="font-size:12.5px;color:var(--text-2);margin-top:6px">Пример: <i>«Barbatos Lupus FM 240 юаней Gundam: IBO срочно https://...»</i></p>`,
    actions: [
      { label: 'Пример: Gundam 240¥', query: 'Barbatos Lupus FM 240 юаней Gundam: IBO срочно' },
      { label: 'Пример: SSD + корпус 150к', query: 'Сет M.2 SSD + корпус 40Gbps 150к' },
      { label: 'Пустая форма', action: 'open_item_draft', draft: { title: '', series: '', price: 0, currency: '₸', priority: 'medium', isCombo: false, listId: '', note: '', links: [{ id: uid('lnk'), label: '', url: '' }] } }
    ]
  };
}

function buildLocalAgentReply(state, rawQuery) {
  const q = String(rawQuery || '').toLowerCase().trim();
  const rates = state.settings.ratesToKzt || DEFAULT_RATES_TO_KZT;
  const rawStr = String(rawQuery || '');
  if (q === 'create_card' || /^(помоги|помочь)\s+(с|создать)\s+карточк/i.test(q)) {
    return buildCardHelperGuide();
  }
  const hasUrl = /https?:\/\//i.test(rawStr);
  const looksLikeCardReq = /карточк|добавь\s+товар|создай\s+(товар|позицию|сет)|собери\s+карточк/i.test(q);
  const looksLikeProductLine = hasUrl || (/\d+\s*(¥|юан|cny|\$|долл|₽|руб|₸|тг|к|k|тыс)/i.test(q) && !/сколько|купить|бюджет|взять на|хватит|лимит/i.test(q));
  if (looksLikeCardReq || looksLikeProductLine) {
    return buildCardDraftReply(state, rawStr);
  }
  const moneyMatch = q.match(/(\d[\d\s.,]*)\s*(к|k|тыс)?/);

  // Explicit budget check e.g. "что купить на 150к?"
  if (q === 'affordable' || (moneyMatch && /куп|взя|хват|бюджет|позвол/.test(q))) {
    let budget = agentSavedTotalKzt(state);
    if (moneyMatch) {
      let n = parseFloat(moneyMatch[1].replace(/\s/g, '').replace(',', '.'));
      if (moneyMatch[2]) n *= 1000;
      if (n > 0) budget = n;
    }
    if (budget <= 0) {
      return {
        title: 'Сначала задай сумму',
        html: `<p>В «Отложено» сейчас <b>0 ₸</b>. Нажми «Бюджет → иконка графика» или спроси прямо: <i>«что взять на 150к?»</i></p>`,
        actions: [{ label: 'Указать накопления', action: 'open_saved' }]
      };
    }
    const { pick, leftover } = agentSuggestAffordable(state, budget);
    if (!pick.length) {
      return {
        title: `На ${formatMoney(budget, '₸')} пока не хватает`,
        html: `<p>Все оценённые товары дороже этой суммы. Попробуй указать бюджет выше или проверь приоритеты.</p>`,
        actions: [{ label: 'Топ-3 приоритета', query: 'top3' }]
      };
    }
    const listHtml = pick.map((x) =>
      `<li><b>${esc(x.item.title)}</b> — ${esc(formatMoney(x.kzt, '₸'))} <span style="color:#a4aad4">(${esc(x.list.title)})</span></li>`
    ).join('');
    return {
      title: `Можно взять на ${formatMoney(budget, '₸')}`,
      html: `<p>Подобрал по приоритету (останется <b>${formatMoney(leftover, '₸')}</b>):</p><ul>${listHtml}</ul>`,
      actions: [{ label: 'Проверить лимиты', query: 'limits' }]
    };
  }

  // Series / Anime combos
  if (q === 'combos' || /сет|комбо|сочетан|пар|аниме|сери|дуэт|объедин|барбат|гандам|gundam/.test(q)) {
    const groups = agentFindSeriesPairs(state);
    if (!groups.length) {
      return {
        title: 'Пар по серии пока нет',
        html: `<p>Укажи одинаковое поле <b>«Аниме / серия»</b> хотя бы у двух товаров (например, <i>Gundam: IBO</i>), и я предложу объединить их в один красивый сет.</p>`,
        actions: []
      };
    }
    const itemsHtml = groups.map((g) => {
      const total = g.entries.reduce((s, e) => s + (e.item.status === 'bought' ? 0 : toBaseKzt(e.item.price, e.item.currency, rates)), 0);
      const names = g.entries.map((e) => `${esc(e.item.title)}${e.item.status === 'bought' ? ' ✓' : ''}`).join(' + ');
      return `<li><b>${esc(g.series)}</b>: ${names}${total > 0 ? ` — <b>${formatMoney(total, '₸')}</b>` : ''}</li>`;
    }).join('');
    const mergeActions = groups
      .filter((g) => g.entries.filter((e) => !e.item.isCombo).length >= 2)
      .slice(0, 3)
      .map((g) => ({ label: `Склеить «${g.series}» в сет`, action: 'merge_series', series: g.series }));
    return {
      title: `Нашёл связок: ${groups.length}`,
      html: `<p>Эти товары из одной серии — удобно держать вместе с фото и ссылками:</p><ul>${itemsHtml}</ul>`,
      actions: mergeActions
    };
  }

  // Spending limits
  if (q === 'limits' || /лимит|перерасх|ограничен|превыс/.test(q)) {
    const res = agentCheckLimits(state);
    const rows = res.map((r) => {
      if (!r.limit) return `<li><b>${esc(r.type.name)}</b>: ${formatMoney(r.spent, '₸')} <span style="color:#a4aad4">(лимит не задан)</span></li>`;
      const icon = r.status === 'over' ? '⚠️' : r.status === 'warn' ? '🟡' : '✅';
      return `<li>${icon} <b>${esc(r.type.name)}</b>: ${formatMoney(r.spent, '₸')} / ${formatMoney(r.limit, '₸')} (<b>${r.pct}%</b>)</li>`;
    }).join('');
    return {
      title: 'Проверка лимитов по категориям',
      html: `<ul>${rows}</ul>`,
      actions: [{ label: 'Настроить лимиты', action: 'open_types' }]
    };
  }

  // Top 3 priority
  if (q === 'top3' || /топ|приорит|важн|первым/.test(q)) {
    const prioRank = { high: 0, medium: 1, low: 2 };
    const top = agentCollectUnbought(state)
      .sort((a, b) => (prioRank[a.item.priority] ?? 1) - (prioRank[b.item.priority] ?? 1) || a.kzt - b.kzt)
      .slice(0, 3);
    if (!top.length) {
      return { title: 'Список пуст', html: `<p>Все товары уже отмечены купленными.</p>`, actions: [] };
    }
    const html = `<ul>${top.map((x) => `<li><b>${esc(x.item.title)}</b>${x.kzt > 0 ? ` — ${formatMoney(x.kzt, '₸')}` : ''} <span style="color:#a4aad4">(${esc(x.type.name)})</span></li>`).join('')}</ul>`;
    return {
      title: 'Топ-3 покупки в первую очередь',
      html,
      actions: [{ label: 'Что купить сейчас?', query: 'affordable' }]
    };
  }

  // Currency / total summary
  const all = agentCollectUnbought(state);
  const totalKzt = all.reduce((s, x) => s + x.kzt, 0);
  const savedKzt = agentSavedTotalKzt(state);
  const gap = Math.max(0, totalKzt - savedKzt);
  return {
    title: 'Сводка по всем хотелкам (в ₸)',
    html: `<p>Осталось купить <b>${all.length}</b> поз. на сумму <b>${formatMoney(totalKzt, '₸')}</b>.<br>Отложено сейчас: <b>${formatMoney(savedKzt, '₸')}</b> · До цели: <b>${formatMoney(gap, '₸')}</b>.</p>`,
    actions: [
      { label: 'Что купить сейчас?', query: 'affordable' },
      { label: 'Пары по аниме', query: 'combos' }
    ]
  };
}

/* Опциональный живой чат через Gemini API (только если пользователь сам введёт свой ключ) */
const GEMINI_MODEL = 'gemini-helium';

function extractGeminiText(data) {
  const parts = data?.candidates?.[0]?.content?.parts || [];
  return parts
    .filter((p) => p && typeof p.text === 'string' && !p.thought)
    .map((p) => p.text)
    .join('')
    .trim();
}

function describeGeminiHttpError(status) {
  if (status === 400 || status === 403) return `ключ не подходит или нет доступа (${status})`;
  if (status === 404) return `модель недоступна (${status})`;
  if (status === 429) return `превышен бесплатный лимит (${status}), подожди минуту`;
  return `ошибка сервера (${status})`;
}

async function askGeminiWithContext(state, userText) {
  const key = (state.settings.geminiApiKey || '').trim();
  if (!key) return null;
  const items = agentCollectUnbought(state).slice(0, 40).map((x) => ({
    title: x.item.title, series: x.item.series, price: x.item.price, cur: x.item.currency,
    approxKzt: Math.round(x.kzt), type: x.type.name, priority: x.item.priority, status: x.item.status
  }));
  const listNames = (state.lists || []).map((l) => `${l.id}:${l.title}`).join(', ');
  const sys = `Ты — встроенный компактный помощник приложения "Banto". Отвечай кратко по-русски. Если пользователь присылает товар, ссылку или просит создать карточку товара — отвечай кратко, предлагая заполненные поля. Доступные списки: ${listNames}. Некупленные товары: ${JSON.stringify(items)}. Отложено: ${Math.round(agentSavedTotalKzt(state))} KZT.`;
  const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: `${sys}\n\nВопрос: ${userText}` }] }]
    })
  });
  if (!resp.ok) throw new Error(describeGeminiHttpError(resp.status));
  const data = await resp.json();
  const txt = extractGeminiText(data);
  if (!txt) return null;
  const isDraft = /https?:\/\//i.test(userText || '') || /карточк|добавь|создай/i.test(userText || '');
  const actions = isDraft ? [{ label: 'Открыть готовую карточку', action: 'open_item_draft', draft: parseDraftItemFromText(userText, state) }] : [];
  return {
    title: 'Агент (Gemini)',
    html: `<p style="white-space:pre-wrap">${esc(txt)}</p>`,
    actions
  };
}
