import { guideURL } from './routes';
import { useLayoutEffect, useEffect, useRef, useState, useMemo, lazy, Suspense } from 'react';
import { Pause, Play, RotateCcw, X } from 'lucide-react';
import './home.css';
import { duration, guides, shots, scripts, shotLength } from './film';

const FilmDesk = lazy(() => import('./FilmDesk').then(({ FilmDesk }) => ({ default: FilmDesk })));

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
export function Film({ engine, lang, script, exit, onChapter, ready }) {
  const reduced = useRef(matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [seconds, seek] = useState(reduced.current ? shotLength * 0.92 : 0);
  const [running, run] = useState(!reduced.current);
  const [visible, show] = useState(true);
  const player = useRef(null);
  const chapter = Math.min(shots.length - 1, Math.floor(seconds / shotLength));
  useEffect(() => onChapter(chapter), [chapter, onChapter]);
  const progress = seconds / shotLength - chapter;
  const node = shots[chapter];
  const [watch, close, position, replay] = script.controls;
  const ended = seconds >= duration;
  const goToChapter = (index) => {
    // Show the completed operation when stepping through a paused demo.
    seek(index * shotLength + (running && !ended ? 0 : shotLength * 0.92));
    if (ended) run(false);
  };
  const toggle = () => {
    if (ended) seek(0);
    run(ended || !running);
  };
  useEffect(() => {
    const observer = new IntersectionObserver(([e]) => show(e.isIntersecting));
    observer.observe(player.current);
    player.current.scrollIntoView({ block: 'center', behavior: 'instant' });
    player.current.focus({ preventScroll: true });
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!running || ended || !visible) return;
    let last = performance.now(),
      id;
    function tick(now) {
      const delta = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      seek((t) => Math.min(duration, t + delta));
      id = requestAnimationFrame(tick);
    }
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [running, ended, visible]);
  useLayoutEffect(() => {
    engine.current?.film({ seconds, chapter, progress, node });
  }, [engine, ready, seconds, chapter, progress, node]);
  useLayoutEffect(() => () => engine.current?.film(null), [engine]);
  const action = ended ? replay : controls[lang][Number(running)];
  return (
    <div
      className="film"
      role="group"
      aria-keyshortcuts="Space ArrowLeft ArrowRight Escape"
      aria-label={watch}
      ref={player}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === 'Escape') exit();
        if (e.target === player.current && ['ArrowLeft', 'ArrowRight'].includes(e.key)) {
          e.preventDefault();
          const next = Math.max(0, Math.min(shots.length - 1, chapter + (e.key === 'ArrowRight' ? 1 : -1)));
          goToChapter(next);
        }
        if (e.code === 'Space' && e.target === player.current) {
          e.preventDefault();
          toggle();
        }
      }}
    >
      <div className="film-scene">
        <div
          className="film-fade"
          style={{
            opacity: !running
              ? 0
              : Math.max(
                  0,
                  chapter === 0 ? 0 : 1 - progress * 17,
                  chapter === shots.length - 1 ? 0 : 1 - (1 - progress) * 17,
                ),
          }}
        />
        <Suspense
          fallback={
            <div className="film-desk" role="status">
              {script.titles[chapter]}…
            </div>
          }
        >
          <FilmDesk chapter={chapter} progress={progress} script={script} />
        </Suspense>
      </div>
      <button className="film-exit" aria-label={close} title={close} onClick={exit}>
        <X />
      </button>
      <div className="film-bar">
        <select
          aria-label={script.chapter}
          value={chapter}
          onChange={(e) => goToChapter(Number(e.target.value))}
        >
          {script.titles.map((title, i) => (
            <option value={i} key={title}>
              {i + 1} · {title}
            </option>
          ))}
        </select>
        <button aria-label={action} title={action} onClick={toggle}>
          {ended ? <RotateCcw /> : running ? <Pause /> : <Play />}
        </button>
        <input
          type="range"
          min="0"
          max={duration}
          step=".1"
          value={seconds}
          aria-label={position}
          aria-valuetext={script.titles[chapter] + ' · ' + Math.floor(seconds) + ' / ' + duration}
          onChange={(e) => {
            seek(Number(e.target.value));
            if (ended) run(false);
          }}
        />
        <time>
          0:{String(Math.floor(seconds)).padStart(2, '0')} / 0:{duration}
        </time>
      </div>
    </div>
  );
}
const posterSizes = '(max-width: 900px) calc(88vw - 2px), min(1038px, 92vw - 254px)';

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
            sizes={index === 0 ? posterSizes : 'auto, ' + posterSizes}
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
      {film && (
        <div className="film-guide">
          <span>
            {chapter + 1} / {shots.length}
          </span>
          <a href={guideURL(lang, ...guides[chapter].split('/'))}>{script.steps[chapter]} →</a>
        </div>
      )}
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
  // Only the build-time Markdown renderer supplies this markup.
  return <div className="home-copy" dangerouslySetInnerHTML={{ __html: html }} />;
}

export function Home({ page, lang, Markdown: Renderer }) {
  const script = import.meta.env.DEV ? scripts[lang] : page.script;
  const Markdown = useMemo(() => {
    if (!page.copy) return Renderer;
    return function Fragment({ children }) {
      return <CompiledCopy html={page.copy[children]} />;
    };
  }, [page, Renderer]);
  const [film, screen] = useState(false);
  const opener = useRef(null);
  return (
    <article className="landing">
      <div className="intro-copy">
        <div className="brand-line">MateOne</div>
        <h1>{page.title.split(' · ').at(-1)}</h1>
        <Markdown>{page.lead}</Markdown>
        <button
          className="watch"
          onClick={(e) => {
            opener.current = e.currentTarget;
            if (film) {
              const player = document.querySelector('.film');
              player?.scrollIntoView({ block: 'center' });
              player?.focus({ preventScroll: true });
            } else screen(true);
          }}
        >
          <Play fill="currentColor" /> {script.controls[0]} <time>0:{duration}</time>
        </button>
      </div>
      {page.sections.map(({ heading, body }, i) => (
        <section key={i}>
          <div className="section-title">
            <h2 id={'part-' + i}>
              {i < 2 && <span>{heading.slice(0, 2)}</span>}
              {heading.replace(/^\d+\s+/, '')}
            </h2>
            {i < 2 && <small>{controls[lang][2]}</small>}
          </div>
          {i < 2 ? (
            <Diagram
              script={script}
              Markdown={Markdown}
              body={body}
              index={i}
              lang={lang}
              film={i === 1 && film}
              screen={screen}
              opener={opener}
            />
          ) : (
            <Markdown>{body}</Markdown>
          )}
        </section>
      ))}
    </article>
  );
}
