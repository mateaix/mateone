import { useLayoutEffect, useEffect, useRef, useState, lazy, Suspense } from 'react';
import { Pause, Play, RotateCcw, X } from 'lucide-react';
import { duration, shots, shotLength } from './film';

const FilmDesk = lazy(() => import('./FilmDesk').then(({ FilmDesk }) => ({ default: FilmDesk })));

const controls = {
  'zh-CN': ['播放动画', '暂停动画'],
  en: ['Play animation', 'Pause animation'],
  ja: ['再生', '一時停止'],
  es: ['Reproducir', 'Pausar'],
  ko: ['재생', '일시 정지'],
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
