(function () {
  var banner = document.getElementById('shop-banner');
  var params = new URLSearchParams(window.location.search);
  if (banner && params.get('ordered')) {
    banner.textContent = 'Order confirmed — Matt will reach out shortly to coordinate pickup or shipping.';
    banner.className = 'shop-banner show ok';
  } else if (banner && params.get('canceled') === '1') {
    banner.textContent = 'Checkout canceled. The item is still available if you want to try again.';
    banner.className = 'shop-banner show cancel';
  }

  function money(cents) {
    return '$' + Math.round(Number(cents) / 100).toLocaleString('en-US');
  }

  function setSold(card, sold) {
    var pill = card.querySelector('[data-stock]');
    var btn = card.querySelector('.shop-buy');
    if (pill) {
      pill.textContent = sold ? 'Sold' : 'Only 1 available';
      pill.className = 'shop-pill ' + (sold ? 'sold' : 'avail');
    }
    if (btn) {
      btn.disabled = !!sold;
      btn.textContent = sold ? 'Sold' : 'Buy Now';
    }
    card.querySelectorAll('input[name^="fulfill-"]').forEach(function (input) {
      input.disabled = !!sold;
    });
  }

  fetch('/api/shop-items', { headers: { accept: 'application/json' } })
    .then(function (res) { return res.ok ? res.json() : null; })
    .then(function (data) {
      if (!data || !Array.isArray(data.items)) return;
      data.items.forEach(function (item) {
        var card = document.querySelector('[data-slug="' + item.slug + '"]');
        if (!card) return;
        setSold(card, !!item.sold);
        var now = card.querySelector('[data-price]');
        var msrp = card.querySelector('[data-msrp]');
        var save = card.querySelector('.shop-save');
        if (now && item.priceCents) now.textContent = money(item.priceCents);
        if (msrp && item.msrpCents) msrp.textContent = 'MSRP ' + money(item.msrpCents);
        if (save && item.msrpCents && item.priceCents) save.textContent = 'Save ' + money(item.msrpCents - item.priceCents);
      });
    })
    .catch(function () { /* static cards stay available */ });

  document.querySelectorAll('.shop-card').forEach(function (card) {
    var btn = card.querySelector('.shop-buy');
    var err = card.querySelector('.shop-error');
    if (!btn) return;
    btn.addEventListener('click', function () {
      if (btn.disabled) return;
      var slug = card.getAttribute('data-slug');
      var chosen = card.querySelector('input[name="fulfill-' + slug + '"]:checked');
      var fulfillment = chosen ? chosen.value : 'ship';
      if (err) err.textContent = '';
      btn.disabled = true;
      btn.textContent = 'Starting checkout…';
      fetch('/api/shop-checkout', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ slug: slug, fulfillment: fulfillment })
      })
        .then(function (res) { return res.json().then(function (body) { return { ok: res.ok, body: body }; }); })
        .then(function (result) {
          if (result.ok && result.body && result.body.url) {
            window.location.href = result.body.url;
            return;
          }
          btn.disabled = false;
          btn.textContent = 'Buy Now';
          if (err) err.textContent = (result.body && result.body.message) || 'Checkout could not start. Try again.';
          if (result.body && result.body.error === 'sold_out') setSold(card, true);
        })
        .catch(function () {
          btn.disabled = false;
          btn.textContent = 'Buy Now';
          if (err) err.textContent = 'Checkout could not start. Try again.';
        });
    });
  });
})();
