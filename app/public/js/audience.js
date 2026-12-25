(function () {
  'use strict';

  var doc = document;
  var body = doc.body;
  var script = doc.currentScript;
  var cfg = {
    searchIndex: (script && script.dataset && script.dataset.searchIndex) || "/search.xml"
  };

  var layer = doc.getElementById('search-layer');
  var panel = layer ? layer.querySelector('.search-panel') : null;
  var container = doc.querySelector('.container');
  var input = doc.getElementById('search-input');
  var statusEl = doc.getElementById('search-status');
  var resultsEl = doc.getElementById('search-results');
  var searchClose = doc.getElementById('search-close');
  var triggers = Array.prototype.slice.call(doc.querySelectorAll('[data-search-open]'));
  var indexCache = null;
  var indexLoading = false;
  var activeIndex = -1;
  var lastTrigger = null;
  var debounceTimer = null;

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function cleanText(html) {
    return String(html || '')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]*>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
  }

  function loadIndex() {
    if (indexCache || indexLoading) return;
    indexLoading = true;
    statusEl.textContent = '正在载入索引…';
    fetch(cfg.searchIndex || '/search.xml', { credentials: 'same-origin' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.text();
      })
      .then(function (xml) {
        var parsed = new DOMParser().parseFromString(xml, 'application/xml');
        var entries = Array.prototype.slice.call(parsed.querySelectorAll('entry'));
        indexCache = entries.map(function (entry) {
          var title = entry.querySelector('title');
          var url = entry.querySelector('url');
          var content = entry.querySelector('content');
          return {
            title: (title ? title.textContent : '').trim(),
            url: (url ? url.textContent : '').trim(),
            text: cleanText(content ? content.textContent : '')
          };
        }).filter(function (item) { return item.title && item.url; });
        statusEl.textContent = '共 ' + indexCache.length + ' 篇档案';
        render(input.value.trim().toLowerCase());
      })
      .catch(function () {
        statusEl.textContent = '索引载入失败，请刷新后重试';
      })
      .then(function () { indexLoading = false; });
  }

  function snippet(text, terms) {
    if (!text) return '';
    var lower = text.toLowerCase();
    var at = -1;
    for (var i = 0; i < terms.length; i++) {
      var pos = lower.indexOf(terms[i]);
      if (pos >= 0 && (at < 0 || pos < at)) at = pos;
    }
    var start = at > 46 ? at - 46 : 0;
    var end = start + 118;
    var out = text.slice(start, end);
    if (start > 0) out = '…' + out;
    if (end < text.length) out = out + '…';
    return out;
  }

  function highlight(text, terms) {
    var safe = escapeHtml(text);
    terms.forEach(function (term) {
      if (!term) return;
      var escaped = escapeHtml(term).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (!escaped) return;
      safe = safe.replace(new RegExp(escaped, 'gi'), function (m) { return '<mark>' + m + '</mark>'; });
    });
    return safe;
  }

  function render(query) {
    if (!resultsEl || !statusEl) return;
    var terms = query ? query.split(/\s+/).filter(Boolean) : [];
    var source = indexCache || [];
    var matches = [];

    if (!terms.length) {
      matches = source.slice(0, 8).map(function (item) { return { item: item, score: 0, terms: [] }; });
      statusEl.textContent = '共 ' + source.length + ' 篇档案，输入关键词可精确检索';
    } else {
      source.forEach(function (item) {
        var hay = (item.title + ' ' + item.text).toLowerCase();
        var score = 0;
        var ok = true;
        for (var i = 0; i < terms.length; i++) {
          var t = terms[i];
          if (hay.indexOf(t) < 0) { ok = false; break; }
          score += item.title.toLowerCase().indexOf(t) >= 0 ? 60 : 0;
          var hits = hay.split(t).length - 1;
          score += Math.min(hits, 12) * 2;
        }
        if (ok) matches.push({ item: item, score: score, terms: terms });
      });
      matches.sort(function (a, b) { return b.score - a.score; });
      matches = matches.slice(0, 20);
      statusEl.textContent = matches.length ? '找到 ' + matches.length + ' 条结果' : '没有匹配的结果';
    }

    activeIndex = matches.length ? 0 : -1;
    resultsEl.innerHTML = matches.map(function (m, i) {
      var t = m.item;
      return '<li><a href="' + escapeHtml(t.url) + '" data-index="' + i + '"' + (i === 0 ? ' class="is-active"' : '') + '>' +
        '<span class="sr-no">' + ('0' + (i + 1)).slice(-2) + '</span>' +
        '<span><b>' + highlight(t.title, m.terms) + '</b>' +
        (t.text ? '<p>' + highlight(snippet(t.text, m.terms), m.terms) + '</p>' : '') +
        '</span><span class="sr-open">打开 →</span></a></li>';
    }).join('');
  }

  function setActive(index) {
    var links = resultsEl ? Array.prototype.slice.call(resultsEl.querySelectorAll('a')) : [];
    if (!links.length) return;
    activeIndex = (index + links.length) % links.length;
    links.forEach(function (link, i) { link.classList.toggle('is-active', i === activeIndex); });
    links[activeIndex].scrollIntoView({ block: 'nearest' });
  }

  function focusables() {
    if (!panel) return [];
    return Array.prototype.slice.call(panel.querySelectorAll('button, a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])'))
      .filter(function (el) { return el.offsetParent !== null; });
  }

  function openSearch(trigger) {
    if (!layer || !input) return;
    lastTrigger = trigger || null;
    layer.hidden = false;
    body.classList.add('search-open');
    if (container) container.setAttribute('inert', '');
    triggers.forEach(function (btn) { btn.setAttribute('aria-expanded', btn === trigger ? 'true' : 'false'); });
    input.value = '';
    if (resultsEl) resultsEl.innerHTML = '';
    if (indexCache) render('');
    loadIndex();
    window.setTimeout(function () { input.focus(); }, 20);
  }

  function closeSearch() {
    if (!layer || layer.hidden) return;
    layer.hidden = true;
    body.classList.remove('search-open');
    if (container) container.removeAttribute('inert');
    triggers.forEach(function (btn) { btn.setAttribute('aria-expanded', 'false'); });
    var target = lastTrigger || triggers[0];
    if (target && typeof target.focus === 'function') target.focus();
  }

  triggers.forEach(function (btn) {
    btn.addEventListener('click', function () { openSearch(btn); });
  });
  if (searchClose) searchClose.addEventListener('click', closeSearch);
  if (layer) {
    layer.addEventListener('click', function (e) {
      if (e.target === layer) closeSearch();
    });
    layer.addEventListener('keydown', function (e) {
      if (e.key !== 'Tab') return;
      var items = focusables();
      if (!items.length) return;
      var first = items[0];
      var last = items[items.length - 1];
      if (e.shiftKey && (doc.activeElement === first || !panel.contains(doc.activeElement))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && doc.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    });
  }
  if (input) {
    input.addEventListener('input', function () {
      var q = input.value.trim().toLowerCase();
      window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(function () {
        if (indexCache) render(q); else statusEl.textContent = '正在载入索引…';
      }, 110);
    });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setActive(activeIndex + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(activeIndex - 1); }
      else if (e.key === 'Enter') {
        var links = resultsEl ? resultsEl.querySelectorAll('a') : [];
        if (links[activeIndex]) { e.preventDefault(); window.location.href = links[activeIndex].getAttribute('href'); }
      }
    });
  }
  if (resultsEl) {
    resultsEl.addEventListener('mouseover', function (e) {
      var link = e.target.closest ? e.target.closest('a') : null;
      if (!link) return;
      var i = parseInt(link.getAttribute('data-index'), 10);
      if (!isNaN(i) && i !== activeIndex) setActive(i);
    });
  }

  doc.addEventListener('keydown', function (e) {
    var tag = (e.target && e.target.tagName || '').toLowerCase();
    var typing = tag === 'input' || tag === 'textarea' || (e.target && e.target.isContentEditable);
    if (e.key === 'Escape' && layer && !layer.hidden) {
      e.preventDefault();
      closeSearch();
      return;
    }
    if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      openSearch(null);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && !e.altKey) {
      e.preventDefault();
      if (layer && !layer.hidden) input.focus();
      else openSearch(null);
    }
  });
})();
