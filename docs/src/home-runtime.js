import { initShell, iconSvg } from './shell-runtime.js';

const PLAY_ICON = '<path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z"/>';
const PAUSE_ICON = '<rect x="14" y="3" width="5" height="18" rx="1"/><rect x="5" y="3" width="5" height="18" rx="1"/>';
const RESET_ICON = '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>';
const COPY_ICON =
  '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>';
const CHECK_ICON = '<path d="M20 6 9 17l-5-5"/>';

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

    const switchDemoTab = (name) => {
      for (const btn of document.querySelectorAll('[data-demo-tab]')) {
        btn.setAttribute('aria-pressed', String(btn.dataset.demoTab === name));
      }
      for (const panel of document.querySelectorAll('[data-demo-panel]')) {
        panel.hidden = panel.dataset.demoPanel !== name;
      }
    };

    for (const btn of document.querySelectorAll('[data-demo-tab]')) {
      btn.addEventListener('click', () => switchDemoTab(btn.dataset.demoTab));
    }

    // Interactive Arena A/B sandbox inside #live-demo.
    const arenaButtons = [...document.querySelectorAll('[data-arena-choice]')];
    const arenaStatus = document.querySelector('.arena-status');
    const arenaResults = arenaStatus?.dataset.arenaResults?.split('|||') ?? [];
    for (const btn of arenaButtons) {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.arenaChoice);
        arenaButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(i === idx)));
        const p = arenaStatus?.querySelector('p');
        if (p && arenaResults[idx]) p.textContent = arenaResults[idx];
      });
    }

    // 5-tab walkthrough inside #how (swaps screenshot on demand without eager downloading).
    const howButtons = [...document.querySelectorAll('[data-how-tab]')];
    const howImg = document.querySelector('.how-stage img');
    const howCaption = document.querySelector('.how-stage figcaption span');
    const howLink = document.querySelector('.how-stage figcaption a');
    for (const btn of howButtons) {
      btn.addEventListener('click', () => {
        howButtons.forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
        if (howImg) {
          if (btn.dataset.srcset) howImg.srcset = btn.dataset.srcset;
          else howImg.removeAttribute('srcset');
          if (btn.dataset.sizes) howImg.sizes = btn.dataset.sizes;
          else howImg.removeAttribute('sizes');
          howImg.src = btn.dataset.src;
          howImg.width = Number(btn.dataset.width) || 2040;
          howImg.height = Number(btn.dataset.height) || 1290;
          howImg.alt = btn.dataset.caption || '';
        }
        if (howCaption) howCaption.textContent = btn.dataset.caption || '';
        if (howLink) {
          howLink.href = btn.dataset.linkHref || '#';
          const arrow = howLink.querySelector('svg');
          howLink.textContent = (btn.dataset.linkText || '') + ' ';
          if (arrow) howLink.append(arrow);
        }
      });
    }

    // Quick-start mode tabs inside #start.
    for (const btn of document.querySelectorAll('[data-start-tab]')) {
      btn.addEventListener('click', () => {
        const name = btn.dataset.startTab;
        for (const b of document.querySelectorAll('[data-start-tab]')) {
          b.setAttribute('aria-pressed', String(b.dataset.startTab === name));
        }
        for (const panel of document.querySelectorAll('[data-start-panel]')) {
          panel.hidden = panel.dataset.startPanel !== name;
        }
      });
    }

    // Copy buttons inside #start.
    document.addEventListener('click', async (e) => {
      const copyBtn = e.target.closest('.home-code-tools button');
      if (!copyBtn) return;
      const code = copyBtn.closest('.home-code')?.querySelector('pre code');
      if (!code) return;
      let ok = false;
      try {
        await navigator.clipboard.writeText(code.textContent.trimEnd());
        ok = true;
      } catch {
        ok = false;
      }
      clearTimeout(copyBtn._timer);
      copyBtn.innerHTML = '';
      copyBtn.append(
        iconSvg(ok ? CHECK_ICON : COPY_ICON),
        document.createTextNode(ok ? copyBtn.dataset.copiedLabel : copyBtn.dataset.failLabel),
      );
      copyBtn._timer = setTimeout(() => {
        copyBtn.innerHTML = '';
        copyBtn.append(iconSvg(COPY_ICON), document.createTextNode(copyBtn.dataset.copyLabel));
      }, 1800);
    });

    // Existing Hero & Live-Demo interactive 3D Diagram stages.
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
      switchDemoTab('team');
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

    document.querySelector('.hero-actions .watch')?.addEventListener('click', (e) => openFilm(e.currentTarget));
    document.querySelector('.stage .film-start')?.addEventListener('click', (e) => openFilm(e.currentTarget));

    // Real desktop product demo video (#product-video) with lazy activation & chapter seek.
    const videoFrame = document.querySelector('[data-video-frame]');
    const videoEl = videoFrame?.querySelector('[data-demo-video]');
    const videoPoster = videoFrame?.querySelector('.video-poster');
    const videoPlayBtn = videoFrame?.querySelector('[data-video-play]');
    const seekBtns = [...document.querySelectorAll('[data-video-seek]')];
    if (videoEl) {
      const thresholds = seekBtns.map((b) => parseFloat(b.dataset.videoSeek) || 0);
      const setActiveChapter = (idx) => {
        seekBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(i === idx)));
      };
      const activateVideo = (seekSec = 0) => {
        const first = !videoEl.getAttribute('src');
        if (first) {
          videoEl.preload = 'auto';
          videoEl.src = videoEl.dataset.src;
        }
        if (!videoEl.getAttribute('poster') && videoPoster?.getAttribute('src')) {
          videoEl.poster = videoPoster.getAttribute('src');
        }
        if (videoPoster) videoPoster.hidden = true;
        if (videoPlayBtn) videoPlayBtn.hidden = true;
        videoEl.hidden = false;
        const seekAndPlay = () => {
          try {
            if (Number.isFinite(seekSec) && Math.abs(videoEl.currentTime - seekSec) > 0.25) {
              videoEl.currentTime = seekSec;
            }
          } catch {}
          videoEl.play().catch(() => {});
        };
        if (videoEl.readyState >= 1) {
          seekAndPlay();
        } else {
          videoEl.addEventListener('loadedmetadata', seekAndPlay, { once: true });
          if (first) videoEl.load();
          videoEl.play().catch(() => {});
        }
      };
      videoPlayBtn?.addEventListener('click', () => {
        setActiveChapter(0);
        activateVideo(0);
      });
      seekBtns.forEach((btn, idx) => {
        btn.addEventListener('click', () => {
          setActiveChapter(idx);
          activateVideo(thresholds[idx]);
        });
      });
      videoEl.addEventListener('timeupdate', () => {
        const t = videoEl.currentTime;
        let idx = 0;
        for (let i = 0; i < thresholds.length; i++) {
          if (t >= thresholds[i] - 0.35) idx = i;
        }
        setActiveChapter(idx);
      });
      if ('IntersectionObserver' in window && !reduced.matches) {
        const io = new IntersectionObserver(
          (entries) => {
            if (entries.some((en) => en.isIntersecting) && window.scrollY > 120) {
              io.disconnect();
              activateVideo(0);
            }
          },
          { threshold: 0.35 },
        );
        io.observe(videoFrame);
      }
    }
  }
} catch {
  document.documentElement.dataset.static = 'true';
}
