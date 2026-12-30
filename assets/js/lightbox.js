/**
 * lightbox.js —— 正文图片点击放大预览。
 *
 * 自动绑定 .site-main 内的正文图片（排除徽章、CC 图标及链接内图片），
 * 优先加载原始分辨率图片，支持键盘聚焦打开、点击/Space/z 切换 1:1 原图、←/→ 切换同页图片、Esc 或点击背景关闭。
 */
(function () {
  'use strict';

  var main = document.querySelector('.site-main');
  if (!main) return;

  function isZoomable(img) {
    if (!img || img.tagName !== 'IMG') return false;
    var src = img.getAttribute('src') || '';
    if (!src) return false;
    if (img.closest('#pro') || img.closest('.git-log-window') || img.closest('a')) return false;
    if (src.indexOf('img.shields.io') !== -1 || src.indexOf('/assets/img/CC.png') !== -1) return false;
    return true;
  }

  var images = Array.prototype.slice.call(main.querySelectorAll('img')).filter(isZoomable);
  if (images.length === 0) return;

  images.forEach(function (img, idx) {
    img.setAttribute('data-zoomable', String(idx));
    img.setAttribute('tabindex', '0');
    img.setAttribute('role', 'button');
    var label = (img.getAttribute('alt') || '').trim();
    img.setAttribute('aria-label', label ? '放大预览：' + label : '放大预览图片');
  });

  // 构建单个复用的预览弹层
  var overlay = document.createElement('div');
  overlay.className = 'img-lightbox';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', '图片预览');
  overlay.setAttribute('aria-hidden', 'true');
  overlay.inert = true;
  overlay.innerHTML =
    '<div class="img-lightbox__bar">' +
      '<span class="img-lightbox__caption" data-lb-caption></span>' +
      '<div class="img-lightbox__actions">' +
        '<span class="img-lightbox__counter" data-lb-counter></span>' +
        '<button type="button" class="img-lightbox__btn" data-lb-prev aria-label="上一张">←</button>' +
        '<button type="button" class="img-lightbox__btn" data-lb-next aria-label="下一张">→</button>' +
        '<button type="button" class="img-lightbox__btn" data-lb-zoom aria-label="切换原始尺寸">1:1</button>' +
        '<button type="button" class="img-lightbox__btn" data-lb-close aria-label="关闭预览">×</button>' +
      '</div>' +
    '</div>' +
    '<div class="img-lightbox__stage" data-lb-stage>' +
      '<img class="img-lightbox__img" data-lb-img alt="" />' +
    '</div>';
  document.body.appendChild(overlay);

  var captionEl = overlay.querySelector('[data-lb-caption]');
  var counterEl = overlay.querySelector('[data-lb-counter]');
  var prevBtn = overlay.querySelector('[data-lb-prev]');
  var nextBtn = overlay.querySelector('[data-lb-next]');
  var zoomBtn = overlay.querySelector('[data-lb-zoom]');
  var closeBtn = overlay.querySelector('[data-lb-close]');
  var stageEl = overlay.querySelector('[data-lb-stage]');
  var imgEl = overlay.querySelector('[data-lb-img]');

  var currentIndex = -1;
  var lastTrigger = null;

  function getFocusableButtons() {
    return Array.prototype.slice
      .call(overlay.querySelectorAll('button:not([disabled]):not([hidden])'))
      .filter(function (btn) {
        return !btn.hidden && !btn.disabled;
      });
  }

  function setZoomed(zoomed) {
    overlay.classList.toggle('is-zoomed', zoomed);
    zoomBtn.textContent = zoomed ? 'fit' : '1:1';
    zoomBtn.setAttribute('aria-pressed', String(zoomed));
    if (!zoomed) {
      stageEl.scrollTop = 0;
      stageEl.scrollLeft = 0;
    }
  }

  imgEl.addEventListener('load', function () {
    imgEl.classList.remove('is-loading');
  });
  imgEl.addEventListener('error', function () {
    imgEl.classList.remove('is-loading');
  });

  function showIndex(idx) {
    if (idx < 0 || idx >= images.length) return;
    currentIndex = idx;
    var sourceImg = images[idx];
    // 使用原图 src（而非 srcset 的小尺寸 WebP 缩略图），保证放大清晰
    var fullSrc = sourceImg.getAttribute('src') || sourceImg.currentSrc || '';
    var altText = (sourceImg.getAttribute('alt') || '').trim();
    var fileLabel = fullSrc.split('/').pop().split('?')[0];
    try { fileLabel = decodeURIComponent(fileLabel); } catch (_) {}

    setZoomed(false);
    if (imgEl.getAttribute('src') !== fullSrc) {
      imgEl.classList.add('is-loading');
      imgEl.src = fullSrc;
      if (imgEl.complete) imgEl.classList.remove('is-loading');
    }
    imgEl.alt = altText;
    captionEl.textContent = '~: view ' + (altText || fileLabel);
    counterEl.textContent = images.length > 1 ? (idx + 1) + ' / ' + images.length : '';

    var multi = images.length > 1;
    prevBtn.hidden = !multi;
    nextBtn.hidden = !multi;
    prevBtn.disabled = idx <= 0;
    nextBtn.disabled = idx >= images.length - 1;
  }

  function openLightbox(idx, trigger) {
    lastTrigger = trigger || images[idx];
    showIndex(idx);
    overlay.inert = false;
    overlay.setAttribute('aria-hidden', 'false');
    overlay.classList.add('is-open');
    document.body.classList.add('lightbox-open');
    void overlay.offsetWidth;
    closeBtn.focus();
  }

  function closeLightbox() {
    if (!overlay.classList.contains('is-open')) return;
    overlay.classList.remove('is-open');
    overlay.setAttribute('aria-hidden', 'true');
    overlay.inert = true;
    setZoomed(false);
    document.body.classList.remove('lightbox-open');
    if (lastTrigger && typeof lastTrigger.focus === 'function') {
      lastTrigger.focus();
    }
    currentIndex = -1;
  }

  // 事件委托监听正文图片点击与键盘打开
  main.addEventListener('click', function (e) {
    var target = e.target.closest('img[data-zoomable]');
    if (!target) return;
    var idx = Number(target.getAttribute('data-zoomable'));
    if (Number.isNaN(idx)) return;
    e.preventDefault();
    openLightbox(idx, target);
  });

  main.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    var target = e.target.closest('img[data-zoomable]');
    if (!target) return;
    var idx = Number(target.getAttribute('data-zoomable'));
    if (Number.isNaN(idx)) return;
    e.preventDefault();
    openLightbox(idx, target);
  });

  // 工具栏与画布交互
  closeBtn.addEventListener('click', closeLightbox);
  prevBtn.addEventListener('click', function () { showIndex(currentIndex - 1); });
  nextBtn.addEventListener('click', function () { showIndex(currentIndex + 1); });
  zoomBtn.addEventListener('click', function () {
    setZoomed(!overlay.classList.contains('is-zoomed'));
  });

  imgEl.addEventListener('click', function (e) {
    e.stopPropagation();
    setZoomed(!overlay.classList.contains('is-zoomed'));
  });

  stageEl.addEventListener('click', function (e) {
    if (e.target === stageEl) closeLightbox();
  });

  // 键盘支持：Esc 关闭，←/→ 切换，Space/z 切换 1:1，Tab 焦点循环
  document.addEventListener('keydown', function (e) {
    if (!overlay.classList.contains('is-open')) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      closeLightbox();
    } else if (e.key === 'ArrowLeft' && currentIndex > 0) {
      e.preventDefault();
      showIndex(currentIndex - 1);
    } else if (e.key === 'ArrowRight' && currentIndex < images.length - 1) {
      e.preventDefault();
      showIndex(currentIndex + 1);
    } else if (e.key === 'z' || e.key === 'Z' || (e.key === ' ' && document.activeElement?.tagName !== 'BUTTON')) {
      e.preventDefault();
      setZoomed(!overlay.classList.contains('is-zoomed'));
    } else if (e.key === 'Tab') {
      var buttons = getFocusableButtons();
      if (buttons.length === 0) return;
      var first = buttons[0];
      var last = buttons[buttons.length - 1];
      if (e.shiftKey && (document.activeElement === first || !overlay.contains(document.activeElement))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !overlay.contains(document.activeElement))) {
        e.preventDefault();
        first.focus();
      }
    }
  });
})();
