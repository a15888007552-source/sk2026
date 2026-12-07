import { sweepFrom, sweepPage, warmSweep } from './glass-sweep.js';

function attachInkSoakTo(root) {
  root.querySelectorAll('.hit, .advbox, .bk-vols a').forEach((card) => {
    if (card.querySelector('.sk-scroll-soak')) return;
    const soak = document.createElement('span');
    soak.className = 'sk-scroll-soak';
    soak.setAttribute('aria-hidden', 'true');
    card.insertBefore(soak, card.firstChild);

    const updatePoint = (e) => {
      const r = card.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const x = ((e.clientX - r.left) / r.width) * 100;
      const y = ((e.clientY - r.top) / r.height) * 100;
      card.style.setProperty('--sk-mx', `${x.toFixed(1)}%`);
      card.style.setProperty('--sk-my', `${y.toFixed(1)}%`);
    };

    card.addEventListener('pointerenter', updatePoint, { passive: true });
    card.addEventListener('pointermove', updatePoint, { passive: true });
    card.addEventListener('pointerdown', (e) => {
      const r = card.getBoundingClientRect();
      const rip = document.createElement('span');
      rip.className = 'sk-ink-ripple';
      rip.setAttribute('aria-hidden', 'true');
      rip.style.setProperty('--rx', `${Math.round(e.clientX - r.left)}px`);
      rip.style.setProperty('--ry', `${Math.round(e.clientY - r.top)}px`);
      card.appendChild(rip);
      rip.addEventListener('animationend', () => rip.remove(), { once: true });
    });
  });
}

function currentThemeIsDark() {
  return document.documentElement.getAttribute('data-theme') === 'dark';
}

function syncThemeToggleAttrs(isDark) {
  document.querySelectorAll('#theme-toggle, #nav-theme-toggle').forEach((btn) => {
    btn.setAttribute('aria-checked', isDark ? 'true' : 'false');
    btn.title = isDark ? '当前深色，点击切回浅色' : '当前浅色，点击切至深色';
  });
}

function applyTheme(nextDark) {
  const mode = nextDark ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', mode);
  try {
    localStorage.setItem('sk2026_theme', mode);
  } catch {}
  syncThemeToggleAttrs(nextDark);
}

function bootSk2026LiquidGlass() {
  document.documentElement.setAttribute('data-sk-glass', '1');
  syncThemeToggleAttrs(currentThemeIsDark());

  const scanRouteContent = () => {
    const app = document.getElementById('app');
    if (app) attachInkSoakTo(app);
  };

  scanRouteContent();
  let scanTimer = 0;
  const appEl = document.getElementById('app');
  if (appEl) {
    const appObs = new MutationObserver(() => {
      clearTimeout(scanTimer);
      scanTimer = window.setTimeout(scanRouteContent, 24);
    });
    appObs.observe(appEl, { childList: true, subtree: true });
  }
  window.addEventListener('hashchange', () => setTimeout(scanRouteContent, 30));

  const wireThemeSweep = (btn) => {
    if (!btn) return;
    let stopWarm = null;
    btn.addEventListener(
      'pointerenter',
      () => {
        if (!stopWarm) stopWarm = warmSweep(btn, 'center');
      },
      { once: true, passive: true },
    );

    btn.addEventListener(
      'click',
      (e) => {
        const nextDark = !currentThemeIsDark();
        const colors = nextDark
          ? ['#15120e', '#8e4a48', '#b38936', '#e7dfd0']
          : ['#5a2826', '#933a39', '#c9a54e', '#f8f4ea'];

        const started = sweepPage({
          ...sweepFrom(btn, 'center'),
          from: 'center',
          colors,
          work: Promise.resolve(),
          change: () => {
            applyTheme(nextDark);
          },
          tune: {
            gather: 80,
            hold: 0.22,
            strike: 0.58,
            snap: 180,
            letGo: 180,
            release: 380,
            dusk: 0.03,
            wave: {
              anticipation: 0.05,
              travel: 0.56,
              linger: 0.14,
              rimFade: 0.22,
              pull: 0.14,
              inhale: 0.05,
              gatherGlow: 0.14,
              gatherDots: 0,
              amplitude: 11,
              lensWidth: 74,
              aberration: 2.0,
              swell: 0.28,
              blur: 3.5,
              blurAhead: 0.12,
              blurBehind: 0.25,
              lead: 0.3,
              tail: 0.5,
              strength: 0.62,
              rimWidth: 26,
              rimStrength: 0.22,
              rimSoftness: 1.3,
              hairlineWidth: 1.0,
              hairlineOpacity: 0.36,
              hairlineWhite: 0.26,
              particleCount: 12,
              particleSize: 1.8,
              particleReach: 64,
            },
          },
        });

        if (started) {
          e.stopImmediatePropagation();
        }
      },
      { capture: true },
    );
  };

  wireThemeSweep(document.getElementById('theme-toggle'));
  wireThemeSweep(document.getElementById('nav-theme-toggle'));
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootSk2026LiquidGlass, { once: true });
} else {
  bootSk2026LiquidGlass();
}
