export function initHeader(): void {
  const header = document.querySelector<HTMLElement>('header');
  if (!header) return;

  // 与 tokens/responsive 的宽屏三栏断点 - 1px（1319px）保持一致
  const media = window.matchMedia('(max-width: 1319px)');
  const THRESHOLD = 6;
  let lastScrollY = Math.max(0, window.scrollY);
  let ticking = false;

  const update = () => {
    ticking = false;
    const currentScrollY = Math.max(0, window.scrollY);

    if (!media.matches || document.body.classList.contains('sidebar-open')) {
      header.classList.remove('header-hidden');
      lastScrollY = currentScrollY;
      return;
    }

    if (currentScrollY <= header.offsetHeight) {
      header.classList.remove('header-hidden');
      lastScrollY = currentScrollY;
      return;
    }

    const delta = currentScrollY - lastScrollY;
    if (Math.abs(delta) < THRESHOLD) return;

    header.classList.toggle('header-hidden', delta > 0);
    lastScrollY = currentScrollY;
  };

  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(update);
  };

  window.addEventListener('scroll', onScroll, { passive: true });
  media.addEventListener('change', update);
  update();
}
