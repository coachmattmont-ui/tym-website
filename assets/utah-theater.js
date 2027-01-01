/* Utah home theater room form. Posts to the same-origin lead function. */
(function () {
  var LEAD_URL = '/api/site-lead';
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
    return {
      url: LEAD_URL,
      body: {
        form: 'utah-theater',
        name: answers.name,
        email: answers.email,
        phone: answers.phone,
        city: answers.city,
        notes: answers.notes || '',
        photos: answers.photos || '',
        wired: answers.wired || '',
        ready: answers.ready || '',
        gear: answers.gear || '',
        when: answers.when || '',
        website: answers.website || ''
      },
      details: detailsFrom(answers)
    };
  }

  window.TymUtahTheater = {
    leadUrl: LEAD_URL,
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
    var website = form.querySelector('input[name="website"]');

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
      photos: photoNames(form),
      website: website ? website.value : ''
    });

    try {
      var res = await fetch(submission.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(submission.body)
      });
      if (!res.ok) throw new Error('lead failed');
    } catch (err) {
      btn.disabled = false;
      btn.textContent = 'Tell us about your room';
      showError('The request did not go through. Try again in a moment.');
      return;
    }

    if (typeof fbq === 'function') {
      try { fbq('track', 'Lead', { content_name: SOURCE }); } catch (e) {}
    }
    if (!submission.body.website) {
      try { if (typeof window.tymTrackLead === 'function') window.tymTrackLead('utah_home_theater'); } catch (trackingError) {}
    }

    form.querySelector('.form-fields').hidden = true;
    var success = document.getElementById('form-success');
    if (success) success.hidden = false;
  });
})();
