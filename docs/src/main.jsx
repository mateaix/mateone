import remarkGfm from 'remark-gfm';
import { indexPages, findPages } from './search';
import { Home } from './Home';
import React, { useState, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import ReactMarkdown from 'react-markdown';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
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
import { languages, labels, loadGuide, sectionOrder } from './catalog';
import './style.css';

const plugins = [remarkGfm];
const Markdown = React.memo(ReactMarkdown);
const hashParts = () => location.hash.slice(1).split('/');
const fallback = Object.keys(languages).find((l) => navigator.language.startsWith(l.split('-')[0])) || 'en';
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
  );
}

function Highlight({ text, words }) {
  if (!words) return text;
  return text.split(words).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part));
}

function App() {
  const [[route, id, anchor], navigate] = useState(hashParts);
  const saved = localStorage.getItem('docs.language');
  const lang = Object.hasOwn(languages, route) ? route : Object.hasOwn(languages, saved) ? saved : fallback;
  const pages = React.use(loadGuide(lang)),
    t = React.useMemo(() => labels[lang].split('|'), [lang]);
  const index = Math.max(
      0,
      pages.findIndex((p) => p.id === id),
    ),
    page = pages[index];
  const [theme, changeTheme] = useState(() =>
    Math.max(0, themes.indexOf(localStorage.getItem('docs.theme'))),
  );
  const [panel, open] = useState(''),
    [query, search] = useState(''),
    [active, highlight] = useState(0);
  const [photo, zoom] = useState(null);
  const close = () => {
    open('');
    zoom(null);
    search('');
  };
  const link = (p = page, i = '', locale = lang) => '#' + locale + '/' + p.id + (i !== '' ? '/' + i : '');
  const Theme = themeIcons[theme];
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)');
    const apply = () =>
      (document.documentElement.dataset.theme =
        theme === 2 ? (media.matches ? 'dark' : 'light') : themes[theme]);
    apply();
    localStorage.setItem('docs.theme', themes[theme]);
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme]);
  useEffect(() => {
    function routeChange() {
      close();
      React.startTransition(() => navigate(hashParts()));
    }
    function keys(e) {
      if (e.key === 'Escape') close();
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
    localStorage.setItem('docs.language', lang);
    const headings = [...document.querySelectorAll('article h2')];
    const up = () => {
      if (
        window.scrollY > 0 &&
        window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2
      ) {
        highlight(headings.length - 1);
        return;
      }
      highlight(
        Math.max(
          0,
          headings.findLastIndex((el) => el.getBoundingClientRect().top <= 110),
        ),
      );
    };
    const frame = requestAnimationFrame(() => {
      const el = document.getElementById('part-' + anchor);
      if (el) el.scrollIntoView();
      else window.scrollTo(0, 0);
      up();
    });
    window.addEventListener('scroll', up);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', up);
    };
  }, [lang, page, anchor]);
  const entries = React.useMemo(() => (panel === 'search' ? indexPages(pages) : []), [pages, panel]);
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
    if (location.hash !== target) location.hash = target;
    else if (i === '') window.scrollTo(0, 0);
    else document.getElementById('part-' + i)?.scrollIntoView();
  }
  const md = React.useMemo(
    () => ({
      table: ({ children }) => (
        <div className="table-wrap" tabIndex={0}>
          <table>{children}</table>
        </div>
      ),
      pre: (props) => <Code t={t}>{props.children}</Code>,
      img: ({ src: path, alt }) => {
        const { vector, ...size } = __IMAGE_SIZES__[path] ?? {};
        const src = vector ?? path;
        return (
          <button
            className="shot"
            title={t[20]}
            aria-label={t[18] + ' · ' + alt}
            onClick={() => zoom({ src, alt, ratio: size.height ? size.width / size.height : 1 })}
          >
            <img src={src} alt={alt} {...size} loading="lazy" decoding="async" />
            <span>
              <ZoomIn />
              {alt}
            </span>
          </button>
        );
      },
    }),
    [t],
  );
  const comparison = React.useMemo(() => ({ ...md, ul: Comparison }), [md]);
  const product = page.id === 'product';
  const nav = (
    <nav aria-label={t[0]}>
      {sectionOrder.map((group) => (
        <div key={group}>
          <strong>{t[group]}</strong>
          {pages
            .filter((p) => p.group === group)
            .map((p) => (
              <a key={p.id} href={link(p)} aria-current={p === page ? 'page' : undefined} onClick={close}>
                <p.Icon />
                {p.menu}
              </a>
            ))}
        </div>
      ))}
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
        if (location.hash === link(page, i)) document.getElementById('part-' + i)?.scrollIntoView();
      }}
    >
      {heading}
    </a>
  ));
  const searchButton = (
    <button className="find" aria-label={t[1]} onClick={() => open('search')}>
      <Search />
      <span>{t[1]}</span>
      <kbd>{/Mac/.test(navigator.platform) ? '⌘' : 'Ctrl '}K</kbd>
    </button>
  );
  return (
    <>
      <header>
        {page.id !== 'home' && <div className="reading-progress" aria-hidden="true" />}
        <button className="mobile" aria-label={t[16]} onClick={() => open('nav')}>
          <Menu />
        </button>
        <a className="brand" href={link(pages[0])}>
          <img src="./logo.svg" alt="" />
          MateOne
        </a>
        <div className="crumb">
          <a href={link(pages[0])}>{t[0]}</a>
          <ChevronRight />
          {t[page.group]}
        </div>
        <div className="controls">
          {searchButton}
          <a
            className="repo"
            href="https://github.com/mateai/mateone"
            target="_blank"
            rel="noopener noreferrer"
            title={`GitHub · ${t[23]}`}
            aria-label={`GitHub · ${t[23]}`}
          >
            GitHub
          </a>
          <button
            aria-label={t[17]}
            aria-expanded={panel === 'lang'}
            onClick={() => open(panel === 'lang' ? '' : 'lang')}
          >
            <Languages />
            <span>{languages[lang]}</span>
            <ChevronDown />
          </button>
          <button
            aria-label={t[8]}
            aria-expanded={panel === 'theme'}
            onClick={() => open(panel === 'theme' ? '' : 'theme')}
          >
            <Theme />
          </button>
          {panel === 'lang' && (
            <div className="pop">
              {Object.entries(languages).map(([key, name]) => (
                <a key={key} href={link(page, anchor, key)} onClick={close}>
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
                  onClick={() => {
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
      </header>
      <aside>{nav}</aside>
      <main className={page.id === 'home' ? 'home-layout' : undefined}>
        {page.id === 'home' ? (
          <Home key={lang} page={page} lang={lang} />
        ) : (
          <>
            <article
              key={lang + page.id}
              className={product ? 'product' : page.id === 'compare' ? 'tool-guide' : undefined}
            >
              {product && (
                <div className="wordmark">
                  <img alt="" src="./logo.svg" />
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
                <Markdown remarkPlugins={plugins} components={md}>
                  {page.lead}
                </Markdown>
              </div>
              {page.sections.map(({ heading, body }, i) => (
                <section key={i}>
                  <h2 id={'part-' + i}>
                    <a href={link(page, i)}>{heading}</a>
                  </h2>
                  <Markdown remarkPlugins={plugins} components={product && i === 0 ? comparison : md}>
                    {body}
                  </Markdown>
                </section>
              ))}
              <button
                className="read-top"
                onClick={() => {
                  location.hash = link();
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
                  location.hash = link();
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
              <output>{results.length}</output>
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
              <p>{t[14]}</p>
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
    const lang = hashParts()[0] || localStorage.getItem('docs.language') || fallback;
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
createRoot(document.getElementById('root')).render(
  <GuideBoundary>
    <React.Suspense
      fallback={
        <div className="loading" role="status">
          MateOne
        </div>
      }
    >
      <App />
    </React.Suspense>
  </GuideBoundary>,
);
