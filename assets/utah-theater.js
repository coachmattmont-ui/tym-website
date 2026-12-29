/* Utah home theater room form. Posts to the same Kit warm-up form as /theater-quote/. */
(function () {
  var KIT_FORM_WARMUP = '9802227';
  var SOURCE = 'Utah Home Theater Installation';
  var WIRED = { yes: 'Yes', partly: 'Partly', no: 'Not yet', unsure: 'Not sure' };
  var READY = { yes: 'Yes', building: 'Still being built', planning: 'Just planning' };
  var GEAR = { none: 'Need help picking', some: 'Some of it', all: 'All of it' };
  var WHEN = { asap: 'As soon as we can', '30': 'Within 30 days', later: 'Later' };

  function isPlausiblePhone(value) {
    var raw = String(value || '').trim();
    if (!raw || /[a-z]/i.test(raw)) return false;
    var digits = raw.replace(/\D/g, '');
    return digits.length >= 10 && digits.length <= 15;
  }

  function checked(form, name) {
    var input = form.querySelector('input[name="' + name + '"]:checked');
    return input ? input.value : '';
  }

  function photoNames(form) {
    var input = form.querySelector('input[name="photos"]');
    if (!input || !input.files || !input.files.length) return '';
    return Array.prototype.map.call(input.files, function (file) { return file.name; }).join(', ');
  }

  function detailsFrom(answers) {
    var lines = [
      'Utah home theater installation',
      answers.city ? 'City/ZIP: ' + answers.city : '',
      answers.wired ? 'Wired: ' + (WIRED[answers.wired] || answers.wired) : '',
      answers.ready ? 'Room ready: ' + (READY[answers.ready] || answers.ready) : '',
      answers.gear ? 'Equipment: ' + (GEAR[answers.gear] || answers.gear) : '',
      answers.when ? 'Timing: ' + (WHEN[answers.when] || answers.when) : '',
      answers.photos ? 'Photos selected: ' + answers.photos : '',
      answers.notes ? 'Notes: ' + answers.notes : ''
    ];
    return lines.filter(Boolean).join(' | ').slice(0, 500);
  }

  function buildSubmission(answers) {
    var body = new URLSearchParams({
      email_address: answers.email,
      'fields[first_name]': answers.name,
      'fields[phone]': answers.phone,
      'fields[zip]': answers.city,
      'fields[quote_details]': detailsFrom(answers),
      'fields[note]': answers.notes || '',
      'fields[source]': SOURCE
    }).toString();
    return {
      kitFormId: KIT_FORM_WARMUP,
      url: 'https://app.kit.com/forms/' + KIT_FORM_WARMUP + '/subscriptions',
      body: body
    };
  }

  window.TymUtahTheater = {
    kitFormId: KIT_FORM_WARMUP,
    source: SOURCE,
    isPlausiblePhone: isPlausiblePhone,
    buildSubmission: buildSubmission,
    detailsFrom: detailsFrom
  };

  var form = document.getElementById('utah-theater-form');
  if (!form) return;

  var photoInput = form.querySelector('input[name="photos"]');
  var photoLabel = document.getElementById('photo-label');
  if (photoInput && photoLabel) {
    photoInput.addEventListener('change', function () {
      var names = photoNames(form);
      photoLabel.textContent = names ? names : 'Add photos';
    });
  }

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    var btn = document.getElementById('utah-submit');
    var error = document.getElementById('form-error');
    var name = form.querySelector('input[name="name"]').value.trim();
    var phone = form.querySelector('input[name="phone"]').value.trim();
    var email = form.querySelector('input[name="email"]').value.trim();
    var city = form.querySelector('input[name="city"]').value.trim();
    var notes = form.querySelector('textarea[name="notes"]').value.trim();

    function showError(message) {
      if (error) {
        error.hidden = false;
        error.textContent = message;
      }
    }

    if (error) {
      error.hidden = true;
      error.textContent = '';
    }
    if (!name || !email || !phone || !city) {
      showError('Please add your name, phone, email, and city or ZIP.');
      return;
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      showError('Enter a valid email.');
      return;
    }
    if (!isPlausiblePhone(phone)) {
      showError('Enter a phone number with at least 10 digits.');
      return;
    }

    btn.disabled = true;
    btn.textContent = 'Sending…';

    var submission = buildSubmission({
      name: name,
      phone: phone,
      email: email,
      city: city,
      notes: notes,
      wired: checked(form, 'wired'),
      ready: checked(form, 'ready'),
      gear: checked(form, 'gear'),
      when: checked(form, 'when'),
      photos: photoNames(form)
    });

    try {
      await fetch(submission.url, {
        method: 'POST',
        mode: 'no-cors',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: submission.body
      });
    } catch (err) {
      btn.disabled = false;
      btn.textContent = 'Tell us about your room';
      showError('The request did not go through. Try again in a moment.');
      return;
    }

    if (typeof fbq === 'function') {
      try { fbq('track', 'Lead', { content_name: SOURCE }); } catch (e) {}
    }
    if (typeof gtag === 'function') {
      try { gtag('event', 'generate_lead', { event_category: 'utah_home_theater' }); } catch (e) {}
    }

    form.querySelector('.form-fields').hidden = true;
    var success = document.getElementById('form-success');
    if (success) success.hidden = false;
  });
})();
