function initReadingProgress(): void {
  const progressBar = document.getElementById('reading-progress');
  if (!progressBar) return;

  let ticking = false;

  const update = () => {
    ticking = false;
    const scrollTop = window.scrollY || document.documentElement.scrollTop || 0;
    const docHeight = document.documentElement.scrollHeight - window.innerHeight;
    const ratio = docHeight > 0 ? Math.min(1, Math.max(0, scrollTop / docHeight)) : 0;
    progressBar.style.transform = `scaleX(${ratio.toFixed(4)})`;
  };

  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(update);
  };

  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
  update();
}

function copyText(text: string): Promise<void> {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    return navigator.clipboard.writeText(text);
  }
  return new Promise((resolve, reject) => {
    try {
      const ta = document.createElement('textarea');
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

function initCodeCopyButtons(): void {
  const blocks = document.querySelectorAll<HTMLPreElement>('.site-main pre:not(.git-log)');
  blocks.forEach((pre) => {
    const host =
      pre.parentElement && pre.parentElement.classList.contains('code-window')
        ? pre.parentElement
        : pre;
    if (host.querySelector('.code-copy-btn')) return;
    const codeEl = pre.querySelector('code');
    if (!codeEl) return;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'code-copy-btn';
    btn.setAttribute('aria-label', '复制代码');
    btn.textContent = '[copy]';

    let resetTimer: ReturnType<typeof setTimeout> | undefined;
    btn.addEventListener('click', () => {
      const text = codeEl.textContent || '';
      copyText(text)
        .then(() => {
          btn.textContent = '[copied]';
          btn.classList.add('is-copied');
          if (resetTimer) clearTimeout(resetTimer);
          resetTimer = setTimeout(() => {
            btn.textContent = '[copy]';
            btn.classList.remove('is-copied');
          }, 1800);
        })
        .catch(() => {
          btn.textContent = '[failed]';
          if (resetTimer) clearTimeout(resetTimer);
          resetTimer = setTimeout(() => {
            btn.textContent = '[copy]';
          }, 1500);
        });
    });

    host.appendChild(btn);
  });
}

export function initEnhance(): void {
  initReadingProgress();
  initCodeCopyButtons();
}
