/**
 * Contact form — progressive enhancement over a plain Web3Forms POST
 *
 * The form's own hidden fields hold the configuration (access key, subject,
 * sender name, no-JS redirect): edit them in index.html, nowhere else.
 * Without JS the browser posts straight to Web3Forms, which redirects to
 * thank-you.html. With JS this module:
 *  - validates fields client-side
 *  - builds the subject "[centaurinet.it] <topic> — <name>" and Reply-To = visitor
 *  - submits to https://api.web3forms.com/submit with fetch and shows
 *    success / error states in place, without reloading the page
 */
const ENDPOINT = 'https://api.web3forms.com/submit';
const PLACEHOLDER_KEY = 'YOUR-WEB3FORMS-ACCESS-KEY';

const RULES = {
  name: (v) => (v.length < 2 ? 'Please enter your name.' : v.length > 100 ? 'That name is a bit long (max 100 characters).' : ''),
  email: (v) => (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) ? 'Please enter a valid email address.' : v.length > 190 ? 'That email is too long.' : ''),
  organization: (v) => (v.length > 150 ? 'Max 150 characters.' : ''),
  topic: (v) => (['partnership', 'careers', 'mentorship', 'academic', 'feedback', 'incubation', 'press', 'other'].includes(v) ? '' : 'Please choose a topic.'),
  message: (v) => (v.length < 10 ? 'Tell us a little more (at least 10 characters).' : v.length > 5000 ? 'Max 5000 characters.' : ''),
};

export function initContact(form) {
  form.noValidate = true;                       // JS validation replaces the browser's bubbles
  const status = form.querySelector('.form-status');
  const button = form.querySelector('button[type="submit"]');
  const label = button.querySelector('[data-label]');
  const fieldOf = (name) => form.elements.namedItem(name);
  const value = (name) => (fieldOf(name)?.value || '').trim();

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
      const msg = rule(value(name));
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
  function sent(name) {
    showStatus('success', `Message received — thank you, ${name}. We'll get back to you soon.`);
    form.reset();
    form.classList.add('is-sent');
    setTimeout(() => form.classList.remove('is-sent'), 4000);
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

    const name = value('name');
    // Honeypot ticked: a bot. Pretend it worked, send nothing.
    if (fieldOf('botcheck')?.checked) { sent(name); return; }

    const key = value('access_key');
    if (!key || key === PLACEHOLDER_KEY) {
      console.warn('[contact] Web3Forms access_key is not set in index.html');
      showStatus('error', 'The message service is not configured yet. Please try again later.');
      status.focus({ preventScroll: true });
      return;
    }

    const topic = fieldOf('topic');
    const topicLabel = topic.options[topic.selectedIndex]?.text || 'Other';
    const payload = {
      access_key: key,
      subject: `[centaurinet.it] ${topicLabel} — ${name}`,
      from_name: value('from_name') || 'CentauriNET website',
      replyto: value('email'),
      name,
      email: value('email'),
      organization: value('organization') || '—',
      topic: topicLabel,
      message: value('message'),
      botcheck: false,
    };

    busy(true);
    try {
      const res = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        sent(name);
      } else {
        console.warn('[contact] Web3Forms error', res.status, data.message);
        showStatus('error', 'We couldn\'t send your message right now. Please try again later.');
      }
    } catch {
      showStatus('error', 'Network error — the message was not sent. Please try again.');
    } finally {
      busy(false);
      status.focus({ preventScroll: true });
    }
  });
}
