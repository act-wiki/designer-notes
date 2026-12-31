function setTocVisibility(sidebarToc, visible, scheduleAutoFit, syncActiveHeading) {
  sidebarToc.classList.toggle('visible', visible);
  sidebarToc.setAttribute('aria-hidden', String(!visible));
  sidebarToc.inert = !visible;
  if (visible) {
    if (scheduleAutoFit) scheduleAutoFit();
    if (syncActiveHeading) syncActiveHeading();
  }
}

function initTocSidebar(scheduleAutoFit, syncActiveHeading) {
  const inlineToc = document.getElementById('toc-inline');
  const sidebarToc = document.getElementById('toc-sidebar');
  if (!inlineToc || !sidebarToc) return;

  if (inlineToc.hidden) {
    setTocVisibility(sidebarToc, true, scheduleAutoFit, syncActiveHeading);
    return;
  }

  if (!window.IntersectionObserver) {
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

function initTocActiveHeading() {
  const sidebarToc = document.getElementById('toc-sidebar');
  if (!sidebarToc) return null;

  const links = Array.from(sidebarToc.querySelectorAll('.toc-nav a[href^="#"]'));
  const items = links
    .map((link) => {
      const rawHash = link.getAttribute('href').slice(1);
      let id = rawHash;
      try {
        id = decodeURIComponent(rawHash);
      } catch (_) {}
      const heading = document.getElementById(id);
      return heading ? { id, link, heading } : null;
    })
    .filter(Boolean);

  if (!items.length) return null;

  let currentId = '';
  let lockedId = null;
  let lockTimer = null;
  let ticking = false;

  function setActive(id) {
    if (!id || id === currentId) return;
    currentId = id;
    items.forEach((item) => {
      const isActive = item.id === id;
      item.link.classList.toggle('active', isActive);
      if (isActive) {
        item.link.setAttribute('aria-current', 'location');
      } else {
        item.link.removeAttribute('aria-current');
      }
    });
  }

  function computeActiveId() {
    if (lockedId && items.some((item) => item.id === lockedId)) {
      return lockedId;
    }

    const viewportH = window.innerHeight || document.documentElement.clientHeight || 800;
    const scrollY = window.scrollY || document.documentElement.scrollTop || 0;
    const docHeight = document.documentElement.scrollHeight;
    const atBottom = scrollY > 0 && scrollY + viewportH >= docHeight - 24;

    if (atBottom) {
      // 滚到页底时，激活最后一个已进入视口或位于视口上方的章节标题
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
  }

  function sync() {
    ticking = false;
    setActive(computeActiveId());
  }

  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(sync);
  }

  function lockHashTarget(rawHash) {
    if (!rawHash || !rawHash.startsWith('#')) return;
    let id = rawHash.slice(1);
    try {
      id = decodeURIComponent(id);
    } catch (_) {}
    if (!items.some((item) => item.id === id)) return;

    lockedId = id;
    setActive(id);
    clearTimeout(lockTimer);
    lockTimer = setTimeout(() => {
      lockedId = null;
    }, 800);
  }

  // 点击任意目录链接或地址栏 hash 变化时立即同步激活项
  document.addEventListener('click', (event) => {
    const link = event.target.closest('.toc-nav a[href^="#"]');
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
function initTocAutoFit() {
  const sidebarToc = document.getElementById('toc-sidebar');
  if (!sidebarToc) return;

  var scheduled = false;
  var forceNext = true;
  var lastWidth = 0;
  var lastHeight = 0;

  function applyDensity(t) {
    var lerp = function (min, max) {
      return min + (max - min) * t;
    };
    var fontRatio = t >= 0.2 ? 1 : t / 0.2;
    var fontSize = 11 + (12.5 - 11) * fontRatio;
    sidebarToc.style.setProperty('--toc-font-size', fontSize.toFixed(2) + 'px');
    sidebarToc.style.setProperty('--toc-line-height', lerp(1.18, 1.44).toFixed(3));
    sidebarToc.style.setProperty('--toc-item-top', lerp(1, 7).toFixed(2) + 'px');
    sidebarToc.style.setProperty('--toc-item-bottom', lerp(0.5, 3).toFixed(2) + 'px');
    sidebarToc.style.setProperty('--toc-group-gap', lerp(2, 16).toFixed(2) + 'px');
    sidebarToc.style.setProperty('--toc-root-gap', lerp(6, 26).toFixed(2) + 'px');
    sidebarToc.style.setProperty('--toc-pad-y', lerp(14, 48).toFixed(1) + 'px');
  }

  function fitsViewport() {
    return sidebarToc.scrollHeight <= sidebarToc.clientHeight + 1;
  }

  function updateDensity() {
    scheduled = false;
    var width = sidebarToc.offsetWidth;
    var height = sidebarToc.offsetHeight;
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

    var lo = 0;
    var hi = 1;
    for (var i = 0; i < 6; i++) {
      var mid = (lo + hi) * 0.5;
      applyDensity(mid);
      if (fitsViewport()) {
        lo = mid;
      } else {
        hi = mid;
      }
    }
    applyDensity(lo);
  }

  function scheduleAutoFit(force) {
    if (force === true) forceNext = true;
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(updateDensity);
  }

  scheduleAutoFit(true);
  window.addEventListener('resize', function () {
    scheduleAutoFit(false);
  }, { passive: true });

  if (window.ResizeObserver) {
    var resizeObserver = new ResizeObserver(function () {
      scheduleAutoFit(false);
    });
    try {
      resizeObserver.observe(sidebarToc, { box: 'border-box' });
    } catch (_) {
      resizeObserver.observe(sidebarToc);
    }
  }

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(function () {
      scheduleAutoFit(true);
    });
  }

  return scheduleAutoFit;
}

function initTocActiveVisibility() {
  const sidebarToc = document.getElementById('toc-sidebar');
  if (!sidebarToc || !window.MutationObserver) return;

  var scrolling = false;

  function keepActiveVisible() {
    if (scrolling) return;
    const active = sidebarToc.querySelector('.toc-nav a.active');
    if (!active || !sidebarToc.classList.contains('toc-sidebar--overflowing')) return;

    const sidebarRect = sidebarToc.getBoundingClientRect();
    const activeRect = active.getBoundingClientRect();
    const topGap = 32;
    const bottomGap = 32;

    if (activeRect.top < sidebarRect.top + topGap) {
      scrolling = true;
      sidebarToc.scrollBy({ top: activeRect.top - sidebarRect.top - topGap, behavior: 'instant' });
      requestAnimationFrame(function () {
        scrolling = false;
      });
    } else if (activeRect.bottom > sidebarRect.bottom - bottomGap) {
      scrolling = true;
      sidebarToc.scrollBy({ top: activeRect.bottom - sidebarRect.bottom + bottomGap, behavior: 'instant' });
      requestAnimationFrame(function () {
        scrolling = false;
      });
    }
  }

  const observer = new MutationObserver(keepActiveVisible);
  sidebarToc.querySelectorAll('.toc-nav a').forEach((link) => {
    observer.observe(link, { attributes: true, attributeFilter: ['class'] });
  });
}

document.addEventListener('DOMContentLoaded', () => {
  const scheduleAutoFit = initTocAutoFit();
  const syncActiveHeading = initTocActiveHeading();
  initTocSidebar(scheduleAutoFit, syncActiveHeading);
  initTocActiveVisibility();
});
