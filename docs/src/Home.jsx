import { useLayoutEffect, useEffect, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import { Pause, Play, RotateCcw, X } from 'lucide-react';
import './home.css';
import { duration, shots, scripts } from './film';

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
function Film({ engine, lang, exit }) {
  const [seconds, seek] = useState(0);
  const [running, run] = useState(true);
  const [visible, show] = useState(true);
  const player = useRef(null);
  const chapter = Math.min(shots.length - 1, Math.floor(seconds / 5));
  const progress = seconds / 5 - chapter;
  const node = shots[chapter];
  const [title, caption] = scripts[lang][chapter + 1];
  const [, close, position, replay] = scripts[lang][0];
  const ended = seconds >= duration;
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
  }, [engine, seconds, chapter, progress, node]);
  useLayoutEffect(() => () => engine.current?.film(null), [engine]);
  const action = ended ? replay : controls[lang][Number(running)];
  return (
    <div
      className={'film ' + (node === null ? 'wide' : '')}
      ref={player}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === 'Escape') exit();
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
        <div className="film-copy">
          <small>MATEONE　/　0{chapter + 1}</small>
          <strong>{title}</strong>
          <span>{caption}</span>
        </div>
      </div>
      <button className="film-exit" aria-label={close} title={close} onClick={exit}>
        <X />
      </button>
      <div className="film-bar">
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
function Diagram({ body, index, lang }) {
  const ref = useRef(null),
    engine = useRef(null);
  const [film, screen] = useState(false);
  const start = useRef(null);
  const [ready, setReady] = useState(false);
  const [active, select] = useState(0);
  const [play, setPlay] = useState(() => !matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [poster, ...nodes] = body.split(/\n\n+/);
  const image = poster.match(/\]\(([^)]+)\)/)?.[1];
  const items = nodes.map((line) => line.split('**'));
  useEffect(() => {
    let closed = false;
    const canvas = ref.current;
    const lost = () => {
      screen(false);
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
    }
    return () => {
      closed = true;
      canvas.removeEventListener('webglcontextlost', lost);
      engine.current?.dispose();
      engine.current = null;
    };
  }, [index]);
  useEffect(() => {
    engine.current?.update(active, play && !film);
  }, [ready, active, play, film]);
  return (
    <div className="diagram" role="group" aria-labelledby={'part-' + index}>
      <div className="stage" style={{ backgroundImage: ready ? undefined : `url(${image})` }}>
        {ready && index === 1 && !film && (
          <button ref={start} className="film-start" onClick={() => screen(true)}>
            <Play fill="currentColor" />
            {scripts[lang][0][0]} · 0:30
          </button>
        )}
        {film && (
          <Film
            lang={lang}
            engine={engine}
            exit={() => {
              screen(false);
              requestAnimationFrame(() => start.current?.focus({ preventScroll: true }));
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
        {ready && !film && (
          <button
            type="button"
            className="motion"
            aria-label={controls[lang][Number(play)]}
            title={controls[lang][Number(play)]}
            onClick={() => setPlay(!play)}
          >
            {play ? <Pause /> : <Play />}
          </button>
        )}
      </div>
      <div className="node-list">
        {items.map(([, label], i) => (
          <button
            type="button"
            className="pin"
            key={label}
            aria-pressed={active === i}
            onClick={() => {
              screen(false);
              select(i);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="explain" aria-live="polite">
        <span>
          0{active + 1} / 0{items.length}
        </span>
        <Markdown>{'**' + items[active][1] + '** ' + items[active][2]}</Markdown>
      </div>
    </div>
  );
}
export function Home({ page, lang }) {
  return (
    <article className="landing">
      <div className="intro-copy">
        <h1>{page.title}</h1>
        <Markdown>{page.lead}</Markdown>
      </div>
      {page.sections.map(({ heading, body }, i) => (
        <section key={i}>
          <div className="section-title">
            <h2 id={'part-' + i}>{heading}</h2>
            {i < 2 && <small>{controls[lang][2]}</small>}
          </div>
          {i < 2 ? <Diagram body={body} index={i} lang={lang} /> : <Markdown>{body}</Markdown>}
        </section>
      ))}
    </article>
  );
}
