/**
 * search.js —— 客户端终端风格搜索。
 *
 * 按需加载 search.json（Astro 构建产物），
 * 在侧栏搜索框中输入时实时过滤并渲染结果。
 * 支持 Ctrl+K / / 聚焦、↑/↓ 切换结果、Enter 跳转、Esc 关闭。
 */
(function () {
  'use strict';

  var posts = [];
  var indexLoaded = false;
  var searchIndexPromise = null;
  var activeIndex = -1;
  var searchInput = document.getElementById('search-input');
  var searchResults = document.getElementById('search-results');
  var searchClear = document.getElementById('search-clear');

  if (!searchInput || !searchResults) return;

  function syncClearButton() {
    if (!searchClear) return;
    searchClear.hidden = searchInput.value.length === 0;
  }

  function syncExpanded(open) {
    searchInput.setAttribute('aria-expanded', String(Boolean(open)));
    if (!open) {
      searchInput.removeAttribute('aria-activedescendant');
    }
  }

  function hideResults() {
    searchResults.style.display = 'none';
    searchResults.innerHTML = '';
    activeIndex = -1;
    syncExpanded(false);
  }

  function getResultItems() {
    return Array.prototype.slice.call(searchResults.querySelectorAll('li[data-search-item]'));
  }

  function setActiveIndex(nextIndex) {
    var items = getResultItems();
    if (items.length === 0) {
      activeIndex = -1;
      searchInput.removeAttribute('aria-activedescendant');
      return;
    }
    if (nextIndex < 0) nextIndex = items.length - 1;
    if (nextIndex >= items.length) nextIndex = 0;
    activeIndex = nextIndex;

    items.forEach(function (item, idx) {
      var isActive = idx === activeIndex;
      item.classList.toggle('is-active', isActive);
      item.setAttribute('aria-selected', String(isActive));
      if (isActive) {
        if (item.id) searchInput.setAttribute('aria-activedescendant', item.id);
        if (item.scrollIntoView) item.scrollIntoView({ block: 'nearest' });
      }
    });
  }

  // 懒加载搜索索引（首次聚焦时触发）
  function loadSearchIndex() {
    if (searchIndexPromise) return searchIndexPromise;

    searchIndexPromise = fetch('/search.json')
      .then(function (response) {
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return response.json();
      })
      .then(function (data) {
        if (
          !Array.isArray(data) ||
          data.some(function (post) {
            return (
              !post ||
              typeof post.title !== 'string' ||
              typeof post.url !== 'string' ||
              (post.excerpt != null && typeof post.excerpt !== 'string') ||
              (post.date != null && typeof post.date !== 'string') ||
              (post.categories != null &&
                (!Array.isArray(post.categories) ||
                  post.categories.some(function (cat) {
                    return typeof cat !== 'string';
                  })))
            );
          })
        ) {
          throw new Error('搜索索引格式无效');
        }
        posts = data;
        indexLoaded = true;
      })
      .catch(function (err) {
        console.error('搜索索引加载失败:', err);
        searchIndexPromise = null;
        throw err;
      });

    return searchIndexPromise;
  }

  // HTML 转义
  function escapeHtml(str) {
    var div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML.replace(/"/g, '&quot;');
  }

  function highlightMatch(text, query) {
    var lower = text.toLowerCase();
    var idx = lower.indexOf(query);
    if (idx === -1) return escapeHtml(text);
    return (
      escapeHtml(text.slice(0, idx)) +
      '<mark class="search-mark">' +
      escapeHtml(text.slice(idx, idx + query.length)) +
      '</mark>' +
      escapeHtml(text.slice(idx + query.length))
    );
  }

  function buildExcerptSnippet(post, query) {
    if (post.excerpt) {
      var lowerExcerpt = post.excerpt.toLowerCase();
      var pos = lowerExcerpt.indexOf(query);
      if (pos !== -1) {
        var start = Math.max(0, pos - 14);
        var end = Math.min(post.excerpt.length, pos + query.length + 28);
        var prefix = start > 0 ? '…' : '';
        var suffix = end < post.excerpt.length ? '…' : '';
        return prefix + highlightMatch(post.excerpt.slice(start, end), query) + suffix;
      }
    }
    if (post.categories && post.categories.length) {
      var matchedCat = post.categories.find(function (cat) {
        return cat.toLowerCase().indexOf(query) !== -1;
      });
      if (matchedCat) {
        return '#' + highlightMatch(matchedCat, query);
      }
    }
    return '';
  }

  // 含中文/非 ASCII 字符时允许单字检索（如“狼”“龙”“魂”），纯 ASCII 维持至少 2 个字符
  function isQueryTooShort(query) {
    if (!query) return true;
    return /[^\x00-\x7f]/.test(query) ? query.length < 1 : query.length < 2;
  }

  // 按查询过滤并渲染结果
  function doSearch(query) {
    activeIndex = -1;
    searchResults.innerHTML = '';

    if (isQueryTooShort(query)) {
      hideResults();
      return;
    }

    var q = query.toLowerCase();
    var matches = posts.filter(function (post) {
      return (
        post.title.toLowerCase().indexOf(q) !== -1 ||
        (post.excerpt && post.excerpt.toLowerCase().indexOf(q) !== -1) ||
        (post.categories &&
          post.categories.some(function (cat) {
            return cat.toLowerCase().indexOf(q) !== -1;
          }))
      );
    });

    searchResults.style.display = 'block';
    syncExpanded(true);

    if (matches.length === 0) {
      searchResults.innerHTML =
        '<div class="search-results__meta">grep: 0 matches</div>' +
        '<div class="search-no-result">无匹配结果</div>';
      searchInput.removeAttribute('aria-activedescendant');
      return;
    }

    var shown = matches.slice(0, 20);
    var countText =
      matches.length > shown.length
        ? 'grep: ' + shown.length + '/' + matches.length + ' matches'
        : 'grep: ' + matches.length + ' ' + (matches.length === 1 ? 'match' : 'matches');

    var html = '<div class="search-results__meta">' + countText + '</div><ul>';
    shown.forEach(function (post, idx) {
      var isExternal = /^https?:\/\//i.test(post.url);
      var externalAttrs = isExternal ? ' target="_blank" rel="noopener noreferrer"' : '';
      var titleMatched = post.title.toLowerCase().indexOf(q) !== -1;
      var snippet = titleMatched ? '' : buildExcerptSnippet(post, q);

      html +=
        '<li id="search-option-' +
        idx +
        '" role="option" aria-selected="false" data-search-item="' +
        idx +
        '"><a href="' +
        escapeHtml(post.url) +
        '"' +
        externalAttrs +
        '><span class="search-result__title">' +
        highlightMatch(post.title, q) +
        '</span>';
      if (post.date) {
        html += ' <span class="search-date">[' + escapeHtml(post.date) + ']</span>';
      }
      if (snippet) {
        html += '<span class="search-snippet">' + snippet + '</span>';
      }
      html += '</a></li>';
    });
    html += '</ul>';
    searchResults.innerHTML = html;
    setActiveIndex(0);
  }

  // 防抖输入搜索（索引已加载时直接同步过滤，避免重复闪烁 loading 提示）
  function runSearch() {
    syncClearButton();
    var query = searchInput.value.trim();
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
      .then(function () {
        doSearch(searchInput.value.trim());
      })
      .catch(function () {
        if (isQueryTooShort(searchInput.value.trim())) return hideResults();
        searchResults.style.display = 'block';
        syncExpanded(true);
        searchResults.innerHTML =
          '<div class="search-results__meta">grep: error</div>' +
          '<div class="search-no-result" role="status">搜索加载失败，请重试。 <button type="button" data-search-retry>重试</button></div>';
      });
  }

  searchResults.addEventListener('click', function (e) {
    if (e.target.closest('[data-search-retry]')) runSearch();
  });

  searchResults.addEventListener('mousemove', function (e) {
    var item = e.target.closest('li[data-search-item]');
    if (!item) return;
    var idx = Number(item.getAttribute('data-search-item'));
    if (!Number.isNaN(idx) && idx !== activeIndex) {
      setActiveIndex(idx);
    }
  });

  if (searchClear) {
    searchClear.addEventListener('click', function () {
      searchInput.value = '';
      syncClearButton();
      hideResults();
      searchInput.focus();
    });
  }

  var timer;
  searchInput.addEventListener('input', function () {
    syncClearButton();
    clearTimeout(timer);
    timer = setTimeout(runSearch, 180);
  });

  // 输入框内键盘导航：↑/↓/Enter/Esc
  searchInput.addEventListener('keydown', function (e) {
    var items = getResultItems();
    var resultsOpen = searchResults.style.display === 'block' && items.length > 0;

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
      var targetItem = items[activeIndex >= 0 ? activeIndex : 0];
      var link = targetItem && targetItem.querySelector('a');
      if (link && link.href) {
        e.preventDefault();
        if (link.target === '_blank') {
          window.open(link.href, '_blank', 'noopener,noreferrer');
          hideResults();
          if (typeof window.setSidebarOpen === 'function') {
            window.setSidebarOpen(false, { skipFocus: true });
          }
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

  // 首次聚焦时预加载索引
  searchInput.addEventListener('focus', function () {
    loadSearchIndex().catch(function () {});
    if (!isQueryTooShort(searchInput.value.trim()) && searchResults.style.display !== 'block') {
      runSearch();
    }
  });

  // 点击外部关闭搜索结果
  document.addEventListener('click', function (e) {
    if (
      !searchInput.contains(e.target) &&
      !searchResults.contains(e.target) &&
      (!searchClear || !searchClear.contains(e.target))
    ) {
      searchResults.style.display = 'none';
      syncExpanded(false);
    }
  });

  // 快捷键：Ctrl+K / Cmd+K 或 / 聚焦搜索框（窄屏自动展开侧栏抽屉）
  document.addEventListener('keydown', function (e) {
    var isCmdK = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k';
    var isSlash = e.key === '/' && !isInputFocused();
    if (!isCmdK && !isSlash) return;
    if (document.querySelector('.page-wrapper.no-sidebar')) return;
    if (document.body.classList.contains('lightbox-open')) return;

    e.preventDefault();
    var sidebar = document.getElementById('sidebar');
    var isNarrow = window.matchMedia && window.matchMedia('(max-width: 1319px)').matches;
    if (isNarrow && sidebar && !sidebar.classList.contains('open')) {
      if (typeof window.setSidebarOpen === 'function') {
        window.setSidebarOpen(true, { skipFocus: true });
      } else {
        var toggle = document.querySelector('.sidebar-toggle');
        if (toggle) toggle.click();
      }
      requestAnimationFrame(function () {
        searchInput.focus();
        searchInput.select();
      });
    } else {
      searchInput.focus();
      searchInput.select();
    }
  });

  function isInputFocused() {
    var tag = document.activeElement ? document.activeElement.tagName : '';
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  }

  syncClearButton();
})();
