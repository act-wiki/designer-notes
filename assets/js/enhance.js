/**
 * enhance.js —— 极简交互增强：
 * 1. 文章页顶部 1.5px 纯黑阅读进度细线（rAF 节流）
 * 2. 代码块右上角终端风格 [copy] / [copied] 一键复制
 */
(function () {
  'use strict';

  function initReadingProgress() {
    var progressBar = document.getElementById('reading-progress');
    if (!progressBar) return;

    var ticking = false;

    function update() {
      ticking = false;
      var scrollTop = window.scrollY || document.documentElement.scrollTop || 0;
      var docHeight = document.documentElement.scrollHeight - window.innerHeight;
      var ratio = docHeight > 0 ? Math.min(1, Math.max(0, scrollTop / docHeight)) : 0;
      progressBar.style.transform = 'scaleX(' + ratio.toFixed(4) + ')';
    }

    function onScroll() {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(update);
    }

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    update();
  }

  function copyText(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        resolve();
      } catch (err) {
        reject(err);
      }
    });
  }

  function initCodeCopyButtons() {
    var blocks = document.querySelectorAll('.site-main pre:not(.git-log)');
    blocks.forEach(function (pre) {
      var host = pre.parentElement && pre.parentElement.classList.contains('code-window')
        ? pre.parentElement
        : pre;
      if (host.querySelector('.code-copy-btn')) return;
      var codeEl = pre.querySelector('code');
      if (!codeEl) return;

      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'code-copy-btn';
      btn.setAttribute('aria-label', '复制代码');
      btn.textContent = '[copy]';

      var resetTimer = null;
      btn.addEventListener('click', function () {
        var text = codeEl.textContent || '';
        copyText(text)
          .then(function () {
            btn.textContent = '[copied]';
            btn.classList.add('is-copied');
            clearTimeout(resetTimer);
            resetTimer = setTimeout(function () {
              btn.textContent = '[copy]';
              btn.classList.remove('is-copied');
            }, 1800);
          })
          .catch(function () {
            btn.textContent = '[failed]';
            clearTimeout(resetTimer);
            resetTimer = setTimeout(function () {
              btn.textContent = '[copy]';
            }, 1500);
          });
      });

      host.appendChild(btn);
    });
  }

  function boot() {
    initReadingProgress();
    initCodeCopyButtons();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
