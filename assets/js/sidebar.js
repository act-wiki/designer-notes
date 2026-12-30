(function () {
  'use strict';

  var narrowMedia = window.matchMedia('(max-width: 1319px)');
  var lastTrigger = null;

  function getFocusable(container) {
    return Array.prototype.slice
      .call(
        container.querySelectorAll(
          'a[href], button:not([disabled]):not([hidden]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      )
      .filter(function (el) {
        return el.offsetParent !== null;
      });
  }

  function setSidebarOpen(open, options) {
    var sidebar = document.getElementById('sidebar');
    var toggles = document.querySelectorAll('[aria-controls="sidebar"]');
    if (!sidebar) return;

    var wasOpen = sidebar.classList.contains('open');
    sidebar.classList.toggle('open', open);
    document.body.classList.toggle('sidebar-open', open);
    toggles.forEach(function (toggle) {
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
      if (!options || !options.skipFocus) {
        var closeBtn = sidebar.querySelector('.sidebar-close');
        void sidebar.offsetWidth;
        if (closeBtn && typeof closeBtn.focus === 'function') {
          closeBtn.focus();
        }
      }
    } else if (!open && wasOpen && narrowMedia.matches) {
      var target = lastTrigger || document.querySelector('.sidebar-toggle');
      lastTrigger = null;
      if (target && typeof target.focus === 'function' && (!options || !options.skipFocus)) {
        target.focus();
      }
    }
  }

  window.setSidebarOpen = setSidebarOpen;

  function initSidebar() {
    // Safari 的 fixed 元素避免嵌在网格/内容层中；桌面恢复三栏位置。
    var sidebar = document.getElementById('sidebar');
    var overlay = document.querySelector('.sidebar-overlay');
    if (!sidebar || !overlay) return;

    var anchor = document.createComment('sidebar desktop position');
    sidebar.before(anchor);

    function placeSidebar() {
      setSidebarOpen(false, { skipFocus: true });
      if (narrowMedia.matches) {
        document.body.append(sidebar, overlay);
      } else {
        anchor.after(sidebar);
        sidebar.after(overlay);
      }
    }

    narrowMedia.addEventListener('change', placeSidebar);
    placeSidebar();

    // 桌面端自动将当前文章滚入侧栏可视区域
    var currentItem = sidebar.querySelector('.sidebar-group li.current');
    if (currentItem && currentItem.scrollIntoView && !narrowMedia.matches) {
      currentItem.scrollIntoView({ block: 'nearest' });
    }

    document.querySelectorAll('[aria-controls="sidebar"]').forEach(function (button) {
      button.addEventListener('click', function () {
        var isOpen = sidebar.classList.contains('open');
        if (!isOpen) lastTrigger = button;
        setSidebarOpen(!isOpen);
      });
    });

    document.querySelectorAll('[data-sidebar-close]').forEach(function (element) {
      element.addEventListener('click', function () {
        setSidebarOpen(false);
      });
    });

    // 窄屏点击侧栏导航链接后收起抽屉（避免外链或同页锚点停留遮罩）
    sidebar.addEventListener('click', function (event) {
      if (!narrowMedia.matches || !sidebar.classList.contains('open')) return;
      var link = event.target.closest('.sidebar-nav a[href], .search-results a[href]');
      if (link) {
        setSidebarOpen(false, { skipFocus: true });
      }
    });

    // Esc 关闭 & 移动端抽屉内焦点循环
    document.addEventListener('keydown', function (event) {
      if (!narrowMedia.matches || !sidebar.classList.contains('open')) return;

      if (event.key === 'Escape') {
        setSidebarOpen(false);
        return;
      }

      if (event.key === 'Tab') {
        var focusables = getFocusable(sidebar);
        if (focusables.length === 0) return;
        var first = focusables[0];
        var last = focusables[focusables.length - 1];
        if (event.shiftKey && (document.activeElement === first || !sidebar.contains(document.activeElement))) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && (document.activeElement === last || !sidebar.contains(document.activeElement))) {
          event.preventDefault();
          first.focus();
        }
      }
    });
  }

  document.addEventListener('DOMContentLoaded', initSidebar);
})();
