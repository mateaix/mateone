import { guideURL } from './routes';
import { indexPages, findPages } from './search';
import { Home } from './Home';
import { topNavLabels } from './home-content';
import React, { useState, useEffect, useRef } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronDown,
  Copy,
  Languages,
  Menu,
  Monitor,
  Moon,
  Search,
  Sun,
  X,
  ZoomIn,
} from 'lucide-react';
import { languages, labels, loadGuide, restoreHome, sectionOrder, topicId } from './catalog';
import './base.css';
import './article.css';
import './product.css';
import './compare.css';
import './modals.css';

const initial = import.meta.env.SSR ? null : document.documentElement;
const entry = initial?.dataset.page ? [initial.lang, initial.dataset.page] : [];
// Published landing pages contain compiled copy. Keep the article parser off their critical path.
const { Markdown, imageSizes } = entry[1] === 'home' ? {} : await import('./markdown.jsx');
function hashParts() {
  if (location.hash.includes('/')) return location.hash.slice(1).split('/');
  const section = location.hash.match(/^#part-(\d+)$/);
  return section ? [...entry, section[1]] : entry;
}
const fallback = import.meta.env.SSR
  ? 'en'
  : Object.keys(languages).find((l) => navigator.language.startsWith(l.split('-')[0])) || 'en';
const skipLabels = {
  en: 'Skip to content',
  'zh-CN': '跳到正文',
  ja: '本文へ移動',
  es: 'Saltar al contenido',
  ko: '본문으로 건너뛰기',
};

function preference(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, value);
  } catch {
    // Blocked storage must not prevent reading or switching languages.
    return null;
  }
}

const themes = ['dark', 'light', 'system'];
const themeIcons = [Moon, Sun, Monitor];
function Code({ children, t }) {
  const [state, set] = useState(12);
  async function copy() {
    try {
      await navigator.clipboard.writeText(children.props.children.trimEnd());
      set(13);
    } catch {
      set(21);
    }
    setTimeout(() => set(12), 1800);
  }
  return (
    <div className="code">
      <div className="code-tools">
        <span>{children.props.className?.replace('language-', '') || 'text'}</span>
        <button onClick={copy} aria-live="polite">
          {state === 13 ? <Check /> : <Copy />}
          {t[state]}
        </button>
      </div>
      <pre tabIndex={0}>{children}</pre>
    </div>
  );
}
function Modal({ close, label, children, type }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    el.showModal();
    if (type === 'drawer') el.querySelector('[aria-current]')?.scrollIntoView({ block: 'center' });
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={type}
      aria-label={label}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      {children}
    </dialog>
  );
}
const viewerLabels = {
  en: ['Zoom out', 'Fit to window', 'Zoom in', 'Open original'],
  'zh-CN': ['缩小', '适应窗口', '放大', '打开原图'],
  ja: ['縮小', '画面に合わせる', '拡大', '原寸で開く'],
  es: ['Reducir', 'Ajustar a la ventana', 'Ampliar', 'Abrir original'],
  ko: ['축소', '창에 맞추기', '확대', '원본 열기'],
};

function ImageViewer({ photo, lang, close, dismiss }) {
  const [out, fit, enlarge, original] = viewerLabels[lang];
  const [scale, setScale] = useState(1);
  const change = (step) => setScale((value) => Math.min(6, Math.max(1, value + step)));
  return (
    <Modal type="zoom" label={photo.alt} close={close}>
      <div
        className="viewer"
        onKeyDown={(event) => {
          if (event.key === '0') setScale(1);
          if (event.key === '-') change(-1);
          if (['+', '='].includes(event.key)) change(1);
        }}
      >
        <div className="viewer-bar">
          <button title={out} aria-label={out} disabled={scale === 1} onClick={() => change(-1)}>
            −
          </button>
          <button title={fit} aria-label={fit} onClick={() => setScale(1)}>
            {scale}×
          </button>
          <button title={enlarge} aria-label={enlarge} disabled={scale === 6} onClick={() => change(1)}>
            +
          </button>
          <a href={photo.src} target="_blank" rel="noopener" aria-label={original} title={original}>
            ↗
          </a>
          <button aria-label={dismiss} onClick={close}>
            <X />
          </button>
        </div>
        <div className="viewer-pan" tabIndex={0}>
          <img src={photo.src} alt={photo.alt} style={{ '--scale': scale, '--ratio': photo.ratio }} />
        </div>
        <div className="viewer-caption">{photo.alt}</div>
      </div>
    </Modal>
  );
}

// The opening example uses two paragraphs per option, so it also reads as plain Markdown.
function Comparison({ children }) {
  const [selected, select] = useState(0);
  const choices = React.Children.toArray(children)
    .filter(React.isValidElement)
    .map((item) => React.Children.toArray(item.props.children).filter(React.isValidElement));
  if (!choices.length || choices.some((parts) => parts.length !== 2)) return <ul>{children}</ul>;
  return (
    <>
      <ul className="static-content">{children}</ul>
      <div className="comparison">
        {choices.map(([option], i) => (
          <button key={i} type="button" aria-pressed={selected === i} onClick={() => select(i)}>
            <b>{String.fromCharCode(65 + i)}</b>
            <span>{option.props.children}</span>
          </button>
        ))}
        <div role="status">
          <span>00:09</span>
          {choices[selected][1]}
        </div>
      </div>
    </>
  );
}

function Highlight({ text, words }) {
  if (!words) return text;
  return text.split(words).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part));
}

export function App({ start, guide, sizes }) {
  const [[route, id, anchor], navigate] = useState(start ?? hashParts);
  const saved = start ? null : preference('docs.language');
  const lang = Object.hasOwn(languages, route) ? route : Object.hasOwn(languages, saved) ? saved : fallback;
  const pages = guide ?? React.use(loadGuide(lang)),
    t = React.useMemo(() => labels[lang].split('|'), [lang]);
  const index = Math.max(
      0,
      pages.findIndex((p) => p.id === id),
    ),
    page = pages[index];
  const [theme, changeTheme] = useState(null);
  const [shortcut, setShortcut] = useState('Ctrl K');
  useEffect(() => {
    delete document.documentElement.dataset.static;
    changeTheme(Math.max(0, themes.indexOf(preference('docs.theme'))));
    if (/Mac/.test(navigator.platform)) setShortcut('⌘K');
  }, []);
  const [panel, open] = useState(''),
    [query, search] = useState(''),
    [active, highlight] = useState(0);
  const menuTrigger = useRef(null);
  const toggleMenu = (event, name) => {
    menuTrigger.current = event.currentTarget;
    open(panel === name ? '' : name);
  };
  const [photo, zoom] = useState(null);
  const close = () => {
    open('');
    zoom(null);
    search('');
  };
  const link = (p = page, i = '', locale = lang) => guideURL(locale, p.id, i);
  const Theme = themeIcons[theme ?? 0];
  useEffect(() => {
    if (theme === null) return;
    const media = matchMedia('(prefers-color-scheme: dark)');
    const apply = () =>
      (document.documentElement.dataset.theme =
        theme === 2 ? (media.matches ? 'dark' : 'light') : themes[theme]);
    apply();
    preference('docs.theme', themes[theme]);
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme]);
  useEffect(() => {
    function routeChange() {
      close();
      React.startTransition(() => navigate(hashParts()));
    }
    function keys(e) {
      if (e.key === 'Escape') {
        if (document.querySelector('.controls .pop')) menuTrigger.current?.focus();
        close();
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        close();
        open('search');
      }
    }
    function outside(e) {
      if (!e.target.closest('.controls')) open((v) => (['theme', 'lang'].includes(v) ? '' : v));
    }
    window.addEventListener('hashchange', routeChange);
    window.addEventListener('keydown', keys);
    window.addEventListener('pointerdown', outside);
    return () => {
      window.removeEventListener('hashchange', routeChange);
      window.removeEventListener('keydown', keys);
      window.removeEventListener('pointerdown', outside);
    };
  }, []);
  useEffect(() => {
    const current = document.querySelector('aside a[aria-current]');
    current?.scrollIntoView({ block: 'nearest' });
    document.title = page.title + ' · MateOne ' + t[0];
    document.documentElement.lang = lang;
    preference('docs.language', lang);
    const headings = [...document.querySelectorAll('article h2')];
    const up = () => {
      if (
        window.scrollY > 0 &&
        window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2
      ) {
        highlight(headings.length - 1);
        return;
      }
      highlight(Math.max(0, headings.filter((el) => el.getBoundingClientRect().top <= 110).length - 1));
    };
    const frame = requestAnimationFrame(() => {
      const el = document.getElementById('part-' + anchor);
      if (el) el.scrollIntoView();
      else window.scrollTo(0, 0);
      up();
    });
    let pending;
    const scroll = () => {
      cancelAnimationFrame(pending);
      pending = requestAnimationFrame(up);
    };
    window.addEventListener('scroll', scroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(pending);
      window.removeEventListener('scroll', scroll);
    };
  }, [lang, page, anchor]);
  const [fullGuide, setFullGuide] = useState(null);
  const compact = Boolean(page.copy);
  const searching = compact && !fullGuide;
  const warmSearch = () => {
    if (searching) loadGuide(lang).catch(() => {});
  };
  useEffect(() => {
    if (panel !== 'search') {
      if (fullGuide?.length === 0) setFullGuide(null);
      return;
    }
    if (!compact || fullGuide) return;
    let cancelled = false;
    loadGuide(lang)
      .then((data) => {
        if (!cancelled) setFullGuide(data);
      })
      .catch(() => {
        if (!cancelled) setFullGuide([]);
      });
    return () => {
      cancelled = true;
    };
  }, [panel, compact, lang, fullGuide]);
  const entries = React.useMemo(() => {
    if (panel !== 'search') return [];
    if (compact && !fullGuide?.length) return pages.map((p) => ({ p, i: '', title: p.title, body: '' }));
    return indexPages(fullGuide ?? pages);
  }, [pages, panel, compact, fullGuide]);
  const results = React.useMemo(() => findPages(entries, query), [entries, query]);
  const words = React.useMemo(() => {
    if (!query.trim()) return null;
    const terms = query
      .trim()
      .split(/\s+/)
      .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    return new RegExp('(' + terms.join('|') + ')', 'gi');
  }, [query]);
  function openResult({ p, i }) {
    const target = link(p, i);
    close();
    if (location.href !== new URL(target, location.href).href) location.assign(target);
    else if (i === '') window.scrollTo(0, 0);
    else document.getElementById('part-' + i)?.scrollIntoView();
  }
  const eagerPath = React.useMemo(() => {
    if (page.id === 'home') return null;
    const chunks = [page.lead, ...page.sections.map((s) => s.heading + '\n' + s.body)];
    let chars = 0;
    for (const chunk of chunks) {
      const m = chunk.match(/!\[[^\]]*\]\(([^)\s]+)\)/);
      if (m) {
        chars += chunk.slice(0, m.index).replace(/\[([^\]]*)\]\([^)]+\)/g, '$1').length;
        return chars < 900 ? m[1] : null;
      }
      chars += chunk.replace(/\[([^\]]*)\]\([^)]+\)/g, '$1').length;
      if (chars >= 900) return null;
    }
    return null;
  }, [page]);
  const md = React.useMemo(
    () => ({
      table: ({ children }) => (
        <div className="table-wrap" tabIndex={0}>
          <table>{children}</table>
        </div>
      ),
      pre: (props) => <Code t={t}>{props.children}</Code>,
      img: ({ src: path, alt }) => {
        const { vector, variants, ...size } = imageSizes[path] ?? {};
        const src = vector ?? path;
        const eager = path === eagerPath;
        const hasVariants = !vector && variants?.length > 0;
        const srcSet = hasVariants
          ? [
              ...variants.map((v) => `${v.path} ${v.w}w`),
              ...(size.width > variants.at(-1).w ? [`${src} ${size.width}w`] : []),
            ].join(', ')
          : undefined;
        const imgSizes = hasVariants
          ? `(max-width: 900px) min(${size.width}px, calc(88vw - 2px)), min(${Math.min(758, size.width)}px, 92vw - 254px)`
          : undefined;
        return (
          <button
            className="shot"
            title={t[20]}
            aria-label={t[18] + ' · ' + alt}
            data-src={src}
            data-alt={alt}
            data-ratio={size.height ? size.width / size.height : 1}
            onClick={() => zoom({ src, alt, ratio: size.height ? size.width / size.height : 1 })}
          >
            <img
              src={hasVariants ? variants.at(-1).path : src}
              srcSet={srcSet}
              sizes={hasVariants ? (eager ? imgSizes : 'auto, ' + imgSizes) : undefined}
              alt=""
              {...size}
              loading={eager ? 'eager' : 'lazy'}
              fetchPriority={eager ? 'high' : 'low'}
              decoding="async"
            />
            <span>
              <ZoomIn />
              {alt}
            </span>
          </button>
        );
      },
    }),
    [t, eagerPath],
  );
  const comparison = React.useMemo(() => ({ ...md, ul: Comparison }), [md]);
  const product = page.id === 'product';
  const isHome = page.id === 'home';
  const topNav = topNavLabels[lang] || topNavLabels.en;
  const nav = (
    <nav aria-label={t[0]}>
      {sectionOrder.map((group) => {
        const items = pages.filter((p) => p.group === group && p.id !== 'home');
        if (!items.length) return null;
        return (
          <details key={group} className="nav-group" open={group === page.group || isHome && group === 2}>
            <summary>
              <strong>{t[group]}</strong>
              <span className="nav-count">{items.length}</span>
              <ChevronDown />
            </summary>
            <div className="nav-items">
              {items.map((p) => (
                <a key={p.id} href={link(p)} aria-current={p === page ? 'page' : undefined} onClick={close}>
                  <p.Icon />
                  {p.menu}
                </a>
              ))}
            </div>
          </details>
        );
      })}
    </nav>
  );
  const sections = page.sections.map(({ heading }, i) => (
    <a
      key={i}
      aria-current={active === i ? 'location' : undefined}
      href={link(page, i)}
      onClick={(e) => {
        const menu = e.currentTarget.closest('details');
        if (menu) menu.open = false;
        if (location.href === e.currentTarget.href) document.getElementById('part-' + i)?.scrollIntoView();
      }}
    >
      {heading}
    </a>
  ));
  const searchButton = (
    <button
      className="find"
      onPointerEnter={warmSearch}
      onFocus={warmSearch}
      aria-haspopup="dialog"
      aria-keyshortcuts="Control+k Meta+k"
      aria-label={t[1] + ' ' + shortcut}
      onClick={() => open('search')}
    >
      <Search />
      <span>{t[1]}</span>
      <kbd aria-hidden="true">{shortcut}</kbd>
    </button>
  );
  return (
    <>
      <a
        className="skip"
        href="#content"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById('content').focus({ preventScroll: true });
          window.scrollTo(0, 0);
        }}
      >
        {skipLabels[lang]}
      </a>
      <header className={isHome ? 'is-home' : undefined}>
        <div className="header-inner">
          {!isHome && <div className="reading-progress" aria-hidden="true" />}
          <button className="mobile" aria-haspopup="dialog" aria-label={t[16]} onClick={() => open('nav')}>
            <Menu />
          </button>
          <a className="brand" href={link(pages[0])}>
            <img width="30" height="30" src="./logo.svg" alt="" />
            MateOne
          </a>
          <nav className="top-nav" aria-label={topNav.aria}>
            {isHome
              ? topNav.homeLinks.map(([target, label]) => (
                  <a key={target} href={target.startsWith('#') ? target : guideURL(lang, target)}>
                    {label}
                  </a>
                ))
              : (
                  <>
                    {topNav.groupTabs.map(([group, label, targetId]) => (
                      <a
                        key={group}
                        href={guideURL(lang, targetId)}
                        aria-current={page.id !== 'changelog' && page.group === group ? 'true' : undefined}
                      >
                        {label}
                      </a>
                    ))}
                    <a
                      key="changelog"
                      href={guideURL(lang, 'changelog')}
                      aria-current={page.id === 'changelog' ? 'page' : undefined}
                    >
                      {topNav.changelogLabel}
                    </a>
                  </>
                )}
          </nav>
          <div
            className="controls"
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget))
                open((value) => (['theme', 'lang'].includes(value) ? '' : value));
            }}
          >
            {searchButton}
            <a
              className="repo"
              href="https://github.com/mateaix/mateone"
              target="_blank"
              rel="noopener noreferrer"
              title={`GitHub · ${t[23]}`}
              aria-label={`GitHub · ${t[23]}`}
            >
              GitHub
            </a>
            <button
              aria-label={languages[lang] + ' · ' + t[17]}
              aria-expanded={panel === 'lang'}
              onClick={(event) => toggleMenu(event, 'lang')}
            >
              <Languages />
              <span lang={lang}>{languages[lang]}</span>
              <ChevronDown />
            </button>
            <button
              aria-label={t[8]}
              aria-expanded={panel === 'theme'}
              onClick={(event) => toggleMenu(event, 'theme')}
            >
              <Theme />
            </button>
            {panel === 'lang' && (
              <div className="pop">
                {Object.entries(languages).map(([key, name]) => (
                  <a key={key} lang={key} hrefLang={key} href={link(page, anchor, key)} onClick={close}>
                    {name}
                    {key === lang && <Check />}
                  </a>
                ))}
              </div>
            )}
            {panel === 'theme' && (
              <div className="pop">
                {themeIcons.map((Icon, i) => (
                  <button
                    key={i}
                    aria-pressed={i === theme}
                    onClick={() => {
                      menuTrigger.current?.focus();
                      changeTheme(i);
                      close();
                    }}
                  >
                    <Icon />
                    {t[i + 9]}
                    {theme === i && <Check />}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </header>
      {!isHome && <aside>{nav}</aside>}
      <main id="content" tabIndex={-1} className={isHome ? 'home-layout' : undefined}>
        {isHome ? (
          <Home Markdown={Markdown} key={lang} page={page} lang={lang} imageSizes={sizes ?? imageSizes} />
        ) : (
          <>
            <article
              key={lang + page.id}
              className={product ? 'product' : page.id === 'compare' ? 'tool-guide' : undefined}
            >
              {product && (
                <div className="wordmark">
                  <img alt="" width="30" height="30" src="./logo.svg" />
                  MateOne
                </div>
              )}
              {!product && <div className="brand-line">{t[page.group]}</div>}
              <h1>{page.title}</h1>
              <details className="outline">
                <summary>
                  {t[5]}
                  <ChevronDown />
                </summary>
                {sections}
              </details>
              <div className="lead">
                <Markdown components={md}>{page.lead}</Markdown>
              </div>
              {page.sections.map(({ heading, body }, i) => (
                <section key={i}>
                  <h2 id={'part-' + i}>
                    <a href={link(page, i)}>{heading}</a>
                  </h2>
                  <Markdown components={product && i === 0 ? comparison : md}>{body}</Markdown>
                </section>
              ))}
              <button
                className="read-top"
                onClick={() => {
                  if (location.hash) history.replaceState(null, '', link());
                  window.scrollTo(0, 0);
                }}
              >
                <ArrowUp />
                {t[19]}
              </button>
              <footer>
                {[index - 1, index + 1].map((n, i) =>
                  pages[n] ? (
                    <a key={n} href={link(pages[n])}>
                      <span>
                        {!i && <ArrowLeft />}
                        {t[6 + i]}
                        {!!i && <ArrowRight />}
                      </span>
                      {pages[n].menu}
                    </a>
                  ) : (
                    <div key={n} />
                  ),
                )}
              </footer>
            </article>
            <div className="toc">
              <strong>{t[5]}</strong>
              {sections}
              <button
                onClick={() => {
                  if (location.hash) history.replaceState(null, '', link());
                  window.scrollTo(0, 0);
                }}
              >
                <ArrowUp />
                {t[19]}
              </button>
            </div>
          </>
        )}
      </main>
      {panel === 'nav' && (
        <Modal type="drawer" label={t[0]} close={close}>
          <div>
            <button aria-label={t[15]} onClick={close}>
              <X />
            </button>
            {nav}
          </div>
        </Modal>
      )}
      {panel === 'search' && (
        <Modal type="search" label={t[1]} close={close}>
          <div>
            <label>
              <Search />
              <input
                autoFocus
                aria-label={t[1]}
                maxLength={120}
                autoComplete="off"
                placeholder={t[1]}
                value={query}
                onChange={(e) => search(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return;
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    e.currentTarget.closest('dialog').querySelector('a')?.focus();
                  }
                  if (e.key === 'Enter' && results.length && !e.nativeEvent.isComposing) {
                    openResult(results[0]);
                  }
                }}
              />
              <output aria-busy={searching}>{searching ? '…' : results.length}</output>
              <button aria-label={t[15]} onClick={close}>
                <X />
              </button>
            </label>
            {results.length ? (
              results.map(({ p, i, title, body }) => (
                <a
                  key={p.id + i}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                      e.preventDefault();
                      const target =
                        e.key === 'ArrowDown'
                          ? e.currentTarget.nextElementSibling
                          : e.currentTarget.previousElementSibling;
                      if (target?.tagName === 'LABEL') target.querySelector('input').focus();
                      else target?.focus();
                    }
                  }}
                  href={link(p, i)}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                    e.preventDefault();
                    openResult({ p, i });
                  }}
                >
                  <p.Icon />
                  <div>
                    {i !== '' && <small>{p.menu}</small>}
                    <Highlight text={title} words={words} />
                    <small>
                      <Highlight text={body} words={words} />
                    </small>
                  </div>
                </a>
              ))
            ) : (
              <p role="status">{searching ? t[1] + '…' : t[14]}</p>
            )}
          </div>
        </Modal>
      )}
      {photo && <ImageViewer photo={photo} lang={lang} close={close} dismiss={t[15]} />}
    </>
  );
}
// A stale tab may reference a language chunk from the previous deployment.
class GuideBoundary extends React.Component {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    const lang = hashParts()[0] || preference('docs.language') || fallback;
    const retry = {
      en: 'Reload documentation',
      'zh-CN': '重新加载文档',
      ja: '文書を再読み込み',
      ko: '문서 새로고침',
      es: 'Recargar documentación',
    };
    return (
      <button className="loading" onClick={() => location.reload()}>
        {retry[lang] || retry.en} ↻
      </button>
    );
  }
}
async function startSite() {
  // Portable builds don't assume a host or deployment subdirectory.
  for (const link of document.querySelectorAll('link[rel="canonical"], link[hreflang]')) {
    if (link.getAttribute('href').startsWith('./')) link.setAttribute('href', link.href);
  }
  const socialURL = document.querySelector('meta[property="og:url"]');
  if (socialURL?.content.startsWith('./')) socialURL.content = new URL(socialURL.content, location.href).href;
  const [lang, id, section] = hashParts();
  const root = document.getElementById('root');
  if (import.meta.env.PROD && location.hash.includes('/') && Object.hasOwn(languages, lang)) {
    location.replace(guideURL(lang, topicId(id), /^\d+$/.test(section) ? section : ''));
    return;
  }
  if (initial.dataset.index) {
    const saved = preference('docs.language');
    const preferred = Object.hasOwn(languages, saved) ? saved : fallback;
    if (preferred !== entry[0]) {
      location.replace(guideURL(preferred, 'home', section));
      return;
    }
  }
  if (entry.length) {
    const data = document.getElementById('home-guide');
    const guide = data ? restoreHome(JSON.parse(data.textContent)) : await loadGuide(entry[0]);
    hydrateRoot(
      root,
      <GuideBoundary>
        <App guide={guide} />
      </GuideBoundary>,
    );
  } else {
    createRoot(root).render(
      <GuideBoundary>
        <App />
      </GuideBoundary>,
    );
  }
}
if (!import.meta.env.SSR) {
  startSite().catch(() => {
    // A cached page can outlive its locale chunk. Keep the static content usable.
    document.documentElement.dataset.static = 'true';
  });
}
