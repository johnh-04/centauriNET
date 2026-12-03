/**
 * Contact form — progressive enhancement
 *
 * Without JS the form posts to contact.php, which answers with an HTML page
 * (and asks for a one-click confirmation to obtain a CSRF token).
 * With JS this module:
 *  - fetches a CSRF token from contact.php (also starts the anti-bot timer)
 *  - validates fields client-side (the server re-validates everything)
 *  - submits with fetch and shows success / error states in place
 */
const RULES = {
  name: (v) => (v.length < 2 ? 'Please enter your name.' : v.length > 100 ? 'That name is a bit long (max 100 characters).' : ''),
  email: (v) => (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) ? 'Please enter a valid email address.' : v.length > 190 ? 'That email is too long.' : ''),
  organization: (v) => (v.length > 150 ? 'Max 150 characters.' : ''),
  topic: (v) => (['partnership', 'careers', 'press', 'other'].includes(v) ? '' : 'Please choose a topic.'),
  message: (v) => (v.length < 10 ? 'Tell us a little more (at least 10 characters).' : v.length > 5000 ? 'Max 5000 characters.' : ''),
};

export function initContact(form) {
  const status = form.querySelector('.form-status');
  const button = form.querySelector('button[type="submit"]');
  const label = button.querySelector('[data-label]');
  const tokenInput = form.querySelector('[name="csrf_token"]');
  const endpoint = form.getAttribute('action');
  let tokenReady = refreshToken();

  async function refreshToken() {
    try {
      const res = await fetch(`${endpoint}?action=token`, {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      tokenInput.value = data.token || '';
      return true;
    } catch {
      // Static hosting without PHP, or offline: we'll explain on submit
      return false;
    }
  }

  const fieldOf = (name) => form.elements.namedItem(name);
  function setError(name, msg) {
    const input = fieldOf(name);
    if (!input) return;
    const err = input.closest('.field')?.querySelector('.field__error');
    if (err) err.textContent = msg;
    if (msg) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  }
  function validate() {
    let first = null;
    for (const [name, rule] of Object.entries(RULES)) {
      const msg = rule((fieldOf(name)?.value || '').trim());
      setError(name, msg);
      if (msg && !first) first = fieldOf(name);
    }
    return first;
  }
  function showStatus(kind, msg) {
    status.className = `form-status is-${kind}`;
    status.textContent = msg;
  }
  function busy(on) {
    button.disabled = on;
    button.setAttribute('aria-busy', String(on));
    label.textContent = on ? 'Transmitting…' : 'Transmit message';
  }

  // Re-validate a field as soon as the user fixes it
  form.addEventListener('input', (e) => {
    const name = e.target.name;
    if (RULES[name] && e.target.getAttribute('aria-invalid') === 'true') {
      setError(name, RULES[name](e.target.value.trim()));
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    status.className = 'form-status';
    status.textContent = '';
    const invalid = validate();
    if (invalid) { invalid.focus(); return; }

    busy(true);
    const haveToken = await tokenReady;
    if (!haveToken) {
      busy(false);
      showStatus('error', 'The message service is not reachable right now. Please try again later.');
      return;
    }

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        body: new FormData(form),
        credentials: 'same-origin',
        headers: { Accept: 'application/json', 'X-Requested-With': 'fetch' },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        showStatus('success', data.message || 'Message received. We\'ll get back to you soon.');
        form.reset();
        form.classList.add('is-sent');
        setTimeout(() => form.classList.remove('is-sent'), 4000);
      } else {
        if (data.errors) Object.entries(data.errors).forEach(([k, v]) => setError(k, v));
        showStatus('error', data.message || 'Something went wrong. Please try again.');
      }
    } catch {
      showStatus('error', 'Network error — the message was not sent. Please try again.');
    } finally {
      busy(false);
      status.focus({ preventScroll: true });
      tokenReady = refreshToken();   // tokens are single-use
    }
  });
}
