import { initShell, iconSvg } from './shell-runtime.js';

const PLAY_ICON = '<path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z"/>';
const PAUSE_ICON = '<rect x="14" y="3" width="5" height="18" rx="1"/><rect x="5" y="3" width="5" height="18" rx="1"/>';
const RESET_ICON = '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>';

const controls = {
  'zh-CN': ['播放动画', '暂停动画'],
  en: ['Play animation', 'Pause animation'],
  ja: ['再生', '一時停止'],
  es: ['Reproducir', 'Pausar'],
  ko: ['재생', '일시 정지'],
};
const views = {
  'zh-CN': ['拖动旋转 · 点选模型', '重置视角'],
  en: ['Drag to rotate · Select a model', 'Reset view'],
  ja: ['ドラッグで回転 · モデルを選択', '視点を戻す'],
  es: ['Gira al arrastrar · Elige un modelo', 'Restablecer vista'],
  ko: ['드래그로 회전 · 모델 선택', '시점 초기화'],
};

try {
  const session = initShell();
  if (session) {
    const { lang } = session;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const diagrams = [...document.querySelectorAll('.diagram')];
    const controllers = [];
    let opener = null;
    let activeFilm = null;

    diagrams.forEach((diagram, index) => {
      const stage = diagram.querySelector('.stage');
      const canvas = stage.querySelector('canvas');
      const poster = stage.querySelector('.scene-poster');
      const motionBtn = stage.querySelector('.motion');
      const pinList = diagram.querySelector('.node-list');
      const pins = [...diagram.querySelectorAll('.pin')];
      const explain = diagram.querySelector('.explain');
      const staticItems = [...diagram.querySelectorAll('.static-content > *')];

      let active = 0;
      let play = !reduced.matches;
      let ready = false;
      let loading = false;
      let unavailable = false;
      let filmOpen = false;
      const engineRef = { current: null };
      let tipEl = null;
      let resetBtn = null;

      const setActive = (next) => {
        active = next;
        pins.forEach((pin, i) => pin.setAttribute('aria-pressed', String(i === active)));
        if (explain && staticItems[active]) {
          explain.innerHTML = `<span>0${active + 1} / 0${pins.length}</span>`;
          const copy = document.createElement('div');
          copy.className = 'home-copy';
          copy.append(staticItems[active].cloneNode(true));
          explain.append(copy);
        }
        engineRef.current?.update(active, play && !filmOpen);
      };

      const updateMotionBtn = () => {
        if (!motionBtn) return;
        const label = controls[lang][Number(ready && play)];
        motionBtn.setAttribute('aria-label', label);
        motionBtn.title = label;
        motionBtn.setAttribute('aria-busy', String(loading && !ready));
        motionBtn.innerHTML = '';
        motionBtn.append(iconSvg(ready && play ? PAUSE_ICON : PLAY_ICON));
      };

      const markUnavailable = () => {
        unavailable = true;
        ready = false;
        loading = false;
        engineRef.current?.dispose();
        engineRef.current = null;
        canvas.dataset.ready = 'false';
        canvas.style.opacity = '0';
        if (poster) poster.hidden = false;
        tipEl?.remove();
        tipEl = null;
        resetBtn?.remove();
        resetBtn = null;
        motionBtn?.remove();
      };

      const ensureScene = () => {
        if (ready || loading || unavailable) return Promise.resolve();
        loading = true;
        updateMotionBtn();
        canvas.addEventListener('webglcontextlost', markUnavailable, { once: true });
        if (!canvas.getContext('webgl2', { antialias: true, alpha: true })) {
          markUnavailable();
          return Promise.resolve();
        }
        return import('./scenes.js')
          .then(({ mountScene }) => {
            if (unavailable) return;
            engineRef.current = mountScene(
              canvas,
              index,
              () => {
                ready = true;
                loading = false;
                canvas.dataset.ready = 'true';
                canvas.style.opacity = '1';
                if (poster) poster.hidden = true;
                if (!tipEl && !filmOpen) {
                  tipEl = document.createElement('span');
                  tipEl.className = 'view-tip';
                  tipEl.textContent = views[lang][0];
                  stage.append(tipEl);
                }
                if (!resetBtn && !filmOpen) {
                  resetBtn = document.createElement('button');
                  resetBtn.type = 'button';
                  resetBtn.className = 'motion reset-view';
                  resetBtn.setAttribute('aria-label', views[lang][1]);
                  resetBtn.title = views[lang][1];
                  resetBtn.append(iconSvg(RESET_ICON));
                  resetBtn.addEventListener('click', () => engineRef.current?.reset());
                  stage.append(resetBtn);
                }
                updateMotionBtn();
                engineRef.current?.update(active, play && !filmOpen);
                if (index === 1 && activeFilm) activeFilm.setReady(true);
              },
              setActive,
            );
          })
          .catch(markUnavailable);
      };

      reduced.addEventListener('change', () => {
        play = !reduced.matches;
        updateMotionBtn();
        engineRef.current?.update(active, play && !filmOpen);
      });

      pinList?.addEventListener('click', (e) => {
        const pin = e.target.closest('.pin');
        if (!pin) return;
        const i = pins.indexOf(pin);
        if (i >= 0) setActive(i);
      });
      pinList?.addEventListener('keydown', (e) => {
        const pin = e.target.closest('.pin');
        if (!pin) return;
        const i = pins.indexOf(pin);
        const last = pins.length - 1;
        const next = {
          ArrowLeft: i === 0 ? last : i - 1,
          ArrowRight: i === last ? 0 : i + 1,
          Home: 0,
          End: last,
        }[e.key];
        if (next === undefined) return;
        e.preventDefault();
        setActive(next);
        pins[next].focus();
      });

      motionBtn?.addEventListener('click', () => {
        play = !ready || !play;
        if (!ready) ensureScene();
        else engineRef.current?.update(active, play && !filmOpen);
        updateMotionBtn();
      });

      controllers.push({
        stage,
        engineRef,
        ensureScene,
        isReady: () => ready,
        setFilmOpen: (open) => {
          filmOpen = open;
          engineRef.current?.update(active, play && !filmOpen);
        },
      });
    });

    const openFilm = async (trigger) => {
      const ctrl = controllers[1];
      if (!ctrl) return;
      opener = trigger;
      if (activeFilm) {
        const player = document.querySelector('.film');
        player?.scrollIntoView({ block: 'center' });
        player?.focus({ preventScroll: true });
        return;
      }
      ctrl.setFilmOpen(true);
      ctrl.ensureScene();
      const { mountFilmPlayer } = await import('./film-player.jsx');
      activeFilm = mountFilmPlayer({
        stage: ctrl.stage,
        lang,
        engineRef: ctrl.engineRef,
        onReady: ctrl.isReady,
        onExit: () => {
          activeFilm = null;
          ctrl.setFilmOpen(false);
          requestAnimationFrame(() => {
            const fallback = ctrl.stage.querySelector('.film-start');
            (opener?.isConnected ? opener : fallback)?.focus();
          });
        },
      });
    };

    document.querySelector('.intro-copy .watch')?.addEventListener('click', (e) => openFilm(e.currentTarget));
    document.querySelector('.stage .film-start')?.addEventListener('click', (e) => openFilm(e.currentTarget));
  }
} catch {
  document.documentElement.dataset.static = 'true';
}
