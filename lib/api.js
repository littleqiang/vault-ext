// 页面侧统一的调用入口，后台接口出错时抛出可读信息。

export async function api(type, payload = {}) {
  let res;
  try {
    res = await chrome.runtime.sendMessage({ type, ...payload });
  } catch (err) {
    throw new Error('后台无响应，请重新加载扩展：' + String((err && err.message) || err));
  }
  if (!res) throw new Error('后台无响应');
  if (!res.ok) throw new Error(res.error || '操作失败');
  return res.data;
}

export function originOf(url) {
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : `https://${url}`).origin;
  } catch {
    return '';
  }
}

export function hostOf(url) {
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : `https://${url}`).hostname.replace(
      /^www\./,
      ''
    );
  } catch {
    return url || '';
  }
}

export function faviconUrl(url) {
  try {
    return chrome.runtime.getURL('/_favicon/?pageUrl=' + encodeURIComponent(url) + '&size=32');
  } catch {
    return '';
  }
}

export async function copyText(text, button) {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  if (button) {
    const old = button.textContent;
    button.textContent = '已复制';
    setTimeout(() => {
      button.textContent = old;
    }, 1200);
  }
}

let toastTimer = null;
export function toast(message, kind) {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    document.body.appendChild(el);
  }
  el.className = 'toast show' + (kind === 'error' ? ' error' : '');
  el.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.className = 'toast';
  }, 2600);
}
