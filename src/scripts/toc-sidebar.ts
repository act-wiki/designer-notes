function setTocVisibility(
  sidebarToc: HTMLElement,
  visible: boolean,
  scheduleAutoFit?: (force?: boolean) => void,
  syncActiveHeading?: () => void
): void {
  sidebarToc.classList.toggle('visible', visible);
  sidebarToc.setAttribute('aria-hidden', String(!visible));
  sidebarToc.inert = !visible;
  if (visible) {
    scheduleAutoFit?.();
    syncActiveHeading?.();
  }
}

function initTocVisibilityObserver(
  scheduleAutoFit?: (force?: boolean) => void,
  syncActiveHeading?: () => void
): void {
  const inlineToc = document.getElementById('toc-inline');
  const sidebarToc = document.getElementById('toc-sidebar');
  if (!sidebarToc) return;

  if (!inlineToc || inlineToc.hidden || !window.IntersectionObserver) {
    setTocVisibility(sidebarToc, true, scheduleAutoFit, syncActiveHeading);
    return;
  }

  const observer = new IntersectionObserver(
    (entries) => {
      const inlineVisible = entries[0].isIntersecting;
      setTocVisibility(sidebarToc, !inlineVisible, scheduleAutoFit, syncActiveHeading);
    },
    { threshold: 0 }
  );

  observer.observe(inlineToc);
}

function createActiveVisibilityKeeper(sidebarToc: HTMLElement): (active: HTMLElement | null) => void {
  let scrolling = false;

  return (active) => {
    if (scrolling || !active || !sidebarToc.classList.contains('toc-sidebar--overflowing')) return;

    const sidebarRect = sidebarToc.getBoundingClientRect();
    const activeRect = active.getBoundingClientRect();
    const gap = 32;

    if (activeRect.top < sidebarRect.top + gap) {
      scrolling = true;
      sidebarToc.scrollBy({ top: activeRect.top - sidebarRect.top - gap, behavior: 'instant' });
      requestAnimationFrame(() => {
        scrolling = false;
      });
    } else if (activeRect.bottom > sidebarRect.bottom - gap) {
      scrolling = true;
      sidebarToc.scrollBy({ top: activeRect.bottom - sidebarRect.bottom + gap, behavior: 'instant' });
      requestAnimationFrame(() => {
        scrolling = false;
      });
    }
  };
}

function initTocActiveHeading(): (() => void) | undefined {
  const sidebarToc = document.getElementById('toc-sidebar');
  if (!sidebarToc) return undefined;

  const keepActiveVisible = createActiveVisibilityKeeper(sidebarToc);
  const links = Array.from(sidebarToc.querySelectorAll<HTMLAnchorElement>('.toc-nav a[href^="#"]'));
  const items = links
    .map((link) => {
      const rawHash = (link.getAttribute('href') ?? '').slice(1);
      let id = rawHash;
      try {
        id = decodeURIComponent(rawHash);
      } catch {
        // ignore malformed percent sequence
      }
      const heading = document.getElementById(id);
      return heading ? { id, link, heading } : null;
    })
    .filter((item): item is { id: string; link: HTMLAnchorElement; heading: HTMLElement } => Boolean(item));

  if (!items.length) return undefined;

  let currentId = '';
  let lockedId: string | null = null;
  let lockTimer: ReturnType<typeof setTimeout> | undefined;
  let ticking = false;

  const setActive = (id: string) => {
    if (!id || id === currentId) return;
    currentId = id;
    let activeLink: HTMLAnchorElement | null = null;
    items.forEach((item) => {
      const isActive = item.id === id;
      item.link.classList.toggle('active', isActive);
      if (isActive) {
        item.link.setAttribute('aria-current', 'location');
        activeLink = item.link;
      } else {
        item.link.removeAttribute('aria-current');
      }
    });
    keepActiveVisible(activeLink);
  };

  const computeActiveId = (): string => {
    if (lockedId && items.some((item) => item.id === lockedId)) {
      return lockedId;
    }

    const viewportH = window.innerHeight || document.documentElement.clientHeight || 800;
    const scrollY = window.scrollY || document.documentElement.scrollTop || 0;
    const docHeight = document.documentElement.scrollHeight;
    const atBottom = scrollY > 0 && scrollY + viewportH >= docHeight - 24;

    if (atBottom) {
      for (let i = items.length - 1; i >= 0; i--) {
        if (items[i].heading.getBoundingClientRect().top <= viewportH - 16) {
          return items[i].id;
        }
      }
      return items[items.length - 1].id;
    }

    const threshold = Math.min(180, Math.max(96, viewportH * 0.28));
    let active = items[0].id;
    for (let i = 0; i < items.length; i++) {
      if (items[i].heading.getBoundingClientRect().top <= threshold) {
        active = items[i].id;
      } else {
        break;
      }
    }
    return active;
  };

  const sync = () => {
    ticking = false;
    setActive(computeActiveId());
  };

  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(sync);
  };

  const lockHashTarget = (rawHash: string | null) => {
    if (!rawHash || !rawHash.startsWith('#')) return;
    let id = rawHash.slice(1);
    try {
      id = decodeURIComponent(id);
    } catch {
      // ignore malformed percent sequence
    }
    if (!items.some((item) => item.id === id)) return;

    lockedId = id;
    setActive(id);
    if (lockTimer) clearTimeout(lockTimer);
    lockTimer = setTimeout(() => {
      lockedId = null;
    }, 800);
  };

  document.addEventListener('click', (event) => {
    const target = event.target as HTMLElement | null;
    const link = target?.closest<HTMLAnchorElement>('.toc-nav a[href^="#"]');
    if (!link) return;
    lockHashTarget(link.getAttribute('href'));
  });

  window.addEventListener('hashchange', () => {
    lockHashTarget(window.location.hash);
  });

  window.addEventListener(
    'wheel',
    () => {
      lockedId = null;
    },
    { passive: true }
  );
  window.addEventListener(
    'touchstart',
    () => {
      lockedId = null;
    },
    { passive: true }
  );
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });

  if (window.location.hash) {
    lockHashTarget(window.location.hash);
  } else {
    sync();
  }

  return sync;
}

/**
 * 单一连续自适应间距逻辑：
 * 始终保持垂直居中与统一阅读质感，根据目录条目数与视口高度通过二分自动求取
 * 「一屏内完整展示、无需翻屏」的最大舒适间距；仅极端矮屏兜底允许滚动。
 */
function initTocAutoFit(): ((force?: boolean) => void) | undefined {
  const sidebarToc = document.getElementById('toc-sidebar');
  if (!sidebarToc) return undefined;

  let scheduled = false;
  let forceNext = true;
  let lastWidth = 0;
  let lastHeight = 0;

  const applyDensity = (t: number) => {
    const lerp = (min: number, max: number) => min + (max - min) * t;
    const fontRatio = t >= 0.2 ? 1 : t / 0.2;
    const fontSize = 11 + (12.5 - 11) * fontRatio;
    sidebarToc.style.setProperty('--toc-font-size', `${fontSize.toFixed(2)}px`);
    sidebarToc.style.setProperty('--toc-line-height', lerp(1.18, 1.44).toFixed(3));
    sidebarToc.style.setProperty('--toc-item-top', `${lerp(1, 7).toFixed(2)}px`);
    sidebarToc.style.setProperty('--toc-item-bottom', `${lerp(0.5, 3).toFixed(2)}px`);
    sidebarToc.style.setProperty('--toc-group-gap', `${lerp(2, 16).toFixed(2)}px`);
    sidebarToc.style.setProperty('--toc-root-gap', `${lerp(6, 26).toFixed(2)}px`);
    sidebarToc.style.setProperty('--toc-pad-y', `${lerp(14, 48).toFixed(1)}px`);
  };

  const fitsViewport = () => sidebarToc.scrollHeight <= sidebarToc.clientHeight + 1;

  const updateDensity = () => {
    scheduled = false;
    const width = sidebarToc.offsetWidth;
    const height = sidebarToc.offsetHeight;
    if (width === 0 || height === 0) {
      lastWidth = 0;
      lastHeight = 0;
      return;
    }
    if (!forceNext && width === lastWidth && height === lastHeight) {
      return;
    }
    forceNext = false;
    lastWidth = width;
    lastHeight = height;

    const wasOverflowing = sidebarToc.classList.contains('toc-sidebar--overflowing');
    sidebarToc.classList.remove('toc-sidebar--overflowing');

    applyDensity(1);
    if (fitsViewport()) {
      return;
    }

    applyDensity(0);
    if (!fitsViewport()) {
      sidebarToc.classList.add('toc-sidebar--overflowing');
      if (!wasOverflowing) {
        sidebarToc.scrollTop = 0;
      }
      return;
    }

    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 6; i++) {
      const mid = (lo + hi) * 0.5;
      applyDensity(mid);
      if (fitsViewport()) {
        lo = mid;
      } else {
        hi = mid;
      }
    }
    applyDensity(lo);
  };

  const scheduleAutoFit = (force?: boolean) => {
    if (force === true) forceNext = true;
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(updateDensity);
  };

  scheduleAutoFit(true);
  window.addEventListener('resize', () => scheduleAutoFit(false), { passive: true });

  if (window.ResizeObserver) {
    const resizeObserver = new ResizeObserver(() => scheduleAutoFit(false));
    try {
      resizeObserver.observe(sidebarToc, { box: 'border-box' });
    } catch {
      resizeObserver.observe(sidebarToc);
    }
  }

  document.fonts?.ready.then(() => {
    scheduleAutoFit(true);
  });
  document.fonts?.addEventListener?.('loadingdone', () => {
    scheduleAutoFit(true);
  });

  return scheduleAutoFit;
}

export function initTocSidebar(): void {
  const scheduleAutoFit = initTocAutoFit();
  const syncActiveHeading = initTocActiveHeading();
  initTocVisibilityObserver(scheduleAutoFit, syncActiveHeading);
}
