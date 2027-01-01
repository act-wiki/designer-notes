import { setSidebarOpen } from './sidebar.ts';

interface SearchEntry {
  title: string;
  url: string;
  date?: string;
  categories?: string[];
  headings?: string[];
  excerpt?: string;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function tokenizeQuery(query: string): string[] {
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
}

// 含中文/非 ASCII 字符时允许单字检索，纯 ASCII 维持至少 2 个字符
function isQueryTooShort(query: string): boolean {
  const trimmed = query.trim();
  if (!trimmed) return true;
  return /[^\x00-\x7f]/.test(trimmed) ? trimmed.length < 1 : trimmed.length < 2;
}

function highlightMatches(text: string, tokens: string[]): string {
  if (tokens.length === 0) return escapeHtml(text);
  const uniqueTokens = Array.from(new Set(tokens)).sort((a, b) => b.length - a.length);
  const pattern = new RegExp(`(${uniqueTokens.map(escapeRegExp).join('|')})`, 'gi');
  let out = '';
  let lastIndex = 0;

  for (const match of text.matchAll(pattern)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      out += escapeHtml(text.slice(lastIndex, idx));
    }
    out += `<mark class="search-mark">${escapeHtml(match[0])}</mark>`;
    lastIndex = idx + match[0].length;
  }
  if (lastIndex < text.length) {
    out += escapeHtml(text.slice(lastIndex));
  }
  return out;
}

function isInputFocused(): boolean {
  const el = document.activeElement as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

function isValidSearchData(data: unknown): data is SearchEntry[] {
  if (!Array.isArray(data)) return false;
  return data.every((post) => {
    if (!post || typeof post !== 'object') return false;
    const item = post as Record<string, unknown>;
    if (typeof item.title !== 'string' || typeof item.url !== 'string') return false;
    if (item.excerpt != null && typeof item.excerpt !== 'string') return false;
    if (item.date != null && typeof item.date !== 'string') return false;
    if (
      item.categories != null &&
      (!Array.isArray(item.categories) || item.categories.some((c) => typeof c !== 'string'))
    ) {
      return false;
    }
    if (
      item.headings != null &&
      (!Array.isArray(item.headings) || item.headings.some((h) => typeof h !== 'string'))
    ) {
      return false;
    }
    return true;
  });
}

function scoreMatch(post: SearchEntry, tokens: string[]): number {
  const titleLower = post.title.toLowerCase();
  const headingsLower = (post.headings ?? []).map((h) => h.toLowerCase());
  const categoriesLower = (post.categories ?? []).map((c) => c.toLowerCase());
  const excerptLower = (post.excerpt ?? '').toLowerCase();

  let score = 0;
  for (const tok of tokens) {
    if (titleLower.includes(tok)) {
      score += 100;
    } else if (headingsLower.some((h) => h.includes(tok))) {
      score += 40;
    } else if (categoriesLower.some((c) => c.includes(tok))) {
      score += 20;
    } else if (excerptLower.includes(tok)) {
      score += 10;
    } else {
      return -1;
    }
  }
  return score;
}

function buildSnippet(post: SearchEntry, tokens: string[]): string {
  const titleLower = post.title.toLowerCase();
  const unmatchedTokens = tokens.filter((tok) => !titleLower.includes(tok));
  if (unmatchedTokens.length === 0) return '';

  if (post.headings && post.headings.length > 0) {
    const matchedHeading = post.headings.find((h) => {
      const hl = h.toLowerCase();
      return unmatchedTokens.some((tok) => hl.includes(tok));
    });
    if (matchedHeading) {
      return `§ ${highlightMatches(matchedHeading, tokens)}`;
    }
  }

  if (post.categories && post.categories.length > 0) {
    const matchedCat = post.categories.find((c) => {
      const cl = c.toLowerCase();
      return unmatchedTokens.some((tok) => cl.includes(tok));
    });
    if (matchedCat) {
      return `#${highlightMatches(matchedCat, tokens)}`;
    }
  }

  if (post.excerpt) {
    const lowerExcerpt = post.excerpt.toLowerCase();
    const firstPos = unmatchedTokens
      .map((tok) => lowerExcerpt.indexOf(tok))
      .filter((pos) => pos !== -1)
      .sort((a, b) => a - b)[0];
    if (firstPos !== undefined) {
      const start = Math.max(0, firstPos - 14);
      const end = Math.min(post.excerpt.length, firstPos + 42);
      const prefix = start > 0 ? '…' : '';
      const suffix = end < post.excerpt.length ? '…' : '';
      return prefix + highlightMatches(post.excerpt.slice(start, end), tokens) + suffix;
    }
  }

  return '';
}

export function initSearch(): void {
  const searchInput = document.getElementById('search-input') as HTMLInputElement | null;
  const searchResults = document.getElementById('search-results');
  const searchClear = document.getElementById('search-clear') as HTMLButtonElement | null;

  if (!searchInput || !searchResults) return;

  let posts: SearchEntry[] = [];
  let indexLoaded = false;
  let searchIndexPromise: Promise<void> | null = null;
  let activeIndex = -1;

  const syncClearButton = () => {
    if (searchClear) {
      searchClear.hidden = searchInput.value.length === 0;
    }
  };

  const syncExpanded = (open: boolean) => {
    searchInput.setAttribute('aria-expanded', String(open));
    if (!open) {
      searchInput.removeAttribute('aria-activedescendant');
    }
  };

  const hideResults = () => {
    searchResults.style.display = 'none';
    searchResults.innerHTML = '';
    activeIndex = -1;
    syncExpanded(false);
  };

  const getResultItems = (): HTMLLIElement[] =>
    Array.from(searchResults.querySelectorAll<HTMLLIElement>('li[data-search-item]'));

  const setActiveIndex = (nextIndex: number) => {
    const items = getResultItems();
    if (items.length === 0) {
      activeIndex = -1;
      searchInput.removeAttribute('aria-activedescendant');
      return;
    }
    let idx = nextIndex;
    if (idx < 0) idx = items.length - 1;
    if (idx >= items.length) idx = 0;
    activeIndex = idx;

    items.forEach((item, i) => {
      const isActive = i === activeIndex;
      item.classList.toggle('is-active', isActive);
      item.setAttribute('aria-selected', String(isActive));
      if (isActive) {
        if (item.id) searchInput.setAttribute('aria-activedescendant', item.id);
        item.scrollIntoView?.({ block: 'nearest' });
      }
    });
  };

  const loadSearchIndex = (): Promise<void> => {
    if (searchIndexPromise) return searchIndexPromise;

    searchIndexPromise = fetch('/search.json')
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
      .then((data: unknown) => {
        if (!isValidSearchData(data)) {
          throw new Error('搜索索引格式无效');
        }
        posts = data;
        indexLoaded = true;
      })
      .catch((err) => {
        console.error('搜索索引加载失败:', err);
        searchIndexPromise = null;
        throw err;
      });

    return searchIndexPromise;
  };

  const doSearch = (query: string) => {
    activeIndex = -1;
    searchResults.innerHTML = '';

    if (isQueryTooShort(query)) {
      hideResults();
      return;
    }

    const tokens = tokenizeQuery(query);
    const ranked = posts
      .map((post) => ({ post, score: scoreMatch(post, tokens) }))
      .filter((item) => item.score >= 0)
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return (b.post.date ?? '').localeCompare(a.post.date ?? '');
      });

    searchResults.style.display = 'block';
    syncExpanded(true);

    if (ranked.length === 0) {
      searchResults.innerHTML =
        '<div class="search-results__meta">grep: 0 matches</div>' +
        '<div class="search-no-result">无匹配结果</div>';
      searchInput.removeAttribute('aria-activedescendant');
      return;
    }

    const shown = ranked.slice(0, 20);
    const countText =
      ranked.length > shown.length
        ? `grep: ${shown.length}/${ranked.length} matches`
        : `grep: ${ranked.length} ${ranked.length === 1 ? 'match' : 'matches'}`;

    let html = `<div class="search-results__meta">${countText}</div><ul>`;
    shown.forEach(({ post }, idx) => {
      const isExternal = /^https?:\/\//i.test(post.url);
      const externalAttrs = isExternal ? ' target="_blank" rel="noopener noreferrer"' : '';
      const snippet = buildSnippet(post, tokens);

      html +=
        `<li id="search-option-${idx}" role="option" aria-selected="false" data-search-item="${idx}">` +
        `<a href="${escapeHtml(post.url)}"${externalAttrs}>` +
        `<span class="search-result__title">${highlightMatches(post.title, tokens)}</span>`;
      if (post.date) {
        html += ` <span class="search-date">[${escapeHtml(post.date)}]</span>`;
      }
      if (snippet) {
        html += `<span class="search-snippet">${snippet}</span>`;
      }
      html += '</a></li>';
    });
    html += '</ul>';
    searchResults.innerHTML = html;
    setActiveIndex(0);
  };

  const runSearch = () => {
    syncClearButton();
    const query = searchInput.value.trim();
    if (isQueryTooShort(query)) {
      hideResults();
      return;
    }
    if (indexLoaded) {
      doSearch(query);
      return;
    }
    searchResults.style.display = 'block';
    syncExpanded(true);
    searchResults.innerHTML =
      '<div class="search-results__meta">~: loading index...</div>' +
      '<div class="search-no-result" role="status">正在加载…</div>';
    loadSearchIndex()
      .then(() => {
        doSearch(searchInput.value.trim());
      })
      .catch(() => {
        if (isQueryTooShort(searchInput.value.trim())) {
          hideResults();
          return;
        }
        searchResults.style.display = 'block';
        syncExpanded(true);
        searchResults.innerHTML =
          '<div class="search-results__meta">grep: error</div>' +
          '<div class="search-no-result" role="status">搜索加载失败，请重试。 <button type="button" data-search-retry>重试</button></div>';
      });
  };

  searchResults.addEventListener('click', (e) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-search-retry]')) runSearch();
  });

  searchResults.addEventListener('mousemove', (e) => {
    const target = e.target as HTMLElement | null;
    const item = target?.closest('li[data-search-item]');
    if (!item) return;
    const idx = Number(item.getAttribute('data-search-item'));
    if (!Number.isNaN(idx) && idx !== activeIndex) {
      setActiveIndex(idx);
    }
  });

  searchClear?.addEventListener('click', () => {
    searchInput.value = '';
    syncClearButton();
    hideResults();
    searchInput.focus();
  });

  let timer: ReturnType<typeof setTimeout> | undefined;
  searchInput.addEventListener('input', () => {
    syncClearButton();
    if (timer) clearTimeout(timer);
    timer = setTimeout(runSearch, 180);
  });

  searchInput.addEventListener('keydown', (e) => {
    const items = getResultItems();
    const resultsOpen = searchResults.style.display === 'block' && items.length > 0;

    if (e.key === 'ArrowDown' && resultsOpen) {
      e.preventDefault();
      setActiveIndex(activeIndex + 1);
      return;
    }
    if (e.key === 'ArrowUp' && resultsOpen) {
      e.preventDefault();
      setActiveIndex(activeIndex - 1);
      return;
    }
    if (e.key === 'Enter' && resultsOpen) {
      const targetItem = items[activeIndex >= 0 ? activeIndex : 0];
      const link = targetItem?.querySelector<HTMLAnchorElement>('a');
      if (link?.href) {
        e.preventDefault();
        if (link.target === '_blank') {
          window.open(link.href, '_blank', 'noopener,noreferrer');
          hideResults();
          setSidebarOpen(false, { skipFocus: true });
        } else {
          window.location.href = link.href;
        }
      }
      return;
    }
    if (e.key === 'Escape') {
      if (searchResults.style.display === 'block' || searchInput.value.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        hideResults();
        searchInput.value = '';
        syncClearButton();
      } else {
        searchInput.blur();
      }
    }
  });

  searchInput.addEventListener('focus', () => {
    loadSearchIndex().catch(() => {});
    if (!isQueryTooShort(searchInput.value.trim()) && searchResults.style.display !== 'block') {
      runSearch();
    }
  });

  document.addEventListener('click', (e) => {
    const target = e.target as Node | null;
    if (
      target &&
      !searchInput.contains(target) &&
      !searchResults.contains(target) &&
      (!searchClear || !searchClear.contains(target))
    ) {
      searchResults.style.display = 'none';
      syncExpanded(false);
    }
  });

  document.addEventListener('keydown', (e) => {
    const isCmdK = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k';
    const isSlash = e.key === '/' && !isInputFocused();
    if (!isCmdK && !isSlash) return;
    if (document.querySelector('.page-wrapper.no-sidebar')) return;
    if (document.body.classList.contains('lightbox-open')) return;

    e.preventDefault();
    const sidebar = document.getElementById('sidebar');
    const isNarrow = window.matchMedia('(max-width: 1319px)').matches;
    if (isNarrow && sidebar && !sidebar.classList.contains('open')) {
      setSidebarOpen(true, { skipFocus: true });
      requestAnimationFrame(() => {
        searchInput.focus();
        searchInput.select();
      });
    } else {
      searchInput.focus();
      searchInput.select();
    }
  });

  syncClearButton();
}
