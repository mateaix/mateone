import { Home } from './Home';
import React, { useState, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import Markdown from 'react-markdown';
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
import { languages, labels, guides, sectionOrder } from './catalog';
import './style.css';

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
      <button onClick={copy}>
        {state === 13 ? <Check /> : <Copy />}
        {t[state]}
      </button>
      <pre>{children}</pre>
    </div>
  );
}
function Modal({ close, label, children, type }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    el.showModal();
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

function App() {
  const [[route, id, anchor], navigate] = useState(hashParts);
  const saved = localStorage.getItem('docs.language');
  const lang = Object.hasOwn(languages, route) ? route : Object.hasOwn(languages, saved) ? saved : fallback;
  const pages = guides[lang] || guides.en,
    t = (labels[lang] || labels.en).split('|');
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
      navigate(hashParts());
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
    document.title = page.title + ' · MateOne ' + t[0];
    document.documentElement.lang = lang;
    localStorage.setItem('docs.language', lang);
    const up = () => {
      const headings = [...document.querySelectorAll('article h2')];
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
    let cancelled = false;
    const frame = requestAnimationFrame(async () => {
      // A deep link may follow several screenshots with different aspect ratios.
      if (anchor !== undefined) {
        const images = [...document.querySelectorAll('article img')];
        await Promise.allSettled(images.map((image) => image.decode()));
        if (cancelled) return;
      }
      const el = document.getElementById('part-' + anchor);
      if (el) el.scrollIntoView();
      else window.scrollTo(0, 0);
      up();
    });
    window.addEventListener('scroll', up);
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', up);
    };
  }, [lang, page, anchor]);
  const term = query.trim().toLowerCase();
  const results = pages.flatMap((p) => {
    if (!term || (p.menu + ' ' + p.title + ' ' + p.lead).toLowerCase().includes(term))
      return [{ p, i: '', text: p.lead }];
    return p.sections.flatMap(({ heading, body }, i) =>
      (heading + ' ' + body).toLowerCase().includes(term) ? [{ p, i, text: heading }] : [],
    );
  });
  const md = {
    pre: (props) => <Code t={t}>{props.children}</Code>,
    img: ({ src, alt }) => (
      <button
        className="shot"
        title={t[20]}
        aria-label={t[18] + ' · ' + alt}
        onClick={() => zoom({ src, alt })}
      >
        <img src={src} alt={alt} />
        <span>
          <ZoomIn />
          {alt}
        </span>
      </button>
    ),
  };
  const product = page.id === 'product';
  const nav = (
    <nav>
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
        <button className="mobile" aria-label={t[16]} onClick={() => open('nav')}>
          <Menu />
        </button>
        <a className="brand" href={link(pages[0])}>
          <img src="./logo.svg" alt="" />
          MateOne
        </a>
        <div className="crumb">
          {t[0]}
          <ChevronRight />
          {t[page.group]}
        </div>
        <div className="controls">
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
              <h1>{page.title}</h1>
              <div className="lead">
                <Markdown components={md}>{page.lead}</Markdown>
              </div>
              {page.sections.map(({ heading, body }, i) => (
                <section key={i}>
                  <h2 id={'part-' + i}>
                    <a href={link(page, i)}>{heading}</a>
                  </h2>
                  <Markdown components={product && i === 0 ? { ...md, ul: Comparison } : md}>{body}</Markdown>
                </section>
              ))}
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
              {page.sections.map(({ heading }, i) => (
                <a key={i} aria-current={active === i ? 'location' : undefined} href={link(page, i)}>
                  {heading}
                </a>
              ))}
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
                placeholder={t[1]}
                value={query}
                onChange={(e) => search(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    e.currentTarget.closest('dialog').querySelector('a')?.focus();
                  }
                  if (e.key === 'Enter' && results.length && !e.nativeEvent.isComposing) {
                    location.hash = link(results[0].p, results[0].i);
                    close();
                  }
                }}
              />
              <button onClick={close}>Esc</button>
            </label>
            {results.length ? (
              results.map(({ p, i, text }) => (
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
                  onClick={close}
                >
                  <p.Icon />
                  <div>
                    {p.title}
                    <small>{text.split('\n')[0]}</small>
                  </div>
                </a>
              ))
            ) : (
              <p>{t[14]}</p>
            )}
          </div>
        </Modal>
      )}
      {photo && (
        <Modal type="zoom" label={photo.alt} close={close}>
          <button aria-label={t[15]} onClick={close}>
            <img src={photo.src} alt={photo.alt} />
            <X />
          </button>
        </Modal>
      )}
    </>
  );
}
createRoot(document.getElementById('root')).render(<App />);
