import { guideURL } from './routes';
import { useEffect, useRef, useState, useMemo } from 'react';
import { ArrowRight, Check, ChevronDown, Copy, Pause, Play, RotateCcw } from 'lucide-react';
import './home.css';
import { duration, scripts } from './film';
import { Film } from './FilmView.jsx';
import { homeContent } from './home-content';
import { languages } from './catalog-data';

const controls = {
  'zh-CN': ['播放动画', '暂停动画', '选择节点查看说明'],
  en: ['Play animation', 'Pause animation', 'Select a node for details'],
  ja: ['再生', '一時停止', '各項目を選択して詳細を表示'],
  es: ['Reproducir', 'Pausar', 'Selecciona un nodo'],
  ko: ['재생', '일시 정지', '항목을 선택해 설명을 확인하세요'],
};
const views = {
  'zh-CN': ['拖动旋转 · 点选模型', '重置视角'],
  en: ['Drag to rotate · Select a model', 'Reset view'],
  ja: ['ドラッグで回転 · モデルを選択', '視点を戻す'],
  es: ['Gira al arrastrar · Elige un modelo', 'Restablecer vista'],
  ko: ['드래그로 회전 · 모델 선택', '시점 초기화'],
};
const posterSizes = '(max-width: 900px) calc(88vw - 2px), min(1038px, 92vw - 2px)';

function Diagram({ script, Markdown, body, index, lang, film, screen, opener }) {
  const ref = useRef(null),
    engine = useRef(null);
  const start = useRef(null);
  const [requested, request] = useState(false);
  const [unavailable, markUnavailable] = useState(false);
  const [ready, setReady] = useState(false);
  const [chapter, setChapter] = useState(0);
  const [active, select] = useState(0);
  const [play, setPlay] = useState(
    () => import.meta.env.SSR || !matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  useEffect(() => {
    const preference = matchMedia('(prefers-reduced-motion: reduce)');
    const change = () => setPlay(!preference.matches);
    preference.addEventListener('change', change);
    return () => preference.removeEventListener('change', change);
  }, []);
  const [poster, ...nodes] = body.split(/\n\n+/);
  const image = poster.match(/\]\(([^)]+)\)/)?.[1];
  const items = nodes.map((line) => line.split('**'));
  const loadScene = requested || film;
  useEffect(() => {
    if (!loadScene) return;
    let closed = false;
    const canvas = ref.current;
    const lost = () => {
      markUnavailable(true);
      setReady(false);
      engine.current?.dispose();
      engine.current = null;
    };
    canvas.addEventListener('webglcontextlost', lost);
    if (canvas.getContext('webgl2', { antialias: true, alpha: true })) {
      import('./scenes')
        .then(({ mountScene }) => {
          if (!closed) engine.current = mountScene(canvas, index, () => setReady(true), select);
        })
        .catch(lost);
    } else lost();
    return () => {
      closed = true;
      setReady(false);
      canvas.removeEventListener('webglcontextlost', lost);
      engine.current?.dispose();
      engine.current = null;
    };
  }, [index, loadScene]);
  useEffect(() => {
    engine.current?.update(active, play && !film);
  }, [ready, active, play, film]);
  return (
    <div className="diagram" role="group" aria-labelledby={'part-' + index}>
      <div className="stage">
        {!ready && (
          <img
            className="scene-poster"
            src={image}
            srcSet={[480, 640, 800, 1040, 1120, 1280, 1500]
              .map(
                (width) =>
                  (width === 1500 ? image : image.replace('.webp', '-' + width + '.webp')) +
                  ' ' +
                  width +
                  'w',
              )
              .join(', ')}
            sizes={posterSizes}
            decoding="async"
            alt=""
            width="1500"
            height="600"
            fetchPriority={index === 0 ? 'high' : 'low'}
            loading={index === 0 ? 'eager' : 'lazy'}
          />
        )}
        {index === 1 && !film && (
          <button
            ref={start}
            className="film-start"
            onClick={(e) => {
              opener.current = e.currentTarget;
              screen(true);
            }}
          >
            <Play fill="currentColor" />
            {script.controls[0]} · 0:{duration}
          </button>
        )}
        {film && (
          <Film
            script={script}
            lang={lang}
            onChapter={setChapter}
            ready={ready}
            engine={engine}
            exit={() => {
              screen(false);
              setChapter(0);
              requestAnimationFrame(() =>
                (opener.current?.isConnected ? opener.current : start.current)?.focus(),
              );
            }}
          />
        )}
        <canvas data-ready={ready} aria-hidden="true" ref={ref} style={{ opacity: ready ? 1 : 0 }} />
        {ready && !film && (
          <>
            <span className="view-tip">{views[lang][0]}</span>
            <button
              type="button"
              className="motion reset-view"
              aria-label={views[lang][1]}
              title={views[lang][1]}
              onClick={() => engine.current?.reset()}
            >
              <RotateCcw />
            </button>
          </>
        )}
        {!unavailable && !film && (
          <button
            type="button"
            className="motion"
            aria-label={controls[lang][Number(ready && play)]}
            title={controls[lang][Number(ready && play)]}
            aria-busy={requested && !ready}
            onClick={() => {
              request(true);
              setPlay(!ready || !play);
            }}
          >
            {ready && play ? <Pause /> : <Play />}
          </button>
        )}
      </div>
      {!film && (
        <>
          <div className="static-content">
            {nodes.map((line) => (
              <Markdown key={line}>{line}</Markdown>
            ))}
          </div>
          <div className="node-list">
            {items.map(([, label], i) => (
              <button
                type="button"
                className="pin"
                aria-controls={'detail-' + index}
                key={label}
                aria-pressed={active === i}
                onClick={() => select(i)}
                onKeyDown={(event) => {
                  const last = items.length - 1;
                  const next = {
                    ArrowLeft: i === 0 ? last : i - 1,
                    ArrowRight: i === last ? 0 : i + 1,
                    Home: 0,
                    End: last,
                  }[event.key];
                  if (next === undefined) return;
                  event.preventDefault();
                  select(next);
                  event.currentTarget.parentElement.children[next].focus();
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <div id={'detail-' + index} className="explain" aria-live="polite">
            <span>
              0{active + 1} / 0{items.length}
            </span>
            <Markdown>{nodes[active]}</Markdown>
          </div>
        </>
      )}
    </div>
  );
}

function CompiledCopy({ html }) {
  return <div className="home-copy" dangerouslySetInnerHTML={{ __html: html }} />;
}

function resolveShot(imageSizes, lang, name) {
  const path = `./screens/${lang}-${name}.webp`;
  const info = imageSizes?.[path];
  if (!info) return { src: path, width: 2040, height: 1290, srcSet: undefined, sizes: undefined };
  const hasVariants = info.variants?.length > 0;
  const srcSet = hasVariants
    ? [
        ...info.variants.map((v) => `${v.path} ${v.w}w`),
        ...(info.width > info.variants.at(-1).w ? [`${path} ${info.width}w`] : []),
      ].join(', ')
    : undefined;
  const sizes = hasVariants
    ? `(max-width: 900px) min(${info.width}px, calc(88vw - 2px)), min(600px, 55vw)`
    : undefined;
  return {
    src: hasVariants ? info.variants.at(-1).path : path,
    srcSet,
    sizes,
    width: info.width,
    height: info.height,
  };
}

export function Home({ page, lang, Markdown: Renderer, imageSizes }) {
  const script = import.meta.env.DEV ? scripts[lang] : page.script;
  const c = homeContent[lang] || homeContent.en;
  const Markdown = useMemo(() => {
    if (!page.copy) return Renderer;
    return function Fragment({ children }) {
      return <CompiledCopy html={page.copy[children]} />;
    };
  }, [page, Renderer]);

  const [film, screen] = useState(false);
  const [demoTab, setDemoTab] = useState('team');
  const [arenaChoice, setArenaChoice] = useState(1);
  const [howIndex, setHowIndex] = useState(0);
  const [startTab, setStartTab] = useState('local');
  const [copied, setCopied] = useState(false);
  const [videoActive, setVideoActive] = useState(false);
  const [videoChapter, setVideoChapter] = useState(0);
  const opener = useRef(null);
  const videoRef = useRef(null);

  function activateVideo(seekSec = 0) {
    setVideoActive(true);
    const el = videoRef.current;
    if (!el) return;
    const first = !el.getAttribute('src');
    if (first) {
      el.preload = 'auto';
      el.src = el.dataset.src;
    }
    if (!el.getAttribute('poster')) el.poster = './readme/mateone-demo-poster.webp';
    const seekAndPlay = () => {
      try {
        if (Number.isFinite(seekSec) && Math.abs(el.currentTime - seekSec) > 0.25) {
          el.currentTime = seekSec;
        }
      } catch {
        // Ignore seek error before metadata completes.
      }
      el.play().catch(() => {});
    };
    if (el.readyState >= 1) {
      seekAndPlay();
    } else {
      el.addEventListener('loadedmetadata', seekAndPlay, { once: true });
      if (first) el.load();
      el.play().catch(() => {});
    }
  }

  const howShots = useMemo(
    () => c.how.tabs.map((tab) => resolveShot(imageSizes, lang, tab.shot)),
    [c.how.tabs, imageSizes, lang],
  );
  const activeHow = c.how.tabs[howIndex];
  const activeShot = howShots[howIndex];
  const activeCode = startTab === 'local' ? c.start.localCode : c.start.teamCode;

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(activeCode);
      setCopied(true);
    } catch {
      setCopied(false);
    }
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <article className="landing">
      {/* 1. Hero */}
      <section className="hero">
        <div className="hero-eyebrow">{c.eyebrow}</div>
        <h1>
          {c.h1Lead}
          <span className="hero-accent">{c.h1Accent}</span>
        </h1>
        <p className="hero-sub">{c.subtitle}</p>
        <div className="hero-actions">
          <a className="btn-primary" href={guideURL(lang, c.ctaPrimary[1])}>
            {c.ctaPrimary[0]} <ArrowRight />
          </a>
          <button
            type="button"
            className="btn-demo watch"
            onClick={(e) => {
              opener.current = e.currentTarget;
              setDemoTab('team');
              screen(true);
            }}
          >
            <Play fill="currentColor" /> {c.ctaDemo}
          </button>
          <a className="btn-ghost" href={guideURL(lang, c.ctaSecondary[1])}>
            {c.ctaSecondary[0]}
          </a>
        </div>
        <div className="hero-stage">
          <h2 id="part-0" className="sr-only">
            {page.sections[0]?.heading.replace(/^\d+\s+/, '')}
          </h2>
          <Diagram
            script={script}
            Markdown={Markdown}
            body={page.sections[0].body}
            index={0}
            lang={lang}
            film={false}
            screen={screen}
            opener={opener}
          />
        </div>
      </section>

      {/* 2. Ecosystem Strip */}
      <section className="eco-strip">
        <p>{c.ecoLabel}</p>
        <ul>
          {c.ecosystems.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </section>

      {/* 2.5 Real Desktop Product Video */}
      <section id="product-video" className="home-section video-showcase">
        <div className="section-head video-head">
          <div className="video-badge">{c.video.badge}</div>
          <h2>{c.video.title}</h2>
          <p>{c.video.subtitle}</p>
        </div>
        <div className="video-frame" data-video-frame>
          <img
            className="video-poster"
            src="./readme/mateone-demo-poster.webp"
            width="960"
            height="540"
            loading="lazy"
            decoding="async"
            alt={c.video.posterAlt}
            hidden={videoActive}
          />
          <button
            type="button"
            className="video-play-btn"
            data-video-play
            aria-label={c.video.playLabel}
            hidden={videoActive}
            onClick={() => {
              setVideoChapter(0);
              activateVideo(0);
            }}
          >
            <Play fill="currentColor" />
            <span>{c.video.duration}</span>
          </button>
          <video
            ref={videoRef}
            className="video-el"
            data-demo-video
            data-src="./readme/mateone-demo.mp4"
            controls
            loop
            muted
            playsInline
            preload="none"
            width="960"
            height="540"
            hidden={!videoActive}
            onTimeUpdate={(e) => {
              const t = e.currentTarget.currentTime;
              const chapters = c.video.chapters;
              let idx = 0;
              for (let i = 0; i < chapters.length; i++) {
                if (t >= chapters[i].time - 0.35) idx = i;
              }
              setVideoChapter(idx);
            }}
          />
          <noscript>
            <img
              className="video-noscript"
              src="./readme/mateone-demo.gif"
              width="960"
              height="540"
              alt={c.video.posterAlt}
            />
          </noscript>
        </div>
        <div className="video-chapters" role="group" aria-label={c.video.title}>
          {c.video.chapters.map((ch, i) => (
            <button
              key={ch.stamp}
              type="button"
              data-video-seek={ch.time}
              aria-pressed={videoChapter === i}
              onClick={() => {
                setVideoChapter(i);
                activateVideo(ch.time);
              }}
            >
              <span>{ch.stamp}</span>
              <strong>{ch.label}</strong>
            </button>
          ))}
        </div>
        <div className="video-foot">
          <a className="video-changelog-link" href={guideURL(lang, c.video.changelogCta[1])}>
            {c.video.changelogCta[0]} <ArrowRight />
          </a>
          <div className="video-foot-links">
            <a href="./readme/mateone-demo.gif" target="_blank" rel="noopener noreferrer">
              {c.video.gifLabel}
            </a>
            <a href="https://github.com/mateaix/mateone/releases" target="_blank" rel="noopener noreferrer">
              GitHub Releases ↗
            </a>
          </div>
        </div>
      </section>

      {/* 3. Philosophy Quote Banner */}
      <section className="quote-banner">
        <div className="quote-mark" aria-hidden="true">
          “
        </div>
        <p>
          <strong>{c.quoteLead}</strong>
          <span>{c.quoteMuted}</span>
        </p>
      </section>

      {/* 4. Interactive Sandbox (#live-demo) */}
      <section id="live-demo" className="home-section">
        <div className="section-head">
          <h2 id="part-1">{c.demo.title}</h2>
          <p>{c.demo.subtitle}</p>
        </div>
        <div className="mode-tabs" role="group" aria-label={c.demo.title}>
          <button
            type="button"
            data-demo-tab="team"
            aria-pressed={demoTab === 'team'}
            onClick={() => setDemoTab('team')}
          >
            {c.demo.tabTeam}
          </button>
          <button
            type="button"
            data-demo-tab="arena"
            aria-pressed={demoTab === 'arena'}
            onClick={() => setDemoTab('arena')}
          >
            {c.demo.tabArena}
          </button>
        </div>
        <div data-demo-panel="team" hidden={demoTab !== 'team'}>
          <Diagram
            script={script}
            Markdown={Markdown}
            body={page.sections[1].body}
            index={1}
            lang={lang}
            film={film}
            screen={screen}
            opener={opener}
          />
        </div>
        <div data-demo-panel="arena" className="arena-sim" hidden={demoTab !== 'arena'}>
          <p className="arena-prompt">{c.demo.arenaPrompt}</p>
          <div className="arena-grid">
            {c.demo.arenaChoices.map((choice, i) => (
              <button
                key={choice.key}
                type="button"
                data-arena-choice={i}
                aria-pressed={arenaChoice === i}
                onClick={() => setArenaChoice(i)}
              >
                <b>{choice.key}</b>
                <span>
                  <strong>{choice.title}</strong>
                  <small>{choice.desc}</small>
                </span>
              </button>
            ))}
          </div>
          <div className="arena-status" role="status" data-arena-results={c.demo.arenaChoices.map((x) => x.result).join('|||')}>
            <span className="arena-time">00:09</span>
            <p>{c.demo.arenaChoices[arenaChoice].result}</p>
          </div>
          <div className="arena-foot">
            <a href={guideURL(lang, c.demo.arenaCta[1])}>
              {c.demo.arenaCta[0]} <ArrowRight />
            </a>
          </div>
        </div>
      </section>

      {/* 5. 5-Tab Walkthrough (#how) */}
      <section id="how" className="home-section">
        <div className="section-head">
          <h2>{c.how.title}</h2>
          <p>{c.how.subtitle}</p>
        </div>
        <div className="how-grid">
          <div className="how-tabs">
            {c.how.tabs.map((tab, i) => {
              const s = howShots[i];
              return (
                <button
                  key={tab.shot}
                  type="button"
                  data-how-tab={i}
                  data-src={s.src}
                  data-srcset={s.srcSet || ''}
                  data-sizes={s.sizes || ''}
                  data-width={s.width}
                  data-height={s.height}
                  data-caption={tab.caption}
                  data-link-href={guideURL(lang, tab.link[1])}
                  data-link-text={tab.link[0]}
                  aria-pressed={howIndex === i}
                  onClick={() => setHowIndex(i)}
                >
                  <span className="how-num">0{i + 1}</span>
                  <span>
                    <strong>{tab.title}</strong>
                    <small>{tab.desc}</small>
                  </span>
                </button>
              );
            })}
          </div>
          <div className="how-stage">
            <figure>
              <img
                src={activeShot.src}
                srcSet={activeShot.srcSet}
                sizes={activeShot.sizes}
                width={activeShot.width}
                height={activeShot.height}
                alt={activeHow.caption}
                loading="lazy"
                fetchPriority="low"
                decoding="async"
              />
              <figcaption>
                <span>{activeHow.caption}</span>
                <a href={guideURL(lang, activeHow.link[1])}>
                  {activeHow.link[0]} <ArrowRight />
                </a>
              </figcaption>
            </figure>
          </div>
        </div>
      </section>

      {/* 6. 2x2 Engineering Craft Bento Grid (#craft) */}
      <section id="craft" className="home-section">
        <div className="section-head">
          <h2>{c.craft.title}</h2>
        </div>
        <div className="craft-grid">
          {c.craft.cards.map((card, i) => (
            <div key={card.tag} className={`craft-card tone-${i}`}>
              <span className="craft-tag">{card.tag}</span>
              <h3>{card.title}</h3>
              <p>{card.body}</p>
              <a href={guideURL(lang, card.link[1])}>
                {card.link[0]} <ArrowRight />
              </a>
            </div>
          ))}
        </div>
      </section>

      {/* 7. Comparison Table (#compare) */}
      <section id="compare" className="home-section">
        <div className="section-head">
          <h2>{c.compare.title}</h2>
          <p>{c.compare.subtitle}</p>
        </div>
        <div className="compare-card" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th>{c.compare.cols[0]}</th>
                <th>{c.compare.cols[1]}</th>
                <th className="hl">{c.compare.cols[2]}</th>
              </tr>
            </thead>
            <tbody>
              {c.compare.rows.map(([dim, other, ours]) => (
                <tr key={dim}>
                  <th scope="row">{dim}</th>
                  <td>{other}</td>
                  <td className="hl">{ours}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="compare-more">
          <a href={guideURL(lang, 'compare')}>
            {c.compare.moreLink[0]} <ArrowRight />
          </a>
        </p>
      </section>

      {/* 8. Quick Start (#start) */}
      <section id="start" className="home-section">
        <div className="start-card">
          <div className="section-head">
            <h2>{c.start.title}</h2>
            <p>{c.start.subtitle}</p>
          </div>
          <div className="mode-tabs" role="group" aria-label={c.start.title}>
            <button
              type="button"
              data-start-tab="local"
              aria-pressed={startTab === 'local'}
              onClick={() => setStartTab('local')}
            >
              {c.start.tabLocal}
            </button>
            <button
              type="button"
              data-start-tab="team"
              aria-pressed={startTab === 'team'}
              onClick={() => setStartTab('team')}
            >
              {c.start.tabTeam}
            </button>
          </div>
          <div data-start-panel="local" hidden={startTab !== 'local'}>
            <p className="start-note">{c.start.localNote}</p>
            <div className="home-code">
              <div className="home-code-tools">
                <span>bash</span>
                <button
                  type="button"
                  data-copy-label={c.start.copyLabel}
                  data-copied-label={c.start.copiedLabel}
                  data-fail-label={c.start.copyFailLabel}
                  aria-live="polite"
                  onClick={copyCode}
                >
                  {copied ? <Check /> : <Copy />}
                  {copied ? c.start.copiedLabel : c.start.copyLabel}
                </button>
              </div>
              <pre tabIndex={0}>
                <code>{c.start.localCode}</code>
              </pre>
            </div>
          </div>
          <div data-start-panel="team" hidden={startTab !== 'team'}>
            <p className="start-note">{c.start.teamNote}</p>
            <div className="home-code">
              <div className="home-code-tools">
                <span>bash</span>
                <button
                  type="button"
                  data-copy-label={c.start.copyLabel}
                  data-copied-label={c.start.copiedLabel}
                  data-fail-label={c.start.copyFailLabel}
                  aria-live="polite"
                  onClick={copyCode}
                >
                  {copied ? <Check /> : <Copy />}
                  {copied ? c.start.copiedLabel : c.start.copyLabel}
                </button>
              </div>
              <pre tabIndex={0}>
                <code>{c.start.teamCode}</code>
              </pre>
            </div>
          </div>
          <div className="start-actions">
            <a className="btn-primary" href={guideURL(lang, c.start.ctaInstall[1])}>
              {c.start.ctaInstall[0]} <ArrowRight />
            </a>
            <a className="btn-ghost" href={guideURL(lang, c.start.ctaDesktop[1])}>
              {c.start.ctaDesktop[0]}
            </a>
            <a className="btn-ghost" href={guideURL(lang, c.start.ctaChangelog[1])}>
              {c.start.ctaChangelog[0]}
            </a>
            <a
              className="btn-ghost"
              href="https://github.com/mateaix/mateone/releases"
              target="_blank"
              rel="noopener noreferrer"
            >
              {c.start.ctaReleases}
            </a>
          </div>
        </div>
      </section>

      {/* 9. FAQ Accordion */}
      <section id="faq" className="home-section">
        <div className="section-head">
          <h2>{c.faq.title}</h2>
        </div>
        <div className="faq-list">
          {c.faq.items.map(([q, a], i) => (
            <details key={q} open={i === 0}>
              <summary>
                <span>{q}</span>
                <ChevronDown />
              </summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </section>

      {/* 10. Footer */}
      <footer className="home-footer">
        <div className="footer-row">
          <div className="footer-brand">
            <strong>MateOne</strong>
            <span>{c.footer.meta}</span>
          </div>
          <nav className="footer-links" aria-label={c.footer.meta}>
            {c.footer.links.map(([id, label]) => (
              <a key={id} href={guideURL(lang, id)}>
                {label}
              </a>
            ))}
            <a href="https://github.com/mateaix/mateone" target="_blank" rel="noopener noreferrer">
              GitHub
            </a>
            <a href="https://github.com/mateaix/mateone/releases" target="_blank" rel="noopener noreferrer">
              Releases
            </a>
          </nav>
        </div>
        <div className="footer-locales">
          {Object.entries(languages).map(([code, name]) => (
            <a
              key={code}
              lang={code}
              hrefLang={code}
              href={guideURL(code, 'home')}
              aria-current={code === lang ? 'true' : undefined}
            >
              {name}
            </a>
          ))}
        </div>
        <p className="footer-note">{c.footer.note}</p>
      </footer>
    </article>
  );
}
