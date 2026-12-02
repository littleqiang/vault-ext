import { api, faviconUrl, hostOf, copyText, toast } from './lib/api.js';

const $ = (id) => document.getElementById(id);

const state = {
  groups: [],
  entries: [],
  settings: { autolockMin: 30 },
  filter: 'all',
  selectedId: null,
  query: '',
  lockMode: 'unlock',
};

const dirty = new Set();
let saveTimer = null;
let saveChain = Promise.resolve();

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

/* ---------------- 启动 ---------------- */

async function init() {
  bindLock();
  bindStatic();
  const st = await api('status');
  state.vaultExists = st.hasVault;
  if (!st.hasVault) showLock('setup');
  else if (!st.unlocked) showLock('unlock');
  else await boot();
}

function showLock(mode) {
  state.lockMode = mode;
  const fresh = mode === 'setup';
  $('lockTitle').textContent = fresh ? '创建主密码' : '解锁保险库';
  $('lockHint').textContent = fresh
    ? '主密码只在本机用于加密，不会上传到任何地方。忘记后无法找回。'
    : '输入主密码解锁。忘记主密码只能清空重建。';
  $('pw2').hidden = !fresh;
  $('lockBtn').textContent = fresh ? '创建并开始使用' : '解锁';
  $('resetBtn').hidden = fresh || !state.vaultExists;
  $('lockErr').textContent = '';
  $('pw').value = '';
  $('pw2').value = '';
  $('app').hidden = true;
  $('lockScreen').hidden = false;
  $('pw').focus();
}

async function boot() {
  $('lockScreen').hidden = true;
  $('app').hidden = false;
  await refresh();
  renderAll();
}

function bindLock() {
  $('lockForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const pw = $('pw').value;
    if (!pw) return;
    try {
      if (state.lockMode === 'setup') {
        if (pw !== $('pw2').value) throw new Error('两次输入的密码不一致');
        await api('setup', { password: pw });
      } else {
        await api('unlock', { password: pw });
      }
      await boot();
    } catch (err) {
      $('lockErr').textContent = err.message;
      $('pw').select();
    }
  });

  $('resetBtn').addEventListener('click', async () => {
    if (!confirm('清空后所有已保存的网址与密码都会消失，且无法恢复。确定吗？')) return;
    await api('wipe');
    state.vaultExists = false;
    showLock('setup');
  });
}

async function refresh() {
  const data = await api('list');
  state.groups = data.groups;
  state.entries = data.entries;
  state.settings = data.settings;
  state.vaultExists = true;
  $('autolock').value = String(state.settings.autolockMin);
  if (state.selectedId && !state.entries.some((e) => e.id === state.selectedId)) {
    state.selectedId = null;
  }
  if (!state.selectedId && state.entries.length) state.selectedId = state.entries[0].id;
}

function renderAll() {
  renderGroups();
  renderList();
  fillDetail();
  const active = $('entryList').querySelector('.entry.active');
  if (active) active.scrollIntoView({ block: 'nearest' });
}

/* ---------------- 分组 ---------------- */

function countOf(key) {
  if (key === 'all') return state.entries.length;
  if (key === 'none') return state.entries.filter((e) => !e.groupId).length;
  return state.entries.filter((e) => e.groupId === key).length;
}

function renderGroups() {
  const box = $('groupList');
  box.textContent = '';
  const rows = [
    { key: 'all', name: '全部' },
    { key: 'none', name: '未分组' },
  ].concat(state.groups.map((g) => ({ key: g.id, name: g.name })));

  for (const row of rows) {
    const isGroup = row.key !== 'all' && row.key !== 'none';
    const nameEl = h('span', { class: 'name', text: row.name });
    const el = h(
      'div',
      { class: 'group' + (state.filter === row.key ? ' active' : ''), 'data-key': row.key },
      nameEl,
      h('span', { class: 'count', text: String(countOf(row.key)) })
    );

    if (isGroup) {
      el.append(
        h('button', {
          class: 'kill',
          text: '×',
          title: '删除分组',
          onclick: async (ev) => {
            ev.stopPropagation();
            if (!confirm(`删除分组「${row.name}」？组内条目会移到「未分组」。`)) return;
            await api('deleteGroup', { id: row.key });
            if (state.filter === row.key) state.filter = 'all';
            await refresh();
            renderAll();
          },
        })
      );
      nameEl.addEventListener('dblclick', (ev) => {
        ev.stopPropagation();
        startGroupRename(nameEl, row);
      });
    }

    el.addEventListener('click', () => {
      if (state.filter === row.key) return;
      state.filter = row.key;
      syncGroupActive();
      renderList();
    });

    if (isGroup || row.key === 'none') {
      el.addEventListener('dragover', (ev) => {
        ev.preventDefault();
        el.classList.add('drop');
      });
      el.addEventListener('dragleave', () => el.classList.remove('drop'));
      el.addEventListener('drop', async (ev) => {
        ev.preventDefault();
        el.classList.remove('drop');
        const id = ev.dataTransfer.getData('text/plain');
        if (!id) return;
        const entry = state.entries.find((e) => e.id === id);
        if (!entry) return;
        const groupId = isGroup ? row.key : null;
        await api('saveEntry', { entry: { id, groupId } });
        await refresh();
        renderAll();
      });
    }

    box.append(el);
  }
}

function syncGroupActive() {
  for (const el of $('groupList').children) {
    el.classList.toggle('active', el.dataset.key === state.filter);
  }
}

function startGroupRename(nameEl, row) {
  const input = h('input', { class: 'field', style: 'padding:2px 6px;font-size:12px' });
  input.value = row.name;
  nameEl.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const commit = async () => {
    if (done) return;
    done = true;
    const next = input.value.trim();
    if (next && next !== row.name) {
      try {
        await api('renameGroup', { id: row.key, name: next });
        await refresh();
      } catch (err) {
        toast(err.message, 'error');
      }
    }
    renderGroups();
  };
  input.addEventListener('blur', commit);
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') input.blur();
    if (ev.key === 'Escape') {
      input.value = row.name;
      input.blur();
    }
  });
}

/* ---------------- 列表 ---------------- */

function visibleEntries() {
  const q = state.query.trim().toLowerCase();
  return state.entries.filter((entry) => {
    if (state.filter === 'none' && entry.groupId) return false;
    if (state.filter !== 'all' && state.filter !== 'none' && entry.groupId !== state.filter) return false;
    if (!q) return true;
    return [entry.title, entry.url, entry.username, entry.note]
      .join(' ')
      .toLowerCase()
      .includes(q);
  });
}

function makeAvatar(entry) {
  const wrap = h('div', { class: 'avatar' });
  const letter = (entry.title || hostOf(entry.url) || '?').trim().charAt(0).toUpperCase();
  wrap.textContent = letter || '?';
  if (entry.url) {
    const img = h('img', { alt: '' });
    img.src = faviconUrl(entry.url);
    img.addEventListener('load', () => {
      wrap.textContent = '';
      wrap.append(img);
    });
    img.addEventListener('error', () => img.remove());
  }
  return wrap;
}

function buildCard(entry) {
  const titleEl = h('div', { class: 'title', text: entry.title || '未命名' });
  const card = h(
    'div',
    {
      class: 'entry' + (entry.id === state.selectedId ? ' active' : ''),
      draggable: 'true',
      'data-id': entry.id,
    },
    h('div', { class: 'card-head' }, makeAvatar(entry), titleEl),
    h('div', { class: 'sub', text: entry.url ? hostOf(entry.url) : '未设置网址' }),
    h('div', { class: 'user', text: entry.username || '未填账号' }),
    h(
      'div',
      { class: 'actions' },
      h('button', {
        class: 'btn tiny',
        text: '打开',
        onclick: (ev) => {
          ev.stopPropagation();
          openEntry(entry.id, false);
        },
      }),
      h('button', {
        class: 'btn tiny primary',
        text: '登录',
        onclick: (ev) => {
          ev.stopPropagation();
          openEntry(entry.id, true);
        },
      })
    )
  );

  card.addEventListener('click', () => select(entry.id));
  titleEl.addEventListener('dblclick', (ev) => {
    ev.stopPropagation();
    startInlineRename(titleEl, entry);
  });
  card.addEventListener('dragstart', (ev) => {
    ev.dataTransfer.setData('text/plain', entry.id);
    ev.dataTransfer.effectAllowed = 'move';
    card.classList.add('dragging');
  });
  card.addEventListener('dragend', () => card.classList.remove('dragging'));
  return card;
}

function groupSections(entries) {
  if (state.filter === 'all') {
    const sections = state.groups.map((g) => ({
      key: g.id,
      name: g.name,
      items: entries.filter((e) => e.groupId === g.id),
    }));
    sections.push({ key: 'none', name: '未分组', items: entries.filter((e) => !e.groupId) });
    return sections.filter((s) => s.items.length);
  }
  if (state.filter === 'none') {
    return [{ key: 'none', name: '未分组', items: entries }];
  }
  const group = state.groups.find((g) => g.id === state.filter);
  return [{ key: state.filter, name: group ? group.name : '分组', items: entries }];
}

function renderList() {
  const box = $('entryList');
  box.textContent = '';
  const rows = visibleEntries();

  if (!rows.length) {
    box.append(
      h(
        'div',
        { class: 'empty' },
        state.entries.length
          ? state.query
            ? '没有匹配的条目。'
            : '这个分组还没有条目。'
          : '还没有任何条目。',
        h('br'),
        '点右上角「+ 新增」开始，或把网址拖进来。'
      )
    );
    return;
  }

  for (const section of groupSections(rows)) {
    const grid = h('div', { class: 'card-grid' });
    for (const entry of section.items) grid.append(buildCard(entry));
    box.append(
      h(
        'section',
        { class: 'group-block', 'data-group': section.key },
        h(
          'div',
          { class: 'group-head' },
          h('span', { class: 'gname', text: section.name }),
          h('span', { class: 'gcount', text: String(section.items.length) })
        ),
        grid
      )
    );
  }
}

function updateRow(entry) {
  const row = $('entryList').querySelector(`.entry[data-id="${entry.id}"]`);
  if (!row) return;
  const titleEl = row.querySelector('.title');
  const subEl = row.querySelector('.sub');
  const userEl = row.querySelector('.user');
  if (titleEl) titleEl.textContent = entry.title || '未命名';
  if (subEl) subEl.textContent = entry.url ? hostOf(entry.url) : '未设置网址';
  if (userEl) userEl.textContent = entry.username || '未填账号';
}

function startInlineRename(titleEl, entry) {
  const input = h('input', { class: 'field', style: 'padding:2px 6px;font-size:13px' });
  input.value = entry.title || '';
  titleEl.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const commit = async () => {
    if (done) return;
    done = true;
    const next = input.value.trim();
    if (next && next !== entry.title) {
      const saved = await api('saveEntry', { entry: { id: entry.id, title: next } });
      Object.assign(entry, saved);
      if (state.selectedId === entry.id) $('dTitle').value = saved.title || '';
    }
    renderList();
  };
  input.addEventListener('blur', commit);
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') input.blur();
    if (ev.key === 'Escape') {
      input.value = entry.title || '';
      input.blur();
    }
  });
}

async function select(id) {
  if (state.selectedId === id) return;
  await flushSave();
  state.selectedId = id;
  syncActiveRow();
  fillDetail();
}

function syncActiveRow() {
  for (const el of $('entryList').querySelectorAll('.entry')) {
    el.classList.toggle('active', el.dataset.id === state.selectedId);
  }
}

/* ---------------- 详情 ---------------- */

function current() {
  return state.entries.find((e) => e.id === state.selectedId) || null;
}

function fillDetail() {
  const entry = current();
  $('detail').hidden = !entry;
  if (!entry) return;
  $('dTitle').value = entry.title || '';
  $('dUrl').value = entry.url || '';
  $('dUser').value = entry.username || '';
  $('dNote').value = entry.note || '';
  $('dAuto').checked = !!entry.autoSubmit;
  const sel = entry.sel || {};
  $('dSelUser').value = sel.user || '';
  $('dSelPass').value = sel.pass || '';
  $('dSelSubmit').value = sel.submit || '';
  $('dPass').type = 'password';
  $('dPass').value = '';
  $('dPass').placeholder = entry.hasPassword ? '已保存（点「显示」查看）' : '未保存';
  $('togglePass').textContent = '显示';
  renderGroupSelect(entry.groupId);
}

function renderGroupSelect(selected) {
  const box = $('dGroup');
  box.textContent = '';
  box.append(h('option', { value: '', text: '未分组' }));
  for (const g of state.groups) {
    box.append(h('option', { value: g.id, text: g.name }));
  }
  box.value = selected || '';
}

function markDirty(field) {
  dirty.add(field);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 600);
}

async function flushSave() {
  clearTimeout(saveTimer);
  const run = async () => {
    if (!state.selectedId || dirty.size === 0) return;
    const entry = current();
    if (!entry) {
      dirty.clear();
      return;
    }
    const patch = { id: entry.id };
    if (dirty.has('title')) patch.title = $('dTitle').value;
    if (dirty.has('url')) patch.url = $('dUrl').value;
    if (dirty.has('username')) patch.username = $('dUser').value;
    if (dirty.has('note')) patch.note = $('dNote').value;
    if (dirty.has('password')) patch.password = $('dPass').value;
    if (dirty.has('sel')) {
      patch.sel = { user: $('dSelUser').value, pass: $('dSelPass').value, submit: $('dSelSubmit').value };
    }
    dirty.clear();
    try {
      const saved = await api('saveEntry', { entry: patch });
      const live = state.entries.find((e) => e.id === entry.id) || entry;
      Object.assign(live, saved);
      if (!live.title && saved.title) live.title = saved.title;
      if (state.selectedId === entry.id) {
        updateRow(live);
        if (document.activeElement !== $('dUrl')) $('dUrl').value = live.url || '';
        $('dPass').placeholder = live.hasPassword ? '已保存（点「显示」查看）' : '未保存';
      }
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  saveChain = saveChain.then(run, run);
  return saveChain;
}

async function openEntry(id, withLogin) {
  const entry = state.entries.find((e) => e.id === id);
  if (!entry) return;
  if (!entry.url) {
    toast('先填上网址再打开', 'error');
    return;
  }
  if (id === state.selectedId) await flushSave();
  try {
    const res = await api('openEntry', { id, withLogin });
    if (!withLogin) return;
    if (res.filled) toast(res.submitted ? '已填写并提交，请在页面上确认' : '已填写账号密码');
    else if (res.reason === 'origin-mismatch') toast('页面跳转到了其他域名，为安全已停止填写', 'error');
    else if (res.reason === 'no-field') toast('没找到登录表单，可在「高级」里手动指定选择器', 'error');
    else toast('自动填写失败：' + (res.message || res.reason || ''), 'error');
  } catch (err) {
    toast(err.message, 'error');
  }
}

/* ---------------- 事件绑定 ---------------- */

function bindStatic() {
  $('search').addEventListener('input', (ev) => {
    state.query = ev.target.value;
    renderList();
  });

  $('addEntry').addEventListener('click', async () => {
    await flushSave();
    const groupId = state.filter !== 'all' && state.filter !== 'none' ? state.filter : null;
    try {
      const saved = await api('saveEntry', { entry: { title: '', url: '', groupId } });
      state.entries.unshift(saved);
      state.filter = 'all';
      state.selectedId = saved.id;
      await refresh();
      renderAll();
      $('dTitle').focus();
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  $('addGroup').addEventListener('click', async () => {
    const name = window.prompt('新分组名称');
    if (!name || !name.trim()) return;
    try {
      await api('addGroup', { name: name.trim() });
      await refresh();
      renderGroups();
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  $('autolock').addEventListener('change', async (ev) => {
    try {
      await api('saveSettings', { patch: { autolockMin: Number(ev.target.value) } });
      toast(Number(ev.target.value) ? '已更新自动锁定时间' : '已关闭自动锁定');
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  $('exportBtn').addEventListener('click', async () => {
    try {
      const { filename, content } = await api('exportVault');
      const blob = new Blob([content], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = h('a', { href: url, download: filename });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      toast('已导出加密文件，请妥善保存');
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  $('importBtn').addEventListener('click', () => $('importFile').click());

  $('importFile').addEventListener('change', async (ev) => {
    const file = ev.target.files && ev.target.files[0];
    ev.target.value = '';
    if (!file) return;
    if (!confirm('导入会覆盖当前保险库，确定继续？')) return;
    try {
      const text = await file.text();
      await api('importVault', { text });
      state.selectedId = null;
      state.filter = 'all';
      showLock('unlock');
      toast('已导入，请用该文件的原始主密码解锁');
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  $('lockBtn2').addEventListener('click', async () => {
    await flushSave();
    await api('lock');
    state.entries = [];
    state.groups = [];
    state.selectedId = null;
    showLock('unlock');
  });

  $('wipeBtn').addEventListener('click', async () => {
    if (!confirm('清空后会删除本机保存的全部条目，且无法恢复。确定继续？')) return;
    if (!confirm('最后确认一次：真的清空吗？')) return;
    await api('wipe');
    state.entries = [];
    state.groups = [];
    state.selectedId = null;
    showLock('setup');
  });

  $('dTitle').addEventListener('input', () => markDirty('title'));
  $('dUrl').addEventListener('input', () => dirty.add('url'));
  $('dUser').addEventListener('input', () => markDirty('username'));
  $('dNote').addEventListener('input', () => markDirty('note'));
  $('dSelUser').addEventListener('input', () => markDirty('sel'));
  $('dSelPass').addEventListener('input', () => markDirty('sel'));
  $('dSelSubmit').addEventListener('input', () => markDirty('sel'));
  $('dPass').addEventListener('input', () => markDirty('password'));

  for (const el of [$('dTitle'), $('dUrl'), $('dUser'), $('dNote')]) {
    el.addEventListener('blur', flushSave);
  }

  $('dGroup').addEventListener('change', async () => {
    await flushSave();
    const groupId = $('dGroup').value || null;
    const saved = await api('saveEntry', { entry: { id: state.selectedId, groupId } });
    const entry = current();
    if (entry) Object.assign(entry, saved);
    await refresh();
    renderAll();
  });

  $('dAuto').addEventListener('change', async () => {
    const saved = await api('saveEntry', {
      entry: { id: state.selectedId, autoSubmit: $('dAuto').checked },
    });
    const entry = current();
    if (entry) Object.assign(entry, saved);
  });

  $('togglePass').addEventListener('click', async () => {
    const input = $('dPass');
    if (input.type === 'password') {
      const entry = current();
      if (!input.value && entry && entry.hasPassword) {
        try {
          const res = await api('reveal', { id: entry.id });
          input.value = res.password;
        } catch (err) {
          toast(err.message, 'error');
          return;
        }
      }
      input.type = 'text';
      $('togglePass').textContent = '隐藏';
    } else {
      input.type = 'password';
      $('togglePass').textContent = '显示';
    }
  });

  $('copyPass').addEventListener('click', async (ev) => {
    const entry = current();
    if (!entry) return;
    let value = $('dPass').value;
    if (!value) {
      try {
        const res = await api('reveal', { id: entry.id });
        value = res.password;
      } catch (err) {
        toast(err.message, 'error');
        return;
      }
    }
    await copyText(value, ev.target);
  });

  $('openBtn').addEventListener('click', () => openEntry(state.selectedId, false));
  $('loginBtn').addEventListener('click', () => openEntry(state.selectedId, true));

  $('deleteBtn').addEventListener('click', async () => {
    const entry = current();
    if (!entry) return;
    if (!confirm(`删除「${entry.title || '未命名'}」？`)) return;
    await api('deleteEntry', { id: entry.id });
    state.selectedId = null;
    await refresh();
    renderAll();
  });

  document.addEventListener('keydown', (ev) => {
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') {
      ev.preventDefault();
      $('search').focus();
      $('search').select();
    }
    if (ev.key === 'Escape' && document.activeElement === $('search')) {
      $('search').value = '';
      state.query = '';
      renderList();
    }
  });

  window.addEventListener('beforeunload', () => {
    if (dirty.size) flushSave();
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === 'EVENT_LOCKED') {
      state.entries = [];
      state.groups = [];
      state.selectedId = null;
      showLock('unlock');
      toast('已自动锁定');
    }
  });
}

init();
