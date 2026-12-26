/* Banto — IndexedDB + курсы валют + лимиты + Steam + совместимый импорт */
const DB_NAME = 'wishnotes_pro_db_v1';
const DB_VER = 1;
const STORE_STATE = 'state';
const STATE_KEY = 'main';

const CURRENCIES = {
  '₸': { code: 'KZT', label: '₸ (KZT)', name: 'Тенге' },
  '¥': { code: 'CNY', label: '¥ (CNY)', name: 'Юань' },
  '$': { code: 'USD', label: '$ (USD)', name: 'Доллар' },
  '₽': { code: 'RUB', label: '₽ (RUB)', name: 'Рубль' }
};

/* Ориентировочные оффлайн-курсы к 1 ₸ (обновляются по кнопке из open.er-api.com) */
const DEFAULT_RATES_TO_KZT = {
  '₸': 1,
  '¥': 70,
  '$': 510,
  '₽': 5.3
};

const TYPE_COLORS = ['#8ab4f8', '#93c5fd', '#a5b4fc', '#6ee7b7', '#e5989b', '#d4b886', '#94a3b8'];

function uid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function detectStore(url) {
  const s = (url || '').toLowerCase();
  if (!s) return { key: 'other', label: 'Ссылка', cls: '' };
  if (s.includes('yangkeduo.com') || s.includes('pinduoduo')) return { key: 'pinduoduo', label: 'Pinduoduo', cls: 'store-pinduoduo' };
  if (s.includes('kaspi.kz')) return { key: 'kaspi', label: 'Kaspi', cls: 'store-kaspi' };
  if (s.includes('wildberries.') || s.includes('wb.ru')) return { key: 'wb', label: 'Wildberries', cls: 'store-wb' };
  if (s.includes('ozon.')) return { key: 'ozon', label: 'Ozon', cls: 'store-ozon' };
  if (s.includes('aliexpress.') || s.includes('ali.click')) return { key: 'aliexpress', label: 'AliExpress', cls: 'store-aliexpress' };
  if (s.includes('taobao.com') || s.includes('tmall.com')) return { key: 'other', label: 'Taobao', cls: '' };
  try {
    const h = new URL(url.startsWith('http') ? url : 'https://' + url).hostname.replace(/^www\./, '');
    return { key: 'other', label: h, cls: '' };
  } catch {
    return { key: 'other', label: 'Ссылка', cls: '' };
  }
}

function normalizeUrl(url) {
  const u = (url || '').trim();
  if (!u) return '';
  if (/^https?:\/\//i.test(u)) return u;
  return 'https://' + u;
}

function formatMoney(num, currency = '₸') {
  const n = Math.round(Number(num) || 0);
  return `${n.toLocaleString('ru-RU')} ${currency}`;
}

function toBaseKzt(amount, currency, rates) {
  const r = (rates && Number(rates[currency])) || DEFAULT_RATES_TO_KZT[currency] || 1;
  return (Number(amount) || 0) * r;
}

function formatDateShort(ts) {
  const d = new Date(ts);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return 'Сегодня';
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return 'Вчера';
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
}

function createPlaceholderSvg(label, bg = '#121826', accent = '#8ab4f8') {
  const raw = String(label || 'Товар').trim();
  const clipped = raw.length > 18 ? raw.slice(0, 17).trim() + '…' : raw;
  const safe = clipped.replace(/[<>&"]/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 280">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#192133"/>
        <stop offset="100%" stop-color="${bg}"/>
      </linearGradient>
    </defs>
    <rect width="600" height="280" fill="url(#g)"/>
    <rect x="20" y="20" width="560" height="240" rx="22" fill="none" stroke="${accent}" stroke-opacity="0.34" stroke-width="2.5" stroke-dasharray="10 8"/>
    <text x="300" y="134" fill="${accent}" font-family="sans-serif" font-size="30" font-weight="700" text-anchor="middle">${safe}</text>
    <text x="300" y="172" fill="#94a3b8" font-family="sans-serif" font-size="17" text-anchor="middle">Нажми, чтобы добавить скрин</text>
  </svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

/* Живое обновление курсов (бесплатный публичный API open.er-api.com, без ключа!) */
async function fetchLiveRatesToKzt() {
  const resp = await fetch('https://open.er-api.com/v6/latest/KZT');
  if (!resp.ok) throw new Error('API курсов недоступен');
  const data = await resp.json();
  if (!data || !data.rates) throw new Error('Пустой ответ курсов');
  const r = data.rates;
  return {
    '₸': 1,
    '¥': r.CNY ? Number((1 / r.CNY).toFixed(2)) : DEFAULT_RATES_TO_KZT['¥'],
    '$': r.USD ? Number((1 / r.USD).toFixed(2)) : DEFAULT_RATES_TO_KZT['$'],
    '₽': r.RUB ? Number((1 / r.RUB).toFixed(2)) : DEFAULT_RATES_TO_KZT['₽'],
    updatedAt: Date.now()
  };
}

function getDefaultState() {
  const now = Date.now();
  return {
    version: 2,
    settings: {
      savedMoney: { '₸': 200000, '¥': 0, '$': 0, '₽': 0 },
      ratesToKzt: { ...DEFAULT_RATES_TO_KZT, updatedAt: null },
      hideBoughtInLists: false,
      lowFx: false,
      theme: 'aurora',
      cardTemplate: 'glass',
      bgSurface: 'smooth',
      accent: '#8ab4f8',
      blurPx: 20,
      glassAlpha: 0.055,
      photoPreset: 'high',
      showBanner: false,
      bannerUserSet: false,
      enableAgent: true,
      enableVault: true,
      lastBackupAt: null,
      geminiApiKey: ''
    },
    customThemes: [],
    types: [
      { id: 't_wishlist', name: 'Хотелки', color: '#8ab4f8', limitKzt: 600000, subtypes: ['Первичные покупки', 'Периферия', 'Накопить'] },
      { id: 't_mecha', name: 'Gundam / Mecha', color: '#93c5fd', limitKzt: 120000, subtypes: ['Main', 'Модели', 'Враги / пары'] },
      { id: 't_combo', name: 'Сочетания', color: '#a5b4fc', limitKzt: 90000, subtypes: ['Фигурки + боксы', 'Полки'] },
      { id: 't_tools', name: 'Инструменты', color: '#6ee7b7', limitKzt: 60000, subtypes: ['Покраска', 'Сборка', 'Защита'] }
    ],
    lists: [
      {
        id: 'l_gundam',
        title: 'Gundam / Mecha',
        typeId: 't_mecha',
        subtype: 'Main',
        pinned: true,
        updatedAt: now - 3600_000 * 6,
        items: [
          {
            id: 'i_barbatos',
            title: 'Barbatos Lupus Rex',
            series: 'Gundam: IBO',
            isCombo: false,
            price: 220,
            currency: '¥',
            status: 'bought',
            priority: 'medium',
            note: 'Пример — нажми для замены скрина и ссылки Pinduoduo',
            photos: [],
            links: [],
            createdAt: now - 3600_000 * 48
          },
          {
            id: 'i_bale',
            title: 'Bael / враг для дуэта с Barbatos',
            series: 'Gundam: IBO',
            isCombo: false,
            price: 190,
            currency: '¥',
            status: 'saving',
            priority: 'high',
            note: 'Агент заметит общую серию Gundam: IBO и предложит объединить в сет!',
            photos: [],
            links: [],
            createdAt: now - 3600_000 * 20
          },
          {
            id: 'i_ikaruga',
            title: 'Ikaruga',
            series: 'Knights & Magic',
            isCombo: false,
            price: 260,
            currency: '¥',
            status: 'saved',
            priority: 'high',
            note: 'Добавь скрин и ссылку',
            photos: [],
            links: [],
            createdAt: now - 3600_000 * 14
          }
        ]
      },
      {
        id: 'l_primary',
        title: 'Первичные покупки',
        typeId: 't_wishlist',
        subtype: 'Первичные покупки',
        pinned: true,
        updatedAt: now - 3600_000 * 12,
        items: [
          {
            id: 'i_phone',
            title: 'Смартфон',
            series: '',
            isCombo: false,
            price: 500000,
            currency: '₸',
            status: 'saving',
            priority: 'high',
            note: 'Ориентир 500к+-',
            photos: [],
            links: [],
            createdAt: now - 3600_000 * 38
          },
          {
            id: 'i_m2',
            title: 'M.2 SSD + корпус 40Gbps',
            series: 'ПК апгрейд',
            isCombo: true,
            price: 150000,
            currency: '₸',
            status: 'saved',
            priority: 'medium',
            note: '150к+ · вмещается в лимит, если накоплено 200к ₸!',
            photos: [],
            links: [
              { id: 'lnk_ex1', label: 'Корпус 40Gbps', url: '' },
              { id: 'lnk_ex2', label: 'NVMe SSD', url: '' }
            ],
            createdAt: now - 3600_000 * 37
          },
          {
            id: 'i_hp',
            title: 'Наушники / периферия',
            series: 'ПК апгрейд',
            isCombo: false,
            price: 80000,
            currency: '₸',
            status: 'saved',
            priority: 'medium',
            note: '80к+',
            photos: [],
            links: [],
            createdAt: now - 3600_000 * 36
          }
        ]
      },
      {
        id: 'l_combos',
        title: 'Сочетание товаров',
        typeId: 't_combo',
        subtype: 'Фигурки + боксы',
        pinned: false,
        updatedAt: now - 3600_000 * 50,
        items: [
          {
            id: 'i_combo_1',
            title: 'Сет: Айнз + акриловый бокс',
            series: 'Overlord',
            isCombo: true,
            price: 340,
            currency: '¥',
            status: 'saved',
            priority: 'medium',
            note: 'Объединённый сет: 2–4 скрина + подписанные ссылки Pinduoduo',
            photos: [],
            links: [
              { id: 'lnk_c1', label: 'Фигурка 1', url: '' },
              { id: 'lnk_c2', label: 'Акриловый бокс', url: '' }
            ],
            createdAt: now - 3600_000 * 50
          }
        ]
      },
      {
        id: 'l_tools',
        title: 'Инструменты для изделий',
        typeId: 't_tools',
        subtype: 'Покраска',
        pinned: false,
        updatedAt: now - 3600_000 * 72,
        items: [
          {
            id: 'i_tools_1',
            title: 'Маркеры для покраски моделей',
            series: 'Моделизм',
            isCombo: true,
            price: 95,
            currency: '¥',
            status: 'saved',
            priority: 'low',
            note: 'Два скрина рядом + ссылки',
            photos: [],
            links: [],
            createdAt: now - 3600_000 * 72
          }
        ]
      }
    ],
    chatHistory: [],
    steamGames: [
      {
        id: 'sg_demo_dl',
        title: 'Скачано (пример скрина)',
        status: 'downloaded',
        tag: 'Коллекция',
        hours: '',
        url: '',
        note: 'Нажми, чтобы заменить скриншотом из своего Steam',
        photos: [],
        createdAt: now - 3600_000 * 10,
        updatedAt: now - 3600_000 * 10
      },
      {
        id: 'sg_demo_lib',
        title: 'Библиотека Steam (пример)',
        status: 'library',
        tag: 'Библиотека',
        hours: '',
        url: '',
        note: 'Храни здесь скрины игр, папок и статусы отдельно от покупок',
        photos: [],
        createdAt: now - 3600_000 * 24,
        updatedAt: now - 3600_000 * 24
      }
    ]
  };
}

function normalizeImportedState(raw) {
  const base = getDefaultState();
  const s = { ...base, ...raw };
  s.settings = { ...base.settings, ...(raw.settings || {}) };
  if (typeof s.settings.enableAgent !== 'boolean') s.settings.enableAgent = true;
  if (typeof s.settings.enableVault !== 'boolean') s.settings.enableVault = true;
  if (!s.settings.bgSurface) s.settings.bgSurface = 'smooth';
  if (!s.settings.bannerUserSet) s.settings.showBanner = false;
  if (typeof s.settings.showBanner !== 'boolean') s.settings.showBanner = false;
  s.settings.ratesToKzt = { ...DEFAULT_RATES_TO_KZT, ...(s.settings.ratesToKzt || {}) };
  s.settings.savedMoney = { '₸': 0, '¥': 0, '$': 0, '₽': 0, ...(s.settings.savedMoney || {}) };
  s.types = (raw.types || []).map((t) => ({ ...t, limitKzt: Number(t.limitKzt) || 0, subtypes: t.subtypes || [] }));
  s.lists = (raw.lists || []).map((l) => ({
    ...l,
    items: (l.items || []).map((it) => ({ ...it, series: it.series || '' }))
  }));
  s.chatHistory = Array.isArray(raw.chatHistory) ? raw.chatHistory : [];
  s.customThemes = Array.isArray(raw.customThemes) ? raw.customThemes : [];
  s.steamGames = Array.isArray(raw.steamGames) ? raw.steamGames : (raw.lists ? [] : base.steamGames);
  return s;
}

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_STATE)) db.createObjectStore(STORE_STATE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function loadState() {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_STATE, 'readonly');
      const req = tx.objectStore(STORE_STATE).get(STATE_KEY);
      req.onsuccess = () => {
        db.close();
        if (req.result && req.result.lists && req.result.types) {
          resolve(normalizeImportedState(req.result));
        } else {
          resolve(getDefaultState());
        }
      };
      req.onerror = () => { db.close(); reject(req.error); };
    });
  } catch {
    return getDefaultState();
  }
}

async function saveState(state) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_STATE, 'readwrite');
    const req = tx.objectStore(STORE_STATE).put(state, STATE_KEY);
    req.onsuccess = () => { db.close(); resolve(); };
    req.onerror = () => { db.close(); reject(req.error); };
  });
}

function compressImageFile(file, maxDim = 1280, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Не удалось прочитать фото'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Формат не поддерживается'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width; canvas.height = height;
        canvas.getContext('2d').drawImage(img, 0, 0, width, height);
        let dataUrl = canvas.toDataURL('image/webp', quality);
        if (!dataUrl.startsWith('data:image/webp')) dataUrl = canvas.toDataURL('image/jpeg', quality);
        resolve(dataUrl);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function downloadJsonBackup(state) {
  const blob = new Blob([JSON.stringify(state)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `banto-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}
