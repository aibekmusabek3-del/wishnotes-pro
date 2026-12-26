/* Хотелки Pro — встроенный умный помощник (100% локально + опционально Gemini API) */

function agentSavedTotalKzt(state) {
  const sm = state.settings.savedMoney || {};
  const rates = state.settings.ratesToKzt || DEFAULT_RATES_TO_KZT;
  return Object.entries(sm).reduce((sum, [cur, amt]) => sum + toBaseKzt(amt, cur, rates), 0);
}

function agentCollectUnbought(state) {
  const rates = state.settings.ratesToKzt || DEFAULT_RATES_TO_KZT;
  const out = [];
  for (const list of state.lists) {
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
  const map = {};
  for (const list of state.lists) {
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
  const results = [];
  for (const t of state.types) {
    const lim = Number(t.limitKzt) || 0;
    let spent = 0;
    for (const l of state.lists) {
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

function buildLocalAgentReply(state, rawQuery) {
  const q = String(rawQuery || '').toLowerCase().trim();
  const rates = state.settings.ratesToKzt || DEFAULT_RATES_TO_KZT;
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
    html: `<p>Осталось купить <b>${all.length}</b> поз. на сумму <b>${formatMoney(totalKzt, '₸')}</b>.<br>Отложено сейчас: <b>${formatMoney(savedKzt, '₸')}</b> · До цели: <b>${formatMoney(gap, '₸')}</b>.</p>
      <p style="font-size:12px;color:#a4aad4">Курсы: 1¥ = ${rates['¥']}₸ · 1$ = ${rates['$']}₸ · 1₽ = ${rates['₽']}₸</p>`,
    actions: [
      { label: 'Что купить сейчас?', query: 'affordable' },
      { label: 'Пары по аниме', query: 'combos' },
      { label: 'Курсы валют', action: 'open_fx' }
    ]
  };
}

/* Опциональный живой чат через Gemini API (только если пользователь сам введёт свой ключ) */
async function askGeminiWithContext(state, userText) {
  const key = (state.settings.geminiApiKey || '').trim();
  if (!key) return null;
  const items = agentCollectUnbought(state).slice(0, 40).map((x) => ({
    title: x.item.title, series: x.item.series, price: x.item.price, cur: x.item.currency,
    approxKzt: Math.round(x.kzt), type: x.type.name, priority: x.item.priority, status: x.item.status
  }));
  const sys = `Ты — встроенный компактный помощник приложения "Хотелки Pro". Отвечай кратко по-русски. Вот текущий список непокупленных товаров пользователя (JSON): ${JSON.stringify(items)}. Отложено: ${Math.round(agentSavedTotalKzt(state))} KZT.`;
  const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: `${sys}\n\nВопрос: ${userText}` }] }]
    })
  });
  if (!resp.ok) throw new Error('Gemini API error ' + resp.status);
  const data = await resp.json();
  const txt = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  if (!txt) return null;
  return {
    title: 'Агент (Gemini)',
    html: `<p style="white-space:pre-wrap">${esc(txt)}</p>`,
    actions: []
  };
}
