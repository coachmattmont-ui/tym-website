(function () {
  var search = document.getElementById('learn-search');
  var searchForm = document.getElementById('learn-search-form');
  var searchToggle = document.getElementById('learn-search-toggle');
  var searchClose = document.getElementById('learn-search-close');
  var controls = document.getElementById('learn-controls');
  var pills = document.querySelectorAll('.learn-filters [data-category]');
  var cards = document.querySelectorAll('[data-learn-card]');
  var featured = document.querySelector('.feat-card');
  var featSection = document.querySelector('.learn-feat');
  var grid = document.getElementById('learn-grid');
  var heading = document.getElementById('all-h');
  var empty = document.getElementById('learn-empty');
  var count = document.getElementById('learn-count');
  var resetButtons = document.querySelectorAll('[data-learn-reset]');

  if (!search || !grid || !cards.length) return;

  var category = 'All';
  var total = cards.length + (featured ? 1 : 0);

  function categoriesOf(el) {
    return (el.getAttribute('data-category') || '')
      .split('|')
      .map(function (part) { return part.trim(); })
      .filter(Boolean);
  }

  function haystack(el) {
    return [
      el.getAttribute('data-keywords') || '',
      el.getAttribute('data-category') || '',
      el.textContent || ''
    ].join(' ').toLowerCase();
  }

  function matches(el, query) {
    var cats = categoriesOf(el);
    var catOk = category === 'All' || cats.indexOf(category) !== -1;
    if (!catOk) return false;
    if (!query) return true;
    return haystack(el).indexOf(query) !== -1;
  }

  function setPressed(nodes, value) {
    nodes.forEach(function (btn) {
      btn.setAttribute('aria-pressed', btn.getAttribute('data-category') === value ? 'true' : 'false');
    });
  }

  function setSearchOpen(open, focusInput) {
    if (!searchForm) return;
    searchForm.classList.toggle('is-open', open);
    if (controls) controls.classList.toggle('is-search-open', open);
    if (searchToggle) searchToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    search.tabIndex = open ? 0 : -1;
    search.setAttribute('aria-hidden', open ? 'false' : 'true');
    if (open && focusInput) search.focus();
  }

  function openSearch() {
    setSearchOpen(true, true);
  }

  function closeSearch(clear) {
    if (clear) search.value = '';
    setSearchOpen(false, false);
    apply();
    if (searchToggle) searchToggle.focus();
  }

  function apply() {
    var query = (search.value || '').trim().toLowerCase();
    var shown = 0;
    var gridShown = 0;

    cards.forEach(function (card) {
      var ok = matches(card, query);
      card.hidden = !ok;
      if (ok) {
        shown += 1;
        gridShown += 1;
      }
    });

    var featMatch = false;
    if (featured) {
      featMatch = matches(featured, query);
      featured.hidden = !featMatch;
      if (featSection) featSection.hidden = !featMatch;
      if (featMatch) shown += 1;
    }

    grid.setAttribute('data-visible', String(gridShown));
    grid.hidden = gridShown === 0;
    if (heading) {
      heading.hidden = gridShown === 0;
      if (query) heading.textContent = 'Search results';
      else if (category !== 'All') heading.textContent = category;
      else heading.textContent = 'All Posts';
    }

    if (count) {
      if (shown === 0) count.textContent = 'No matching posts';
      else count.textContent = 'Showing ' + shown + ' of ' + total + ' posts';
    }

    if (empty) {
      empty.hidden = shown !== 0;
      empty.classList.toggle('show', shown === 0);
    }

    setPressed(pills, category);
  }

  function setCategory(next) {
    category = next || 'All';
    apply();
  }

  function reset() {
    category = 'All';
    search.value = '';
    apply();
    closeSearch(false);
  }

  pills.forEach(function (btn) {
    btn.addEventListener('click', function () {
      setCategory(btn.getAttribute('data-category'));
    });
  });
  search.addEventListener('input', apply);
  search.addEventListener('search', apply);
  if (searchForm) {
    searchForm.addEventListener('submit', function (event) {
      event.preventDefault();
      apply();
    });
    searchForm.addEventListener('focusout', function (event) {
      if (!searchForm.classList.contains('is-open')) return;
      var next = event.relatedTarget;
      if (next && searchForm.contains(next)) return;
      if ((search.value || '').trim()) return;
      setSearchOpen(false, false);
    });
  }
  if (searchToggle) searchToggle.addEventListener('click', openSearch);
  if (searchClose) {
    searchClose.addEventListener('click', function () {
      closeSearch(true);
    });
  }
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && searchForm && searchForm.classList.contains('is-open')) {
      event.preventDefault();
      closeSearch(true);
    }
  });
  resetButtons.forEach(function (btn) {
    btn.addEventListener('click', reset);
  });

  var params = new URLSearchParams(window.location.search);
  if (params.get('q')) {
    search.value = params.get('q');
    setSearchOpen(true, false);
  }

  search.tabIndex = searchForm && searchForm.classList.contains('is-open') ? 0 : -1;
  apply();
})();
