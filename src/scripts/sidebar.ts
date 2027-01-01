const narrowMedia = window.matchMedia('(max-width: 1319px)');
let lastTrigger: HTMLElement | null = null;

function getFocusable(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]):not([hidden]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )
  ).filter((el) => el.offsetParent !== null);
}

export function setSidebarOpen(open: boolean, options?: { skipFocus?: boolean }): void {
  const sidebar = document.getElementById('sidebar');
  const toggles = document.querySelectorAll<HTMLElement>('[aria-controls="sidebar"]');
  if (!sidebar) return;

  const wasOpen = sidebar.classList.contains('open');
  sidebar.classList.toggle('open', open);
  document.body.classList.toggle('sidebar-open', open);
  toggles.forEach((toggle) => {
    toggle.setAttribute('aria-expanded', String(open));
  });

  if (narrowMedia.matches) {
    sidebar.setAttribute('aria-hidden', String(!open));
    sidebar.inert = !open;
  } else {
    sidebar.removeAttribute('aria-hidden');
    sidebar.inert = false;
  }

  if (open && !wasOpen && narrowMedia.matches) {
    if (!options?.skipFocus) {
      const closeBtn = sidebar.querySelector<HTMLElement>('.sidebar-close');
      void sidebar.offsetWidth;
      closeBtn?.focus();
    }
  } else if (!open && wasOpen && narrowMedia.matches) {
    const target = lastTrigger || document.querySelector<HTMLElement>('.sidebar-toggle');
    lastTrigger = null;
    if (!options?.skipFocus) {
      target?.focus();
    }
  }
}

export function initSidebar(): void {
  // Safari 的 fixed 元素避免嵌在网格/内容层中；桌面恢复三栏位置。
  const sidebar = document.getElementById('sidebar');
  const overlay = document.querySelector<HTMLElement>('.sidebar-overlay');
  if (!sidebar || !overlay) return;

  const anchor = document.createComment('sidebar desktop position');
  sidebar.before(anchor);

  const placeSidebar = () => {
    setSidebarOpen(false, { skipFocus: true });
    if (narrowMedia.matches) {
      if (sidebar.parentElement !== document.body) {
        document.body.append(sidebar, overlay);
      }
    } else if (sidebar.parentElement === document.body) {
      anchor.after(sidebar);
      sidebar.after(overlay);
    }
  };

  narrowMedia.addEventListener('change', placeSidebar);
  placeSidebar();

  // 记录点击瞬间或离开页面时的侧栏滚动位置，交由 Sidebar.astro 首帧同步恢复，避免异步二次滚动微抖
  const saveSidebarScroll = () => {
    if (narrowMedia.matches) return;
    try {
      sessionStorage.setItem('dn:sidebar-scroll', String(sidebar.scrollTop));
    } catch {
      // ignore storage restrictions
    }
  };

  sidebar.addEventListener('pointerdown', saveSidebarScroll, { passive: true });
  window.addEventListener('pagehide', saveSidebarScroll);

  document.querySelectorAll<HTMLElement>('[aria-controls="sidebar"]').forEach((button) => {
    button.addEventListener('click', () => {
      const isOpen = sidebar.classList.contains('open');
      if (!isOpen) lastTrigger = button;
      setSidebarOpen(!isOpen);
    });
  });

  document.querySelectorAll<HTMLElement>('[data-sidebar-close]').forEach((element) => {
    element.addEventListener('click', () => {
      setSidebarOpen(false);
    });
  });

  // 窄屏点击侧栏导航链接后收起抽屉（避免外链或同页锚点停留遮罩）
  sidebar.addEventListener('click', (event) => {
    if (!narrowMedia.matches || !sidebar.classList.contains('open')) return;
    const target = event.target as HTMLElement | null;
    const link = target?.closest('.sidebar-nav a[href], .search-results a[href]');
    if (link) {
      setSidebarOpen(false, { skipFocus: true });
    }
  });

  // Esc 关闭 & 移动端抽屉内焦点循环
  document.addEventListener('keydown', (event) => {
    if (!narrowMedia.matches || !sidebar.classList.contains('open')) return;

    if (event.key === 'Escape') {
      setSidebarOpen(false);
      return;
    }

    if (event.key === 'Tab') {
      const focusables = getFocusable(sidebar);
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (
        event.shiftKey &&
        (document.activeElement === first || !sidebar.contains(document.activeElement))
      ) {
        event.preventDefault();
        last.focus();
      } else if (
        !event.shiftKey &&
        (document.activeElement === last || !sidebar.contains(document.activeElement))
      ) {
        event.preventDefault();
        first.focus();
      }
    }
  });
}
