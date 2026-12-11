function initTocSidebar(scheduleAutoFit) {
  const inlineToc = document.getElementById('toc-inline');
  const sidebarToc = document.getElementById('toc-sidebar');
  if (!inlineToc || !sidebarToc) return;

  if (inlineToc.hidden) {
    sidebarToc.classList.add('visible');
    sidebarToc.setAttribute('aria-hidden', 'false');
    if (scheduleAutoFit) scheduleAutoFit();
    return;
  }

  if (!window.IntersectionObserver) return;

  const observer = new IntersectionObserver((entries) => {
    const visible = entries[0].isIntersecting;
    sidebarToc.classList.toggle('visible', !visible);
    sidebarToc.setAttribute('aria-hidden', String(visible));
    if (!visible && scheduleAutoFit) scheduleAutoFit();
  }, { threshold: 0 });

  observer.observe(inlineToc);
}

function initTocActiveHeading() {
  const sidebarToc = document.getElementById('toc-sidebar');
  if (!sidebarToc || !window.IntersectionObserver) return;

  const links = Array.from(sidebarToc.querySelectorAll('.toc-nav a[href^="#"]'));
  const headings = links
    .map((link) => document.getElementById(decodeURIComponent(link.getAttribute('href').slice(1))))
    .filter(Boolean);
  if (!headings.length) return;

  function setActive(id) {
    links.forEach((link) => {
      link.classList.toggle('active', decodeURIComponent(link.getAttribute('href').slice(1)) === id);
    });
  }

  const observer = new IntersectionObserver((entries) => {
    const visible = entries
      .filter((entry) => entry.isIntersecting)
      .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
    if (visible) setActive(visible.target.id);
  }, { rootMargin: '-20% 0px -70% 0px', threshold: 0 });

  headings.forEach((heading) => observer.observe(heading));
  setActive(headings[0].id);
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
    if (sidebarToc.clientHeight === 0) return;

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

  function scheduleAutoFit() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(updateDensity);
  }

  scheduleAutoFit();
  window.addEventListener('resize', scheduleAutoFit, { passive: true });

  if (window.ResizeObserver) {
    new ResizeObserver(scheduleAutoFit).observe(sidebarToc);
  }

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(scheduleAutoFit);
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
      requestAnimationFrame(function () { scrolling = false; });
    } else if (activeRect.bottom > sidebarRect.bottom - bottomGap) {
      scrolling = true;
      sidebarToc.scrollBy({ top: activeRect.bottom - sidebarRect.bottom + bottomGap, behavior: 'instant' });
      requestAnimationFrame(function () { scrolling = false; });
    }
  }

  const observer = new MutationObserver(keepActiveVisible);
  sidebarToc.querySelectorAll('.toc-nav a').forEach((link) => {
    observer.observe(link, { attributes: true, attributeFilter: ['class'] });
  });
}

document.addEventListener('DOMContentLoaded', () => {
  const scheduleAutoFit = initTocAutoFit();
  initTocSidebar(scheduleAutoFit);
  initTocActiveHeading();
  initTocActiveVisibility();
});
