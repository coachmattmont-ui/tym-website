(function () {
  var search = document.getElementById('learn-search');
  var pills = document.querySelectorAll('.learn-filters [data-category]');
  var sideButtons = document.querySelectorAll('.learn-side [data-category]');
  var cards = document.querySelectorAll('[data-learn-card]');
  var featured = document.querySelector('.feat-card');
  var featSection = document.querySelector('.learn-feat');
  var grid = document.getElementById('learn-grid');
  var heading = document.getElementById('all-h');
  var empty = document.getElementById('learn-empty');
  var count = document.getElementById('learn-count');
  var resetButtons = document.querySelectorAll('[data-learn-reset]');
  var jumps = document.querySelectorAll('.learn-jump a');

  if (!search || !grid || !cards.length) return;

  var category = 'All';

  function allGuides() {
    var list = Array.prototype.slice.call(cards);
    if (featured) list.unshift(featured);
    return list;
  }

  function refreshTopicCounts() {
    var totals = { All: 0 };
    allGuides().forEach(function (el) {
      totals.All += 1;
      categoriesOf(el).forEach(function (name) {
        totals[name] = (totals[name] || 0) + 1;
      });
    });
    sideButtons.forEach(function (btn) {
      var name = btn.getAttribute('data-category');
      var badge = btn.querySelector('span');
      if (badge) badge.textContent = String(totals[name] || 0);
    });
  }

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

  function apply() {
    var query = (search.value || '').trim().toLowerCase();
    var shown = 0;
    var gridShown = 0;
    var visibleHrefs = {};

    cards.forEach(function (card) {
      var ok = matches(card, query);
      card.hidden = !ok;
      if (ok) {
        shown += 1;
        gridShown += 1;
        visibleHrefs[card.getAttribute('href')] = true;
      }
    });

    var featMatch = false;
    if (featured) {
      featMatch = matches(featured, query);
      featured.hidden = !featMatch;
      if (featSection) featSection.hidden = !featMatch;
      if (featMatch) {
        shown += 1;
        visibleHrefs[featured.getAttribute('href')] = true;
      }
    }

    jumps.forEach(function (link) {
      var href = link.getAttribute('href');
      var item = link.closest('li');
      if (item) item.hidden = !visibleHrefs[href];
    });

    grid.setAttribute('data-visible', String(gridShown));
    grid.hidden = gridShown === 0;
    if (heading) {
      heading.hidden = gridShown === 0;
      if (query) heading.textContent = 'Search results';
      else if (category !== 'All') heading.textContent = category;
      else heading.textContent = 'All guides';
    }

    var filtering = category !== 'All' || query.length > 0;
    if (count) {
      if (shown === 0) count.textContent = 'No matching guides';
      else if (shown === 1) count.textContent = filtering ? '1 matching guide' : '1 guide';
      else count.textContent = filtering ? shown + ' matching guides' : shown + ' guides';
    }

    if (empty) {
      empty.hidden = shown !== 0;
      empty.classList.toggle('show', shown === 0);
    }

    setPressed(pills, category);
    setPressed(sideButtons, category);
  }

  function setCategory(next) {
    category = next || 'All';
    apply();
  }

  function reset() {
    category = 'All';
    search.value = '';
    apply();
    search.focus();
  }

  pills.forEach(function (btn) {
    btn.addEventListener('click', function () {
      setCategory(btn.getAttribute('data-category'));
    });
  });
  sideButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      setCategory(btn.getAttribute('data-category'));
    });
  });
  search.addEventListener('input', apply);
  search.addEventListener('search', apply);
  if (search.form) {
    search.form.addEventListener('submit', function (event) {
      event.preventDefault();
      apply();
    });
  }
  resetButtons.forEach(function (btn) {
    btn.addEventListener('click', reset);
  });

  var params = new URLSearchParams(window.location.search);
  if (params.get('q')) search.value = params.get('q');

  refreshTopicCounts();
  apply();
})();
