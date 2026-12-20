import { guideURL } from './routes';

// Keep cold-load metadata free of Lucide icons and Markdown bundles.
export const languages = {
  'zh-CN': '简体中文',
  en: 'English',
  ja: '日本語',
  es: 'Español',
  ko: '한국어',
};

export const labels = {
  'zh-CN':
    '文档中心|搜索文档|快速入门|日常使用|使用帮助|本页目录|上一页|下一页|外观|暗黑|浅色|跟随系统|复制|已复制|没有找到相关内容|关闭|展开导航|语言|放大截图|返回顶部|示例界面|复制失败，请手动复制|模型配置|源代码仓库|工程指南',
  en: 'Docs|Search docs|Get started|Workspace|Help|On this page|Previous|Next|Appearance|Dark|Light|System|Copy|Copied|No results|Close|Open navigation|Language|Enlarge image|Back to top|Example screen|Select and copy manually|Model setup|Source repository|Engineering',
  ja: 'ドキュメント|ドキュメントを検索|はじめに|ワークスペース|ヘルプ|このページの内容|前へ|次へ|外観|ダーク|ライト|システム|コピー|コピーしました|該当する記事はありません|閉じる|メニュー|言語|画像を拡大|トップへ|画面例|手動でコピーしてください|モデル設定|ソースコード|開発ガイド',
  es: 'Documentación|Buscar en la guía|Primeros pasos|Espacio de trabajo|Ayuda|En esta página|Anterior|Siguiente|Apariencia|Oscuro|Claro|Sistema|Copiar|Copiado|Sin resultados|Cerrar|Abrir menú|Idioma|Ampliar imagen|Volver arriba|Pantalla de ejemplo|Copia el texto manualmente|Configurar modelos|Repositorio de código|Guía técnica',
  ko: '문서|문서 검색|시작하기|작업 공간|도움말|이 페이지에서|이전|다음|화면 설정|다크|라이트|시스템|복사|복사됨|검색 결과 없음|닫기|메뉴 열기|언어|이미지 확대|맨 위로|화면 예시|직접 복사하세요|모델 설정|소스 저장소|개발 가이드',
};

export const themes = ['dark', 'light', 'system'];

export function pref(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, value);
  } catch {
    return null;
  }
}

export function fallbackLang() {
  return Object.keys(languages).find((l) => navigator.language.startsWith(l.split('-')[0])) || 'en';
}

export function iconSvg(paths, className = '') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  if (className) svg.setAttribute('class', className);
  svg.innerHTML = paths;
  return svg;
}

const ICONS = {
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  moon: '<path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
  monitor: '<rect width="20" height="14" x="2" y="3" rx="2"/><path d="M8 21h8m-4-4v4"/>',
};

const THEME_ICONS = [ICONS.moon, ICONS.sun, ICONS.monitor];

const VALID_IDS = new Set([
  'home',
  'product',
  'intro',
  'compare',
  'install',
  'desktop',
  'settings',
  'models',
  'provider',
  'local',
  'manage',
  'accounts',
  'chat',
  'arena',
  'review',
  'orca',
  'agents',
  'workflow',
  'packaging',
  'architecture',
  'storage',
  'help',
]);

export function initShell({ onRedirect } = {}) {
  const html = document.documentElement;
  const lang = Object.hasOwn(languages, html.lang) ? html.lang : 'en';
  const pageId = html.dataset.page || 'home';
  const t = labels[lang].split('|');

  // Resolve portable relative canonical, hreflang, and og:url tags in browser.
  for (const link of document.querySelectorAll('link[rel="canonical"], link[hreflang]')) {
    const raw = link.getAttribute('href');
    if (raw && raw.startsWith('./')) link.setAttribute('href', link.href);
  }
  const socialURL = document.querySelector('meta[property="og:url"]');
  if (socialURL?.content.startsWith('./')) socialURL.content = new URL(socialURL.content, location.href).href;

  // Redirect legacy hash links (#en/install/1) to prerendered pages.
  if (location.hash.includes('/')) {
    const [rLang, rId, rSec] = location.hash.slice(1).split('/');
    if (Object.hasOwn(languages, rLang)) {
      const targetId = VALID_IDS.has(rId) ? rId : 'home';
      location.replace(guideURL(rLang, targetId, /^\d+$/.test(rSec) ? rSec : ''));
      if (onRedirect) onRedirect();
      return null;
    }
  }

  // Index redirect to saved or browser language preference.
  if (html.dataset.index) {
    const saved = pref('docs.language');
    const preferred = Object.hasOwn(languages, saved) ? saved : fallbackLang();
    if (preferred !== lang) {
      const section = location.hash.match(/^#part-(\d+)$/)?.[1] || '';
      location.replace(guideURL(preferred, 'home', section));
      if (onRedirect) onRedirect();
      return null;
    }
  }

  delete html.dataset.static;
  pref('docs.language', lang);

  // Theme management.
  const media = matchMedia('(prefers-color-scheme: dark)');
  let themeIndex = Math.max(0, themes.indexOf(pref('docs.theme')));
  const header = document.querySelector('header');
  const controls = header?.querySelector('.controls');
  const langBtn = controls?.querySelector('button[aria-expanded]:not(:last-of-type)') || controls?.querySelectorAll('button[aria-expanded]')[0];
  const themeBtn = controls?.querySelectorAll('button[aria-expanded]')[1];

  const applyTheme = () => {
    html.dataset.theme = themeIndex === 2 ? (media.matches ? 'dark' : 'light') : themes[themeIndex];
    if (themeBtn) {
      themeBtn.innerHTML = '';
      themeBtn.append(iconSvg(THEME_ICONS[themeIndex]));
    }
  };
  applyTheme();
  media.addEventListener('change', () => {
    if (themeIndex === 2) applyTheme();
  });

  // Search button shortcut label on macOS.
  const findBtn = controls?.querySelector('.find');
  if (findBtn && /Mac/.test(navigator.platform)) {
    const kbd = findBtn.querySelector('kbd');
    if (kbd) kbd.textContent = '⌘K';
    findBtn.setAttribute('aria-label', t[1] + ' ⌘K');
  }

  // Dropdown menus (language & theme).
  let openMenu = '';
  let menuPop = null;
  let menuTrigger = null;

  const closeMenu = (restoreFocus = false) => {
    if (menuPop) {
      // Removing a focused link synchronously dispatches focusout and can re-enter closeMenu.
      const pop = menuPop;
      menuPop = null;
      pop.remove();
    }
    langBtn?.setAttribute('aria-expanded', 'false');
    themeBtn?.setAttribute('aria-expanded', 'false');
    openMenu = '';
    if (restoreFocus && menuTrigger) menuTrigger.focus();
  };

  const renderLangMenu = () => {
    const section = location.hash.match(/^#part-(\d+)$/)?.[1] || '';
    const pop = document.createElement('div');
    pop.className = 'pop';
    for (const [key, name] of Object.entries(languages)) {
      const a = document.createElement('a');
      a.lang = key;
      a.hreflang = key;
      a.href = guideURL(key, pageId, section);
      a.textContent = name;
      if (key === lang) a.append(iconSvg(ICONS.check, 'lucide-check'));
      a.addEventListener('click', () => closeMenu());
      pop.append(a);
    }
    return pop;
  };

  const renderThemeMenu = () => {
    const pop = document.createElement('div');
    pop.className = 'pop';
    THEME_ICONS.forEach((paths, i) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('aria-pressed', String(i === themeIndex));
      btn.append(iconSvg(paths), document.createTextNode(t[i + 9]));
      if (i === themeIndex) btn.append(iconSvg(ICONS.check, 'lucide-check'));
      btn.addEventListener('click', () => {
        themeIndex = i;
        pref('docs.theme', themes[i]);
        applyTheme();
        closeMenu(true);
      });
      pop.append(btn);
    });
    return pop;
  };

  const toggleMenu = (btn, name) => {
    if (openMenu === name) {
      closeMenu();
      return;
    }
    closeMenu();
    openMenu = name;
    menuTrigger = btn;
    btn.setAttribute('aria-expanded', 'true');
    menuPop = name === 'lang' ? renderLangMenu() : renderThemeMenu();
    controls.append(menuPop);
  };

  langBtn?.addEventListener('click', () => toggleMenu(langBtn, 'lang'));
  themeBtn?.addEventListener('click', () => toggleMenu(themeBtn, 'theme'));
  controls?.addEventListener('focusout', (e) => {
    if (!controls.contains(e.relatedTarget)) closeMenu();
  });
  window.addEventListener('pointerdown', (e) => {
    if (openMenu && !e.target.closest('.controls')) closeMenu();
  });

  // Mobile navigation drawer.
  let drawer = null;
  const closeDrawer = () => {
    if (!drawer) return;
    drawer.close();
    drawer.remove();
    drawer = null;
  };
  const openDrawer = () => {
    if (drawer) return;
    const sourceNav = document.querySelector('aside nav') || document.querySelector('#drawer-nav nav');
    if (!sourceNav) return;
    drawer = document.createElement('dialog');
    drawer.className = 'drawer';
    drawer.setAttribute('aria-label', t[0]);
    const wrap = document.createElement('div');
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', t[15]);
    closeBtn.append(iconSvg(ICONS.x));
    closeBtn.addEventListener('click', closeDrawer);
    const clonedNav = sourceNav.cloneNode(true);
    clonedNav.addEventListener('click', (e) => {
      if (e.target.closest('a')) closeDrawer();
    });
    wrap.append(closeBtn, clonedNav);
    drawer.append(wrap);
    drawer.addEventListener('cancel', (e) => {
      e.preventDefault();
      closeDrawer();
    });
    drawer.addEventListener('click', (e) => {
      if (e.target === drawer) closeDrawer();
    });
    document.body.append(drawer);
    drawer.showModal();
    drawer.querySelector('[aria-current]')?.scrollIntoView({ block: 'center' });
  };
  header?.querySelector('.mobile')?.addEventListener('click', openDrawer);

  // Skip to content & back to top.
  document.querySelector('.skip')?.addEventListener('click', (e) => {
    e.preventDefault();
    document.getElementById('content')?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  });
  for (const topBtn of document.querySelectorAll('.read-top, .toc button')) {
    topBtn.addEventListener('click', () => {
      if (location.hash) history.replaceState(null, '', guideURL(lang, pageId));
      window.scrollTo(0, 0);
    });
  }

  // Lazy search modal.
  let searchLoading = false;
  let closeActiveSearch = null;
  const warmSearch = () => {
    import('./search-modal.js').catch(() => {});
  };
  const openSearch = async () => {
    if (searchLoading || document.querySelector('dialog.search')) return;
    closeMenu();
    closeDrawer();
    searchLoading = true;
    try {
      const { openSearchModal } = await import('./search-modal.js');
      closeActiveSearch = openSearchModal({ lang, t, onClose: () => (closeActiveSearch = null) });
    } finally {
      searchLoading = false;
    }
  };
  findBtn?.addEventListener('pointerenter', warmSearch, { once: true });
  findBtn?.addEventListener('focus', warmSearch, { once: true });
  findBtn?.addEventListener('click', openSearch);

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && openMenu) {
      closeMenu(true);
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (closeActiveSearch) closeActiveSearch();
      openSearch();
    }
  });

  // Scroll active sidebar link into view only when sidebar is visible.
  if (window.innerWidth > 900) {
    requestAnimationFrame(() => {
      document.querySelector('aside a[aria-current]')?.scrollIntoView({ block: 'nearest' });
    });
  }

  return { lang, pageId, t };
}
