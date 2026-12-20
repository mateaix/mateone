import { initShell, iconSvg } from './shell-runtime.js';

const COPY_ICON =
  '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>';
const CHECK_ICON = '<path d="M20 6 9 17l-5-5"/>';

try {
  const session = initShell({
    onRedirect: () => {},
  });
  if (session) {
    const { lang, t } = session;

    // Close mobile outline dropdown on link click and re-scroll same hash.
    document.querySelector('.outline')?.addEventListener('click', (e) => {
      const a = e.target.closest('a');
      if (!a) return;
      a.closest('details').open = false;
      if (location.href === a.href) {
        const id = a.getAttribute('href').split('#')[1];
        if (id) document.getElementById(id)?.scrollIntoView();
      }
    });

    // Defer active TOC IntersectionObserver setup until browser is idle to keep LCP paint unblocked.
    const headings = [...document.querySelectorAll('article h2[id^="part-"]')];
    const tocLinks = [...document.querySelectorAll('.toc a, .outline a')];
    const setActive = (index) => {
      const target = '#part-' + index;
      for (const a of tocLinks) {
        if (a.getAttribute('href')?.endsWith(target)) a.setAttribute('aria-current', 'location');
        else a.removeAttribute('aria-current');
      }
    };
    if (headings.length) {
      const defer = window.requestIdleCallback || ((fn) => setTimeout(fn, 1));
      defer(() => {
        const visible = new Set();
        let current = 0;
        const hashMatch = location.hash.match(/^#part-(\d+)$/);
        if (hashMatch) current = Math.min(headings.length - 1, Number(hashMatch[1]));
        setActive(current);
        const observer = new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              const idx = headings.indexOf(entry.target);
              if (idx < 0) continue;
              if (entry.isIntersecting) visible.add(idx);
              else visible.delete(idx);
            }
            if (visible.size) {
              current = Math.min(...visible);
              setActive(current);
            }
          },
          { rootMargin: '-80px 0px -65% 0px', threshold: 0 },
        );
        for (const h of headings) observer.observe(h);
      });
    }

    // Copy code button delegation.
    document.addEventListener('click', async (e) => {
      const copyBtn = e.target.closest('.code button');
      if (copyBtn) {
        const code = copyBtn.closest('.code')?.querySelector('pre code');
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
        copyBtn.append(iconSvg(ok ? CHECK_ICON : COPY_ICON), document.createTextNode(t[ok ? 13 : 21]));
        copyBtn._timer = setTimeout(() => {
          copyBtn.innerHTML = '';
          copyBtn.append(iconSvg(COPY_ICON), document.createTextNode(t[12]));
        }, 1800);
        return;
      }

      // Lazy screenshot zoom viewer.
      const shot = e.target.closest('.shot');
      if (shot) {
        const { openViewerModal } = await import('./viewer-modal.js');
        openViewerModal({
          src: shot.dataset.src || shot.querySelector('img')?.getAttribute('src'),
          alt: shot.dataset.alt || '',
          ratio: Number(shot.dataset.ratio) || 1,
          lang,
          dismiss: t[15],
        });
        return;
      }

      // Interactive A/B comparison on the product guide page.
      const cmpBtn = e.target.closest('.comparison button');
      if (cmpBtn) {
        const box = cmpBtn.closest('.comparison');
        const buttons = [...box.querySelectorAll('button')];
        const idx = buttons.indexOf(cmpBtn);
        if (idx < 0) return;
        buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(i === idx)));
        const list = box.previousElementSibling;
        const choice = list?.matches('.static-content') ? list.children[idx] : null;
        const status = box.querySelector('[role="status"]');
        const body = choice?.querySelectorAll('p')[1];
        if (status && body) {
          status.innerHTML = '<span>00:09</span>';
          status.append(body.cloneNode(true));
        }
      }
    });
  }
} catch {
  document.documentElement.dataset.static = 'true';
}
