(function () {
  'use strict';

  var key = 'crop-business-profile-v1';
  var setupKey = 'crop-onboarding-settings-v2';

  function read(key) {
    try { return JSON.parse(localStorage.getItem(key)) || {}; }
    catch (_) { return {}; }
  }

  function getProfile() {
    var saved = read(key);
    var setup = read(setupKey);
    return {
      name: saved.name || setup['ob-company'] || '',
      address: saved.address ?? setup['ob-address'] ?? '',
      phone: saved.phone ?? setup['ob-phone'] ?? '',
      logo: saved.logo || ''
    };
  }

  function saveProfile(profile) {
    localStorage.setItem(key, JSON.stringify(profile));
  }

  async function readLogo(file) {
    if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > 2 * 1024 * 1024) {
      throw new Error('Choose a PNG or JPG image up to 2 MB.');
    }

    // Keep the logo small enough to store with the profile and embed in print.
    var url = URL.createObjectURL(file);
    try {
      var image = new Image();
      image.src = url;
      await image.decode();
      var scale = Math.min(1, 512 / Math.max(image.naturalWidth, image.naturalHeight));
      var canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL(file.type, 0.88);
    } catch (_) {
      throw new Error('This image could not be read. Choose a valid PNG or JPG.');
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  window.cropBusinessProfile = { get: getProfile, save: saveProfile, readLogo: readLogo };

  var panel = document.querySelector('#view-settings [data-panel="branding"]');
  if (!panel) return;
  panel.innerHTML = `
    <form id="crop-business-profile" class="crop-profile-form">
      <div class="sys-panel-head">
        <div><h2>Business Profile</h2><p>These details appear on your downloaded invoices.</p></div>
        <button class="sys-save-btn" type="submit">Save Profile</button>
      </div>
      <div class="crop-profile-logo">
        <img width="72" height="72" alt="Business logo preview" hidden>
        <div>
          <label for="crop-profile-logo">Business Logo</label>
          <input type="file" id="crop-profile-logo" accept="image/png,image/jpeg">
          <small>PNG or JPG, up to 2 MB</small>
          <button class="ci-link" type="button" data-remove-logo hidden>Remove logo</button>
        </div>
      </div>
      <div class="gis-grid-2">
        <div class="gis-field"><label for="crop-profile-name">Business Name</label><input id="crop-profile-name" name="name" autocomplete="organization" required maxlength="120"></div>
        <div class="gis-field"><label for="crop-profile-phone">Business Phone</label><input id="crop-profile-phone" name="phone" type="tel" autocomplete="tel" maxlength="48"></div>
      </div>
      <div class="gis-field"><label for="crop-profile-address">Business Address</label><textarea id="crop-profile-address" name="address" rows="3" autocomplete="street-address" maxlength="400"></textarea></div>
      <p class="crop-profile-status" role="status"></p>
    </form>`;

  var form = panel.querySelector('form');
  var fileInput = form.querySelector('input[type=file]');
  var preview = form.querySelector('img');
  var remove = form.querySelector('[data-remove-logo]');
  var save = form.querySelector('[type=submit]');
  var status = form.querySelector('[role=status]');
  var logo = '';
  var logoRequest = 0;

  function showLogo(next) {
    logo = next;
    if (next) preview.src = next;
    else preview.removeAttribute('src');
    preview.hidden = remove.hidden = !next;
  }

  function populate() {
    var profile = getProfile();
    form.elements.name.value = profile.name || panel.closest('.view').querySelector('.dash-sidebar-head .name').textContent.trim();
    form.elements.address.value = profile.address;
    form.elements.phone.value = profile.phone;
    showLogo(profile.logo);
  }

  populate();
  window.addEventListener('crop-business-profile-ready', populate);
  fileInput.addEventListener('change', async function () {
    var file = fileInput.files[0];
    if (!file) return;
    var request = ++logoRequest;
    save.disabled = true;
    status.textContent = '';
    try {
      var next = await readLogo(file);
      if (request === logoRequest) showLogo(next);
    } catch (error) {
      if (request === logoRequest) status.textContent = error.message;
    } finally {
      if (request === logoRequest) {
        save.disabled = false;
        fileInput.value = '';
      }
    }
  });
  remove.onclick = function () {
    ++logoRequest;
    save.disabled = false;
    fileInput.value = '';
    showLogo('');
  };
  form.onsubmit = function (event) {
    event.preventDefault();
    if (save.disabled) return;
    var name = form.elements.name.value.trim();
    if (!name) {
      status.textContent = 'Enter the business name.';
      form.elements.name.focus();
      return;
    }
    try {
      saveProfile({ name: name, address: form.elements.address.value.trim(), phone: form.elements.phone.value.trim(), logo: logo });
      status.textContent = 'Business profile saved.';
    } catch (_) {
      status.textContent = 'Your profile could not be saved. Check your browser storage and try again.';
    }
  };
})();
