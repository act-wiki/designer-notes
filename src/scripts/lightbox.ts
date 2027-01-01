const TRANSPARENT_PIXEL =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

function isZoomable(img: HTMLImageElement): boolean {
  const src = img.getAttribute('src') || '';
  if (!src) return false;
  if (img.closest('#pro') || img.closest('.git-log-window') || img.closest('a')) return false;
  if (src.includes('img.shields.io') || src.includes('/assets/img/CC.png')) return false;
  return true;
}

/**
 * 提取 <picture><source srcset="..."> 中最小尺寸的缩略图 URL，
 * 供尚未滚入视口（loading="lazy" 未缓存）的图片在放大时先行快速呈现正确底图。
 */
function extractSmallestSrcsetUrl(img: HTMLImageElement): string {
  const picture = img.parentElement?.tagName === 'PICTURE' ? img.parentElement : null;
  const source = picture?.querySelector('source[srcset]');
  const srcset = source?.getAttribute('srcset') || img.getAttribute('srcset') || '';
  if (!srcset) return '';
  let bestUrl = '';
  let bestWidth = Infinity;
  for (const part of srcset.split(',')) {
    const tokens = part.trim().split(/\s+/);
    const url = tokens[0];
    if (!url) continue;
    const wMatch = tokens[1]?.match(/^(\d+)w$/);
    const w = wMatch ? Number(wMatch[1]) : Infinity;
    if (w < bestWidth) {
      bestWidth = w;
      bestUrl = url;
    }
  }
  return bestUrl;
}

export function initLightbox(): void {
  const main = document.querySelector<HTMLElement>('.site-main');
  if (!main) return;

  const images = Array.from(main.querySelectorAll<HTMLImageElement>('img')).filter(isZoomable);
  if (images.length === 0) return;

  images.forEach((img, idx) => {
    img.setAttribute('data-zoomable', String(idx));
    img.setAttribute('tabindex', '0');
    img.setAttribute('role', 'button');
    const label = (img.getAttribute('alt') || '').trim();
    img.setAttribute('aria-label', label ? `放大预览：${label}` : '放大预览图片');
  });

  const overlay = document.createElement('div');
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
      '<span class="img-lightbox__status" data-lb-status aria-live="polite" hidden>~: loading...</span>' +
      '<img class="img-lightbox__img" data-lb-img alt="" />' +
    '</div>';
  document.body.appendChild(overlay);

  const captionEl = overlay.querySelector<HTMLElement>('[data-lb-caption]')!;
  const counterEl = overlay.querySelector<HTMLElement>('[data-lb-counter]')!;
  const prevBtn = overlay.querySelector<HTMLButtonElement>('[data-lb-prev]')!;
  const nextBtn = overlay.querySelector<HTMLButtonElement>('[data-lb-next]')!;
  const zoomBtn = overlay.querySelector<HTMLButtonElement>('[data-lb-zoom]')!;
  const closeBtn = overlay.querySelector<HTMLButtonElement>('[data-lb-close]')!;
  const stageEl = overlay.querySelector<HTMLElement>('[data-lb-stage]')!;
  const statusEl = overlay.querySelector<HTMLElement>('[data-lb-status]')!;
  const imgEl = overlay.querySelector<HTMLImageElement>('[data-lb-img]')!;

  let currentIndex = -1;
  let loadSeq = 0;
  let prefetchTimer: ReturnType<typeof setTimeout> | undefined;
  const prefetchedUrls = new Set<string>();
  let lastTrigger: HTMLElement | null = null;
  let isPointerDown = false;
  let didDrag = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let startScrollLeft = 0;
  let startScrollTop = 0;
  let resetDragTimer: ReturnType<typeof setTimeout> | undefined;

  const stopDragging = () => {
    isPointerDown = false;
    overlay.classList.remove('is-dragging');
    if (didDrag) {
      if (resetDragTimer) clearTimeout(resetDragTimer);
      resetDragTimer = setTimeout(() => {
        didDrag = false;
      }, 0);
    }
  };

  const getFocusableButtons = (): HTMLButtonElement[] =>
    Array.from(overlay.querySelectorAll<HTMLButtonElement>('button:not([disabled]):not([hidden])')).filter(
      (btn) => !btn.hidden && !btn.disabled
    );

  const setZoomed = (zoomed: boolean) => {
    overlay.classList.toggle('is-zoomed', zoomed);
    zoomBtn.textContent = zoomed ? 'fit' : '1:1';
    zoomBtn.setAttribute('aria-pressed', String(zoomed));
    if (!zoomed) {
      stopDragging();
      stageEl.scrollTop = 0;
      stageEl.scrollLeft = 0;
    }
  };

  imgEl.addEventListener('dragstart', (e) => e.preventDefault());

  const triggerFadeIn = () => {
    imgEl.classList.remove('is-entering');
    void imgEl.offsetWidth;
    imgEl.classList.add('is-entering');
  };

  const prefetchAdjacent = (centerIdx: number) => {
    if (prefetchTimer) clearTimeout(prefetchTimer);
    prefetchTimer = setTimeout(() => {
      if (!overlay.classList.contains('is-open')) return;
      for (const neighborIdx of [centerIdx + 1, centerIdx - 1]) {
        if (neighborIdx < 0 || neighborIdx >= images.length) continue;
        const neighbor = images[neighborIdx];
        const thumbUrl = extractSmallestSrcsetUrl(neighbor);
        const fullUrl = neighbor.getAttribute('src') || '';
        for (const url of [thumbUrl, fullUrl]) {
          if (url && !prefetchedUrls.has(url)) {
            prefetchedUrls.add(url);
            const pre = new Image();
            pre.decoding = 'async';
            pre.src = url;
          }
        }
      }
    }, 120);
  };

  const showIndex = (idx: number) => {
    if (idx < 0 || idx >= images.length) return;
    currentIndex = idx;
    const seq = ++loadSeq;
    const sourceImg = images[idx];
    const fullSrc = sourceImg.getAttribute('src') || sourceImg.currentSrc || '';
    const hasLoadedPageThumb =
      sourceImg.complete && sourceImg.naturalWidth > 0 && Boolean(sourceImg.currentSrc);
    const smallThumbSrc = hasLoadedPageThumb
      ? sourceImg.currentSrc
      : extractSmallestSrcsetUrl(sourceImg);

    const altText = (sourceImg.getAttribute('alt') || '').trim();
    let fileLabel = (fullSrc.split('/').pop() || '').split('?')[0];
    try {
      fileLabel = decodeURIComponent(fileLabel);
    } catch {
      // ignore malformed percent sequence
    }
    fileLabel = fileLabel.replace(/-[0-9a-f]{64}-\d+\.webp$/i, '');

    setZoomed(false);
    imgEl.alt = altText;
    captionEl.textContent = `~: view ${altText || fileLabel}`;
    counterEl.textContent = images.length > 1 ? `${idx + 1} / ${images.length}` : '';

    const multi = images.length > 1;
    prevBtn.hidden = !multi;
    nextBtn.hidden = !multi;
    prevBtn.disabled = idx <= 0;
    nextBtn.disabled = idx >= images.length - 1;

    let fullApplied = false;

    if (hasLoadedPageThumb && smallThumbSrc) {
      // 页面已缓存该图自己的缩略图：立即切换为该图正确底图并柔和渐显，绝不残留上一张图
      statusEl.hidden = true;
      imgEl.classList.remove('is-empty');
      imgEl.classList.toggle('is-preview', smallThumbSrc !== fullSrc);
      imgEl.src = smallThumbSrc;
      triggerFadeIn();
      if (smallThumbSrc === fullSrc) {
        fullApplied = true;
      }
    } else {
      // 页面尚未懒加载该图：立即清空上一张图的旧位图残影，展示加载态，随后先出小底图再无缝升级高清原图
      imgEl.classList.remove('is-entering', 'is-preview');
      imgEl.classList.add('is-empty');
      imgEl.src = TRANSPARENT_PIXEL;
      statusEl.textContent = '~: loading...';
      statusEl.hidden = false;

      if (smallThumbSrc && smallThumbSrc !== fullSrc) {
        const thumbLoader = new Image();
        thumbLoader.decoding = 'async';
        thumbLoader.onload = () => {
          if (seq !== loadSeq || fullApplied) return;
          statusEl.hidden = true;
          imgEl.classList.remove('is-empty');
          imgEl.classList.add('is-preview');
          imgEl.src = smallThumbSrc;
          triggerFadeIn();
        };
        thumbLoader.src = smallThumbSrc;
      }
    }

    if (!fullApplied && fullSrc) {
      const hiRes = new Image();
      hiRes.decoding = 'async';
      hiRes.onload = () => {
        if (seq !== loadSeq) return;
        const wasEmpty = imgEl.classList.contains('is-empty');
        fullApplied = true;
        statusEl.hidden = true;
        imgEl.classList.remove('is-empty', 'is-preview');
        imgEl.src = fullSrc;
        if (wasEmpty) {
          triggerFadeIn();
        }
      };
      hiRes.onerror = () => {
        if (seq !== loadSeq) return;
        if (imgEl.classList.contains('is-empty')) {
          statusEl.textContent = '~: load failed';
          statusEl.hidden = false;
        }
      };
      hiRes.src = fullSrc;
    }

    prefetchAdjacent(idx);
  };

  const openLightbox = (idx: number, trigger?: HTMLElement) => {
    lastTrigger = trigger || images[idx];
    showIndex(idx);
    overlay.inert = false;
    overlay.setAttribute('aria-hidden', 'false');
    overlay.classList.add('is-open');
    document.body.classList.add('lightbox-open');
    void overlay.offsetWidth;
    closeBtn.focus();
  };

  const closeLightbox = () => {
    if (!overlay.classList.contains('is-open')) return;
    loadSeq += 1;
    if (prefetchTimer) clearTimeout(prefetchTimer);
    overlay.classList.remove('is-open');
    overlay.setAttribute('aria-hidden', 'true');
    overlay.inert = true;
    statusEl.hidden = true;
    setZoomed(false);
    document.body.classList.remove('lightbox-open');
    lastTrigger?.focus();
    currentIndex = -1;
  };

  main.addEventListener('click', (e) => {
    const target = (e.target as HTMLElement | null)?.closest<HTMLImageElement>('img[data-zoomable]');
    if (!target) return;
    const idx = Number(target.getAttribute('data-zoomable'));
    if (Number.isNaN(idx)) return;
    e.preventDefault();
    openLightbox(idx, target);
  });

  main.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const target = (e.target as HTMLElement | null)?.closest<HTMLImageElement>('img[data-zoomable]');
    if (!target) return;
    const idx = Number(target.getAttribute('data-zoomable'));
    if (Number.isNaN(idx)) return;
    e.preventDefault();
    openLightbox(idx, target);
  });

  closeBtn.addEventListener('click', closeLightbox);
  prevBtn.addEventListener('click', () => showIndex(currentIndex - 1));
  nextBtn.addEventListener('click', () => showIndex(currentIndex + 1));
  zoomBtn.addEventListener('click', () => setZoomed(!overlay.classList.contains('is-zoomed')));

  // 1:1 放大态支持拖拽平移画布
  stageEl.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || !overlay.classList.contains('is-zoomed')) return;
    isPointerDown = true;
    didDrag = false;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    startScrollLeft = stageEl.scrollLeft;
    startScrollTop = stageEl.scrollTop;
    overlay.classList.add('is-dragging');
  });

  window.addEventListener('mousemove', (e) => {
    if (!isPointerDown) return;
    const dx = e.clientX - dragStartX;
    const dy = e.clientY - dragStartY;
    if (Math.hypot(dx, dy) > 4) {
      didDrag = true;
    }
    stageEl.scrollLeft = startScrollLeft - dx;
    stageEl.scrollTop = startScrollTop - dy;
  });

  window.addEventListener('mouseup', stopDragging);
  stageEl.addEventListener('mouseleave', stopDragging);

  imgEl.addEventListener('click', (e) => {
    e.stopPropagation();
    if (didDrag) {
      didDrag = false;
      return;
    }
    if (imgEl.classList.contains('is-empty')) return;
    setZoomed(!overlay.classList.contains('is-zoomed'));
  });

  stageEl.addEventListener('click', (e) => {
    if (didDrag) {
      didDrag = false;
      return;
    }
    if (e.target === stageEl || e.target === statusEl) closeLightbox();
  });

  document.addEventListener('keydown', (e) => {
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
      const buttons = getFocusableButtons();
      if (buttons.length === 0) return;
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
      if (
        e.shiftKey &&
        (document.activeElement === first || !overlay.contains(document.activeElement))
      ) {
        e.preventDefault();
        last.focus();
      } else if (
        !e.shiftKey &&
        (document.activeElement === last || !overlay.contains(document.activeElement))
      ) {
        e.preventDefault();
        first.focus();
      }
    }
  });
}
