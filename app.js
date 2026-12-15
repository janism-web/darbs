'use strict';

const STORAGE_KEYS = {
  LAST_MODULE: 'darbs_portal_last_module_v1',
  FAVORITES: 'darbs_portal_favorites_v1',
  THEME: 'darbs_portal_theme_v1'
};

const MODULES = [
  {
    id: 'pardosanas-atskaites',
    title: 'Pārdošanas atskaites',
    description: 'Atskaišu ģenerēšana no KODI un REALIZ failiem un vairāku Excel darba lapu drukāšana uz A4.',
    url: 'https://janism-web.github.io/darbs/atskaites/',
    category: 'excel',
    tags: ['KODI', 'REALIZ', 'Excel', 'A4 druka'],
    icon: 'spreadsheet'
  },
  {
    id: 'pdf-rekinu-korektors',
    title: 'PDF rēķinu korektors',
    description: 'Automātiska PDF rēķinu tīrīšana, līguma numura pievienošana, tabulas izlīdzināšana un summu pārbaude.',
    url: 'https://janism-web.github.io/darbs/rekini/',
    category: 'pdf',
    tags: ['PDF', 'Rēķini', 'Līguma Nr.', 'Summu pārbaude'],
    icon: 'document'
  }
];

const state = {
  searchQuery: '',
  activeFilter: 'all',
  lastOpenedId: null,
  favorites: new Set(),
  deferredInstallPrompt: null
};

let snackbarTimer = null;

function readStorage(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw !== null ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeStorage(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function isSafeHttpUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl, window.location.origin);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function showSnackbar(message) {
  const el = document.getElementById('snackbar');
  if (!el) return;
  el.textContent = message;
  el.classList.add('is-visible');
  if (snackbarTimer) {
    window.clearTimeout(snackbarTimer);
  }
  snackbarTimer = window.setTimeout(() => {
    el.classList.remove('is-visible');
  }, 3000);
}

function createModuleIcon(type) {
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('width', '26');
  svg.setAttribute('height', '26');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  if (type === 'spreadsheet') {
    const rect = document.createElementNS(svgNS, 'rect');
    rect.setAttribute('x', '3');
    rect.setAttribute('y', '3');
    rect.setAttribute('width', '18');
    rect.setAttribute('height', '18');
    rect.setAttribute('rx', '2');
    const l1 = document.createElementNS(svgNS, 'line');
    l1.setAttribute('x1', '3');
    l1.setAttribute('y1', '9');
    l1.setAttribute('x2', '21');
    l1.setAttribute('y2', '9');
    const l2 = document.createElementNS(svgNS, 'line');
    l2.setAttribute('x1', '3');
    l2.setAttribute('y1', '15');
    l2.setAttribute('x2', '21');
    l2.setAttribute('y2', '15');
    const l3 = document.createElementNS(svgNS, 'line');
    l3.setAttribute('x1', '9');
    l3.setAttribute('y1', '9');
    l3.setAttribute('x2', '9');
    l3.setAttribute('y2', '21');
    svg.append(rect, l1, l2, l3);
  } else {
    const path = document.createElementNS(svgNS, 'path');
    path.setAttribute('d', 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z');
    const poly = document.createElementNS(svgNS, 'polyline');
    poly.setAttribute('points', '14 2 14 8 20 8');
    const l1 = document.createElementNS(svgNS, 'line');
    l1.setAttribute('x1', '16');
    l1.setAttribute('y1', '13');
    l1.setAttribute('x2', '8');
    l1.setAttribute('y2', '13');
    const l2 = document.createElementNS(svgNS, 'line');
    l2.setAttribute('x1', '16');
    l2.setAttribute('y1', '17');
    l2.setAttribute('x2', '8');
    l2.setAttribute('y2', '17');
    svg.append(path, poly, l1, l2);
  }
  return svg;
}

function createStarIcon(filled) {
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('width', '22');
  svg.setAttribute('height', '22');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', filled ? 'currentColor' : 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  const poly = document.createElementNS(svgNS, 'polygon');
  poly.setAttribute('points', '12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2');
  svg.appendChild(poly);
  return svg;
}

function toggleFavorite(moduleId) {
  if (state.favorites.has(moduleId)) {
    state.favorites.delete(moduleId);
    showSnackbar('Modulis noņemts no izlases');
  } else {
    state.favorites.add(moduleId);
    showSnackbar('Modulis pievienots izlasei');
  }
  writeStorage(STORAGE_KEYS.FAVORITES, Array.from(state.favorites));
  renderModules();
}

function markAsLastOpened(moduleId) {
  state.lastOpenedId = moduleId;
  writeStorage(STORAGE_KEYS.LAST_MODULE, moduleId);
}

function getFilteredModules() {
  const q = state.searchQuery.trim().toLowerCase();
  return MODULES.filter((mod) => {
    if (state.activeFilter === 'favorites' && !state.favorites.has(mod.id)) {
      return false;
    }
    if (state.activeFilter !== 'all' && state.activeFilter !== 'favorites' && mod.category !== state.activeFilter) {
      return false;
    }
    if (!q) return true;
    const haystack = [mod.title, mod.description, ...mod.tags].join(' ').toLowerCase();
    return haystack.includes(q);
  });
}

function renderModules() {
  const grid = document.getElementById('modules-grid');
  const emptyState = document.getElementById('empty-state');
  if (!grid || !emptyState) return;

  grid.textContent = '';
  const filtered = getFilteredModules();

  if (filtered.length === 0) {
    grid.classList.add('hidden');
    emptyState.classList.remove('hidden');
    return;
  }

  grid.classList.remove('hidden');
  emptyState.classList.add('hidden');

  filtered.forEach((mod) => {
    const isLast = state.lastOpenedId === mod.id;
    const isFav = state.favorites.has(mod.id);

    const card = document.createElement('article');
    card.className = 'module-card';

    const topSection = document.createElement('div');

    const header = document.createElement('div');
    header.className = 'module-card__header';

    const iconWrap = document.createElement('div');
    iconWrap.className = 'module-card__icon-wrap';
    iconWrap.appendChild(createModuleIcon(mod.icon));

    const badges = document.createElement('div');
    badges.className = 'module-card__badges';

    if (isLast) {
      const lastBadge = document.createElement('span');
      lastBadge.className = 'badge-last';
      lastBadge.textContent = 'Pēdējais';
      badges.appendChild(lastBadge);
    }

    const favBtn = document.createElement('button');
    favBtn.type = 'button';
    favBtn.className = isFav ? 'fav-btn is-favorite' : 'fav-btn';
    favBtn.setAttribute('aria-label', isFav ? `Noņemt "${mod.title}" no izlases` : `Pievienot "${mod.title}" izlasei`);
    favBtn.setAttribute('aria-pressed', String(isFav));
    favBtn.title = isFav ? 'Noņemt no izlases' : 'Pievienot izlasei';
    favBtn.appendChild(createStarIcon(isFav));
    favBtn.addEventListener('click', () => toggleFavorite(mod.id));
    badges.appendChild(favBtn);

    header.append(iconWrap, badges);

    const title = document.createElement('h2');
    title.className = 'module-card__title';
    title.textContent = mod.title;

    const desc = document.createElement('p');
    desc.className = 'module-card__desc';
    desc.textContent = mod.description;

    const tagsWrap = document.createElement('div');
    tagsWrap.className = 'module-card__tags';
    mod.tags.forEach((tagText) => {
      const tag = document.createElement('span');
      tag.className = 'tag-pill';
      tag.textContent = tagText;
      tagsWrap.appendChild(tag);
    });

    topSection.append(header, title, desc, tagsWrap);

    const footer = document.createElement('div');
    footer.className = 'module-card__footer';

    const meta = document.createElement('span');
    meta.className = 'module-card__meta';
    meta.textContent = 'Apstrāde pārlūkā';

    const openLink = document.createElement('a');
    openLink.className = 'btn btn--filled';
    openLink.textContent = 'Atvērt moduli';
    if (isSafeHttpUrl(mod.url)) {
      openLink.href = mod.url;
    } else {
      openLink.href = '#';
    }
    openLink.addEventListener('click', () => {
      markAsLastOpened(mod.id);
    });

    footer.append(meta, openLink);
    card.append(topSection, footer);
    grid.appendChild(card);
  });
}

function applyTheme(theme) {
  const root = document.documentElement;
  const sunIcon = document.getElementById('theme-icon-sun');
  const moonIcon = document.getElementById('theme-icon-moon');

  if (theme === 'dark' || theme === 'light') {
    root.setAttribute('data-theme', theme);
  } else {
    root.removeAttribute('data-theme');
  }

  const effectiveDark =
    theme === 'dark' ||
    (!theme && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);

  if (sunIcon && moonIcon) {
    sunIcon.classList.toggle('hidden', !effectiveDark);
    moonIcon.classList.toggle('hidden', effectiveDark);
  }
}

function updateNetworkStatus() {
  const indicator = document.getElementById('offline-indicator');
  const textEl = document.getElementById('offline-text');
  if (!indicator || !textEl) return;

  const online = navigator.onLine;
  indicator.classList.toggle('is-offline', !online);
  textEl.textContent = online ? 'Tiešsaistē' : 'Bezsaistē';
}

function initServiceWorker() {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        // Silent fallback if SW registration is unavailable
      });
    });
  }
}

function initApp() {
  const savedLast = readStorage(STORAGE_KEYS.LAST_MODULE, 'pardosanas-atskaites');
  if (typeof savedLast === 'string') {
    state.lastOpenedId = savedLast;
  }

  const savedFavs = readStorage(STORAGE_KEYS.FAVORITES, []);
  if (Array.isArray(savedFavs)) {
    savedFavs.filter((id) => typeof id === 'string').forEach((id) => state.favorites.add(id));
  }

  const savedTheme = readStorage(STORAGE_KEYS.THEME, null);
  applyTheme(savedTheme === 'dark' || savedTheme === 'light' ? savedTheme : null);

  const themeToggle = document.getElementById('theme-toggle');
  if (themeToggle) {
    themeToggle.addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme');
      const systemDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
      const isCurrentlyDark = current === 'dark' || (!current && systemDark);
      const nextTheme = isCurrentlyDark ? 'light' : 'dark';
      writeStorage(STORAGE_KEYS.THEME, nextTheme);
      applyTheme(nextTheme);
      showSnackbar(nextTheme === 'dark' ? 'Ieslēgts tumšais režīms' : 'Ieslēgts gaišais režīms');
    });
  }

  const searchInput = document.getElementById('module-search');
  const clearBtn = document.getElementById('clear-search');
  if (searchInput && clearBtn) {
    searchInput.addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      clearBtn.classList.toggle('hidden', state.searchQuery.length === 0);
      renderModules();
    });

    clearBtn.addEventListener('click', () => {
      state.searchQuery = '';
      searchInput.value = '';
      clearBtn.classList.add('hidden');
      searchInput.focus();
      renderModules();
    });
  }

  const filterButtons = document.querySelectorAll('.filter-chip');
  filterButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      filterButtons.forEach((b) => {
        b.classList.remove('is-active');
        b.setAttribute('aria-pressed', 'false');
      });
      btn.classList.add('is-active');
      btn.setAttribute('aria-pressed', 'true');
      state.activeFilter = btn.getAttribute('data-filter') || 'all';
      renderModules();
    });
  });

  const resetBtn = document.getElementById('reset-filters-btn');
  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      state.searchQuery = '';
      state.activeFilter = 'all';
      if (searchInput) searchInput.value = '';
      if (clearBtn) clearBtn.classList.add('hidden');
      filterButtons.forEach((b) => {
        const isAll = b.getAttribute('data-filter') === 'all';
        b.classList.toggle('is-active', isAll);
        b.setAttribute('aria-pressed', String(isAll));
      });
      renderModules();
    });
  }

  const installBtn = document.getElementById('install-pwa-btn');
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredInstallPrompt = e;
    if (installBtn) {
      installBtn.classList.remove('hidden');
    }
  });

  if (installBtn) {
    installBtn.addEventListener('click', async () => {
      if (!state.deferredInstallPrompt) return;
      state.deferredInstallPrompt.prompt();
      const result = await state.deferredInstallPrompt.userChoice;
      state.deferredInstallPrompt = null;
      installBtn.classList.add('hidden');
      if (result && result.outcome === 'accepted') {
        showSnackbar('Darba rīku portāls instalēts');
      }
    });
  }

  window.addEventListener('online', updateNetworkStatus);
  window.addEventListener('offline', updateNetworkStatus);
  updateNetworkStatus();

  renderModules();
  initServiceWorker();
}

document.addEventListener('DOMContentLoaded', initApp);
