// 这段函数会被序列化后注入目标页面执行（isolated world），
// 因此内部不能引用任何外部变量，所有依赖都必须写在函数体内。

export function fillInPage(opts) {
  const cfg = opts || {};
  const sel = cfg.sel || {};

  const query = (s) => {
    if (!s) return null;
    try {
      return document.querySelector(s);
    } catch {
      return null;
    }
  };

  const visible = (el) => {
    if (!el || el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA') return false;
    if (el.disabled || el.readOnly) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width < 4 || rect.height < 4) return false;
    const st = window.getComputedStyle(el);
    if (st.display === 'none' || st.visibility === 'hidden') return false;
    if (Number(st.opacity) === 0) return false;
    return true;
  };

  const setValue = (el, value) => {
    try {
      el.focus();
    } catch {
      /* ignore */
    }
    const proto =
      el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, 'value');
    if (desc && desc.set) desc.set.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'a' }));
    try {
      el.blur();
    } catch {
      /* ignore */
    }
  };

  const scoreText = (el) => {
    const blob = [
      el.getAttribute('autocomplete') || '',
      el.name || '',
      el.id || '',
      el.getAttribute('placeholder') || '',
      el.getAttribute('aria-label') || '',
    ]
      .join(' ')
      .toLowerCase();
    let score = 0;
    if (/username|user|email|mail|account|login|uname|userid|phone|mobile/.test(blob)) score += 10;
    if ((el.getAttribute('autocomplete') || '').toLowerCase() === 'username') score += 30;
    if (el.type === 'email') score += 6;
    if (/search|query|captcha|verify|code|otp|sms/.test(blob)) score -= 30;
    return score;
  };

  const inputs = Array.from(document.querySelectorAll('input')).filter(visible);

  let passEl = query(sel.pass);
  if (!passEl || !visible(passEl)) {
    passEl = inputs.find((el) => el.type === 'password') || null;
  }

  let userEl = query(sel.user);
  if (!userEl || !visible(userEl)) {
    userEl = null;
  }
  if (!userEl) {
    const textLike = inputs.filter(
      (el) => ['text', 'email', 'tel', 'number', ''].includes(el.type) && el.type !== 'password'
    );
    const ranked = textLike
      .map((el) => ({ el, score: scoreText(el) }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score);
    if (ranked.length) {
      userEl = ranked[0].el;
    } else if (passEl) {
      const before = textLike.filter(
        (el) => passEl.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING
      );
      userEl = before.length ? before[before.length - 1] : null;
    }
  }

  let filledUser = false;
  let filledPass = false;
  if (userEl && cfg.username) {
    setValue(userEl, cfg.username);
    filledUser = true;
  }
  if (passEl && cfg.password) {
    setValue(passEl, cfg.password);
    filledPass = true;
  }

  const submitForm = () => {
    const custom = query(sel.submit);
    if (custom) {
      custom.click();
      return true;
    }
    const form = passEl ? passEl.closest('form') : null;
    const scope = form || document;
    const btn =
      scope.querySelector('button[type="submit"]') ||
      scope.querySelector('input[type="submit"]') ||
      Array.from(scope.querySelectorAll('button, [role="button"], a')).find((el) =>
        /^(登录|登 录|登录\/注册|sign in|log in|login|submit|确定)$/i.test((el.innerText || el.value || '').trim())
      );
    if (btn) {
      btn.click();
      return true;
    }
    if (form && typeof form.requestSubmit === 'function') {
      form.requestSubmit();
      return true;
    }
    return false;
  };

  const result = { filled: filledUser || filledPass, user: filledUser, pass: filledPass, submitted: false };
  if (!result.filled) return result;

  if (cfg.autoSubmit) {
    return new Promise((resolve) => {
      window.setTimeout(() => {
        try {
          result.submitted = submitForm();
        } catch {
          result.submitted = false;
        }
        resolve(result);
      }, 180);
    });
  }
  return result;
}
