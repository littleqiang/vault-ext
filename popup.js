import { api, faviconUrl, hostOf, toast } from './lib/api.js';

const $ = (id) => document.getElementById(id);

let entries = [];
let query = '';
let mode = 'unlock';

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value == null) continue;
      if (key === 'class') el.className = value;
      else if (key === 'text') el.textContent = value;
      else if (key.startsWith('on') && typeof value === 'function') {
        el.addEventListener(key.slice(2).toLowerCase(), value);
      } else el.setAttribute(key, value);
    }
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : String(kid));
  }
  return el;
}

function render() {
  const box = $('list');
  box.textContent = '';
  const q = query.trim().toLowerCase();
  const rows = entries.filter(
    (e) =>
      !q ||
      [e.title, e.url, e.username, e.note].join(' ').toLowerCase().includes(q)
  );

  if (!rows.length) {
    box.append(
      h('div', { class: 'empty' }, entries.length ? '没有匹配的条目' : '还没有条目，去管理页添加')
    );
    return;
  }

  for (const entry of rows) {
    const avatar = h('div', { class: 'avatar', text: (entry.title || hostOf(entry.url) || '?').charAt(0).toUpperCase() });
    if (entry.url) {
      const img = h('img', { alt: '' });
      img.src = faviconUrl(entry.url);
      img.addEventListener('load', () => {
        avatar.textContent = '';
        avatar.append(img);
      });
      img.addEventListener('error', () => img.remove());
    }

    box.append(
      h(
        'div',
        { class: 'prow', onclick: () => open(entry, false) },
        avatar,
        h(
          'div',
          { class: 'meta' },
          h('div', { class: 'title', text: entry.title || '未命名' }),
          h('div', { class: 'sub', text: entry.username || hostOf(entry.url) })
        ),
        h(
          'div',
          { class: 'go' },
          h('button', {
            class: 'btn tiny primary',
            text: '登录',
            onclick: (ev) => {
              ev.stopPropagation();
              open(entry, true);
            },
          })
        )
      )
    );
  }
}

async function open(entry, withLogin) {
  try {
    const res = await api('openEntry', { id: entry.id, withLogin });
    window.close();
    if (withLogin && res && !res.filled && res.reason === 'origin-mismatch') {
      toast('页面跳到其他域名，已停止填写', 'error');
    }
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function load() {
  const st = await api('status');
  if (!st.hasVault) {
    mode = 'create';
    $('lockTip').textContent = '还没有创建保险库，去管理页设置主密码。';
    $('pw').hidden = true;
    $('unlockBtn').textContent = '去创建';
    $('lockBox').hidden = false;
    return;
  }
  if (!st.unlocked) {
    $('lockBox').hidden = false;
    $('pw').focus();
    return;
  }
  await loadList();
}

async function loadList() {
  const data = await api('list');
  entries = data.entries;
  $('lockBox').hidden = true;
  $('mainBox').hidden = false;
  $('footCount').textContent = `共 ${entries.length} 条`;
  render();
  $('q').focus();
}

$('unlockBtn').addEventListener('click', async () => {
  if (mode === 'create') {
    api('openManager');
    window.close();
    return;
  }
  const pw = $('pw').value;
  if (!pw) return;
  try {
    await api('unlock', { password: pw });
    $('lockErr').textContent = '';
    await loadList();
  } catch (err) {
    $('lockErr').textContent = err.message;
    $('pw').select();
  }
});

$('pw').addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter') $('unlockBtn').click();
});

$('q').addEventListener('input', (ev) => {
  query = ev.target.value;
  render();
});

$('q').addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter') {
    const q = query.trim().toLowerCase();
    const first = entries.find(
      (e) => !q || [e.title, e.url, e.username, e.note].join(' ').toLowerCase().includes(q)
    );
    if (first) open(first, true);
  }
});

$('openManager').addEventListener('click', () => {
  api('openManager');
  window.close();
});

load().catch((err) => {
  $('lockTip').textContent = err.message;
  $('lockBox').hidden = false;
  $('pw').hidden = true;
});
