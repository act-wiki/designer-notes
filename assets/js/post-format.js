document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('#toc-inline .toc-nav > ul > li > a').forEach((link) => {
    const text = link.textContent;
    if (!text || !text.includes('/')) return;

    link.setAttribute('aria-label', text);
    link.textContent = '';

    text.split('/').forEach((part, index, parts) => {
      if (part) link.appendChild(document.createTextNode(part.trim()));
      if (index !== parts.length - 1) link.appendChild(document.createElement('br'));
    });
  });

  // 宽屏或移动端内联思维导图 TOC 发生横向溢出时，动态标记边缘渐变提示可滑动
  const inlineToc = document.getElementById('toc-inline');
  if (!inlineToc || inlineToc.hidden) return;

  let rafId = 0;
  function updateScrollHints() {
    rafId = 0;
    const maxScroll = inlineToc.scrollWidth - inlineToc.clientWidth;
    const hasOverflow = maxScroll > 4;
    inlineToc.classList.toggle('is-scrollable-left', hasOverflow && inlineToc.scrollLeft > 4);
    inlineToc.classList.toggle('is-scrollable-right', hasOverflow && inlineToc.scrollLeft < maxScroll - 4);
  }

  function scheduleUpdate() {
    if (rafId) return;
    rafId = requestAnimationFrame(updateScrollHints);
  }

  inlineToc.addEventListener('scroll', scheduleUpdate, { passive: true });
  window.addEventListener('resize', scheduleUpdate, { passive: true });
  if (window.ResizeObserver) {
    new ResizeObserver(scheduleUpdate).observe(inlineToc);
  }
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(scheduleUpdate);
  }
  scheduleUpdate();
});
