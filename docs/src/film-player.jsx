import './film.css';
import { createRoot } from 'react-dom/client';
import { Film } from './FilmView.jsx';
import { scripts } from './film.js';

export function mountFilmPlayer({ stage, lang, engineRef, onExit, onReady }) {
  const host = document.createElement('div');
  host.style.display = 'contents';
  stage.append(host);

  const diagram = stage.closest('.diagram');
  const nodeList = diagram?.querySelector('.node-list');
  const explain = diagram?.querySelector('.explain');
  const filmStart = stage.querySelector('.film-start');
  const motionBtn = stage.querySelector('.motion');
  const viewTip = stage.querySelector('.view-tip');
  const resetBtn = stage.querySelector('.reset-view');

  const hiddenEls = [nodeList, explain, filmStart, motionBtn, viewTip, resetBtn].filter(Boolean);
  for (const el of hiddenEls) el.hidden = true;

  const script = scripts[lang] || scripts.en;
  const guideBar = document.createElement('div');
  guideBar.className = 'film-guide';
  const counter = document.createElement('span');
  const link = document.createElement('a');
  guideBar.append(counter, link);
  diagram?.append(guideBar);

  let disposed = false;
  const root = createRoot(host);

  const destroy = () => {
    if (disposed) return;
    disposed = true;
    root.unmount();
    host.remove();
    guideBar.remove();
    for (const el of hiddenEls) el.hidden = false;
    onExit?.();
  };

  let chapter = 0;
  const render = (readyState = false) => {
    if (disposed) return;
    root.render(
      <Film
        script={script}
        lang={lang}
        ready={readyState}
        engine={engineRef}
        onChapter={(next) => {
          chapter = next;
          counter.textContent = `${chapter + 1} / 7`;
          const stepHref = guideBar.dataset['step' + chapter];
          if (stepHref) link.href = stepHref;
          link.textContent = `${script.steps[chapter]} →`;
        }}
        exit={destroy}
      />,
    );
  };

  // Precompute guide links matching Home.jsx.
  const guideTargets = ['chat', 'review/0', 'review/1', 'review/3', 'product', 'review/2', 'review/2'];
  guideTargets.forEach((g, idx) => {
    const [id, sec] = g.split('/');
    guideBar.dataset['step' + idx] = `./${lang}-${id}.html` + (sec !== undefined ? `#part-${sec}` : '');
  });

  render(Boolean(onReady?.()));

  return {
    setReady: (readyState) => render(readyState),
    destroy,
  };
}
