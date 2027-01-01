import { initHeader } from './header.ts';
import { initSidebar } from './sidebar.ts';
import { initSearch } from './search.ts';
import { initTocSidebar } from './toc-sidebar.ts';
import { initPostFormat } from './post-format.ts';
import { initLightbox } from './lightbox.ts';
import { initEnhance } from './enhance.ts';

function boot(): void {
  initHeader();
  initSidebar();
  initSearch();
  initTocSidebar();
  initPostFormat();
  initLightbox();
  initEnhance();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
