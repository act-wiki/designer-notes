export function initPostFormat(): void {
  // 宽屏或移动端内联思维导图 TOC 发生横向溢出时，动态标记边缘渐变提示可滑动
  const inlineToc = document.getElementById('toc-inline');
  if (!inlineToc || inlineToc.hidden) return;

  let rafId = 0;
  const updateScrollHints = () => {
    rafId = 0;
    const maxScroll = inlineToc.scrollWidth - inlineToc.clientWidth;
    const hasOverflow = maxScroll > 4;
    inlineToc.classList.toggle('is-scrollable-left', hasOverflow && inlineToc.scrollLeft > 4);
    inlineToc.classList.toggle('is-scrollable-right', hasOverflow && inlineToc.scrollLeft < maxScroll - 4);
  };

  const scheduleUpdate = () => {
    if (rafId) return;
    rafId = requestAnimationFrame(updateScrollHints);
  };

  inlineToc.addEventListener('scroll', scheduleUpdate, { passive: true });
  window.addEventListener('resize', scheduleUpdate, { passive: true });
  if (window.ResizeObserver) {
    new ResizeObserver(scheduleUpdate).observe(inlineToc);
  }
  document.fonts?.ready.then(scheduleUpdate);
  document.fonts?.addEventListener?.('loadingdone', scheduleUpdate);
  scheduleUpdate();
}
