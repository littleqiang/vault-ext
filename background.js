// 后台 service worker：唯一持有主密钥的地方。
// 页面与网页内容都拿不到密钥；页面只在用户点击“显示”时按需取回单条明文密码。

import {
  PBKDF2_ITER,
  b64,
  decryptJSON,
  deriveKey,
  encryptJSON,
  exportRawKey,
  importRawKey,
  randomBytes,
} from './lib/crypto.js';
import { fillInPage } from './lib/fill.js';

const FILE_KEY = 'vaultFile';
const SESSION_KEY = 'vaultSession';
const SETTINGS_KEY = 'vaultSettings';
const AUTOLOCK_ALARM = 'vault-autolock';
const DEFAULT_AUTOLOCK_MIN = 30;

let vault = null;
let sessionKey = null;
let writeChain = Promise.resolve();

const uid = (prefix) =>
  `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

const emptyVault = () => ({ version: 1, groups: [], entries: [] });

async function getFile() {
  const bag = await chrome.storage.local.get(FILE_KEY);
  return bag[FILE_KEY] || null;
}

async function getSettings() {
  const bag = await chrome.storage.local.get(SETTINGS_KEY);
  return { autolockMin: DEFAULT_AUTOLOCK_MIN, ...(bag[SETTINGS_KEY] || {}) };
}

async function saveSettings(patch) {
  const next = { ...(await getSettings()), ...patch };
  await chrome.storage.local.set({ [SETTINGS_KEY]: next });
  await resetAutoLock();
  return next;
}

function normalizeUrl(input) {
  const raw = String(input || '').trim();
  if (!raw) throw new Error('网址不能为空');
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
  const u = new URL(withScheme);
  if (!/^https?:$/.test(u.protocol)) throw new Error('只支持 http / https 网址');
  return u.toString();
}

function persist() {
  const run = async () => {
    const file = await getFile();
    if (!file) throw new Error('保险库不存在');
    file.blob = await encryptJSON(sessionKey, vault);
    file.updatedAt = Date.now();
    await chrome.storage.local.set({ [FILE_KEY]: file });
  };
  writeChain = writeChain.then(run, run);
  return writeChain;
}

async function ensure() {
  if (vault) return vault;
  const bag = await chrome.storage.session.get(SESSION_KEY);
  const rec = bag[SESSION_KEY];
  if (!rec) throw new Error('LOCKED');
  const file = await getFile();
  if (!file) throw new Error('保险库不存在');
  sessionKey = await importRawKey(rec.key);
  vault = await decryptJSON(sessionKey, file.blob);
  return vault;
}

async function resetAutoLock() {
  const { autolockMin } = await getSettings();
  await chrome.alarms.clear(AUTOLOCK_ALARM);
  if (sessionKey && autolockMin > 0) {
    chrome.alarms.create(AUTOLOCK_ALARM, { delayInMinutes: autolockMin });
  }
}

async function lock() {
  vault = null;
  sessionKey = null;
  await chrome.storage.session.remove(SESSION_KEY);
  await chrome.alarms.clear(AUTOLOCK_ALARM);
  chrome.runtime.sendMessage({ type: 'EVENT_LOCKED' }).catch(() => {});
}

/* ---------------- 保险库生命周期 ---------------- */

async function status() {
  const file = await getFile();
  const bag = await chrome.storage.session.get(SESSION_KEY);
  return { hasVault: !!file, unlocked: !!bag[SESSION_KEY], settings: await getSettings() };
}

async function setup(password) {
  if (String(password || '').length < 6) throw new Error('主密码至少 6 位');
  if (await getFile()) throw new Error('保险库已存在');
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt, PBKDF2_ITER);
  vault = emptyVault();
  sessionKey = key;
  const file = {
    v: 1,
    kdf: { algo: 'PBKDF2-SHA256', iter: PBKDF2_ITER, salt: b64(salt) },
    blob: await encryptJSON(key, vault),
    createdAt: Date.now(),
  };
  await chrome.storage.local.set({ [FILE_KEY]: file });
  await chrome.storage.session.set({ [SESSION_KEY]: { key: await exportRawKey(key) } });
  await resetAutoLock();
  return { ok: true };
}

async function unlock(password) {
  const file = await getFile();
  if (!file) throw new Error('保险库不存在');
  const key = await deriveKey(password, Uint8Array.from(atob(file.kdf.salt), (c) => c.charCodeAt(0)), file.kdf.iter);
  let data;
  try {
    data = await decryptJSON(key, file.blob);
  } catch {
    throw new Error('主密码不正确');
  }
  vault = data;
  sessionKey = key;
  await chrome.storage.session.set({ [SESSION_KEY]: { key: await exportRawKey(key) } });
  await resetAutoLock();
  return { ok: true };
}

async function list() {
  await ensure();
  await resetAutoLock();
  return {
    groups: vault.groups.map((g) => ({ ...g })),
    entries: vault.entries.map((e) => {
      const { password, ...rest } = e;
      return { ...rest, hasPassword: !!password };
    }),
    settings: await getSettings(),
  };
}

/* ---------------- 条目与分组 ---------------- */

async function saveEntry(payload) {
  await ensure();
  const now = Date.now();
  let entry = payload.id ? vault.entries.find((e) => e.id === payload.id) : null;
  if (!entry) {
    entry = {
      id: uid('e'),
      title: '',
      url: '',
      origin: '',
      username: '',
      password: '',
      note: '',
      groupId: null,
      autoSubmit: false,
      sel: { user: '', pass: '', submit: '' },
      createdAt: now,
      updatedAt: now,
    };
    vault.entries.unshift(entry);
  }
  if (payload.title !== undefined) entry.title = String(payload.title).trim().slice(0, 120);
  if (payload.url !== undefined && payload.url !== '') {
    entry.url = normalizeUrl(payload.url);
    entry.origin = new URL(entry.url).origin;
  }
  if (payload.username !== undefined) entry.username = String(payload.username);
  if (payload.note !== undefined) entry.note = String(payload.note);
  if (payload.groupId !== undefined) entry.groupId = payload.groupId || null;
  if (payload.autoSubmit !== undefined) entry.autoSubmit = !!payload.autoSubmit;
  if (payload.sel !== undefined) entry.sel = { user: '', pass: '', submit: '', ...payload.sel };
  if (typeof payload.password === 'string') entry.password = payload.password;
  if (!entry.title && entry.url) entry.title = new URL(entry.url).hostname;
  entry.updatedAt = now;
  await persist();
  const { password, ...rest } = entry;
  return { ...rest, hasPassword: !!password };
}

async function deleteEntry(id) {
  await ensure();
  vault.entries = vault.entries.filter((e) => e.id !== id);
  await persist();
  return { ok: true };
}

async function reveal(id) {
  await ensure();
  await resetAutoLock();
  const entry = vault.entries.find((e) => e.id === id);
  if (!entry) throw new Error('条目不存在');
  return { password: entry.password || '' };
}

async function addGroup(name) {
  await ensure();
  const clean = String(name || '').trim().slice(0, 40);
  if (!clean) throw new Error('分组名不能为空');
  if (vault.groups.some((g) => g.name === clean)) throw new Error('分组已存在');
  const group = { id: uid('g'), name: clean };
  vault.groups.push(group);
  await persist();
  return group;
}

async function renameGroup(id, name) {
  await ensure();
  const group = vault.groups.find((g) => g.id === id);
  if (!group) throw new Error('分组不存在');
  const clean = String(name || '').trim().slice(0, 40);
  if (!clean) throw new Error('分组名不能为空');
  group.name = clean;
  await persist();
  return group;
}

async function deleteGroup(id) {
  await ensure();
  vault.groups = vault.groups.filter((g) => g.id !== id);
  vault.entries.forEach((e) => {
    if (e.groupId === id) e.groupId = null;
  });
  await persist();
  return { ok: true };
}

/* ---------------- 打开 / 打开并登录 ---------------- */

function waitComplete(tabId, timeoutMs) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      chrome.tabs.onUpdated.removeListener(onUpdated);
      clearTimeout(timer);
      resolve();
    };
    const onUpdated = (id, info) => {
      if (id === tabId && info.status === 'complete') finish();
    };
    chrome.tabs.onUpdated.addListener(onUpdated);
    const timer = setTimeout(finish, timeoutMs);
    chrome.tabs
      .get(tabId)
      .then((tab) => {
        if (tab.status === 'complete') finish();
      })
      .catch(finish);
  });
}

// 有些站点登录前会先跳转（meta refresh / 302），要等 URL 稳定下来再判断域名
async function waitStableUrl(tabId, stableMs = 500, maxMs = 5000) {
  const started = Date.now();
  let last = null;
  let since = Date.now();
  while (Date.now() - started < maxMs) {
    let url = '';
    try {
      url = (await chrome.tabs.get(tabId)).url || '';
    } catch {
      return last || '';
    }
    if (url !== last) {
      last = url;
      since = Date.now();
    } else if (Date.now() - since >= stableMs) {
      return last;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  return last || '';
}

async function findTabByOrigin(origin) {  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (!tab.url) continue;
    try {
      if (new URL(tab.url).origin === origin) return tab;
    } catch {
      /* ignore */
    }
  }
  return null;
}

async function openEntry(id, withLogin) {
  await ensure();
  const entry = vault.entries.find((e) => e.id === id);
  if (!entry) throw new Error('条目不存在');
  const targetOrigin = entry.origin || new URL(normalizeUrl(entry.url)).origin;

  let tab = await findTabByOrigin(targetOrigin);
  if (tab) {
    const patch = { active: true };
    if (withLogin && tab.url !== entry.url) patch.url = entry.url;
    await chrome.tabs.update(tab.id, patch);
    if (tab.windowId) await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
  } else {
    tab = await chrome.tabs.create({ url: entry.url, active: true });
  }

  if (!withLogin) return { opened: true, filled: false };

  await waitComplete(tab.id, 25000);
  const settledUrl = await waitStableUrl(tab.id);
  const current = await chrome.tabs.get(tab.id);
  let currentOrigin = '';
  try {
    currentOrigin = new URL(settledUrl || current.url).origin;
  } catch {
    /* ignore */
  }
  if (currentOrigin !== targetOrigin) {
    return { opened: true, filled: false, reason: 'origin-mismatch', landed: currentOrigin };
  }

  try {
    const frames = await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      func: fillInPage,
      args: [
        {
          username: entry.username || '',
          password: entry.password || '',
          sel: entry.sel || {},
          autoSubmit: !!entry.autoSubmit,
        },
      ],
    });
    const hit = (frames || []).find((f) => f && f.result && f.result.filled);
    if (!hit) return { opened: true, filled: false, reason: 'no-field' };
    return { opened: true, filled: true, submitted: !!hit.result.submitted };
  } catch (err) {
    return { opened: true, filled: false, reason: 'inject-failed', message: String(err && err.message) };
  }
}

/* ---------------- 导入导出 ---------------- */

async function exportVault() {
  const file = await getFile();
  if (!file) throw new Error('保险库不存在');
  const stamp = new Date().toISOString().slice(0, 10);
  return {
    filename: `vault-${stamp}.json`,
    content: JSON.stringify(file, null, 2),
  };
}

async function importVault(text) {
  let parsed;
  try {
    parsed = JSON.parse(String(text));
  } catch {
    throw new Error('文件不是有效的 JSON');
  }
  if (!parsed || !parsed.blob || !parsed.kdf || !parsed.kdf.salt) {
    throw new Error('不是本工具导出的保险库文件');
  }
  await chrome.storage.local.set({ [FILE_KEY]: parsed });
  await lock();
  return { ok: true };
}

async function wipe() {
  await chrome.storage.local.remove([FILE_KEY, SETTINGS_KEY]);
  await lock();
  return { ok: true };
}

/* ---------------- 消息路由 ---------------- */

const handlers = {
  status: () => status(),
  setup: (m) => setup(m.password),
  unlock: (m) => unlock(m.password),
  lock: () => lock().then(() => ({ ok: true })),
  list: () => list(),
  saveEntry: (m) => saveEntry(m.entry || {}),
  deleteEntry: (m) => deleteEntry(m.id),
  reveal: (m) => reveal(m.id),
  addGroup: (m) => addGroup(m.name),
  renameGroup: (m) => renameGroup(m.id, m.name),
  deleteGroup: (m) => deleteGroup(m.id),
  openEntry: (m) => openEntry(m.id, !!m.withLogin),
  exportVault: () => exportVault(),
  importVault: (m) => importVault(m.text),
  wipe: () => wipe(),
  saveSettings: (m) => saveSettings(m.patch || {}),
  openManager: () => openManagerPage().then(() => ({ ok: true })),
};

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const handler = handlers[message && message.type];
  if (!handler) return false;
  Promise.resolve()
    .then(() => handler(message))
    .then((data) => sendResponse({ ok: true, data }))
    .catch((err) => sendResponse({ ok: false, error: String((err && err.message) || err) }));
  return true;
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === AUTOLOCK_ALARM) lock();
});

async function openManagerPage() {
  const url = chrome.runtime.getURL('manager.html');
  const tabs = await chrome.tabs.query({ url });
  if (tabs.length) {
    await chrome.tabs.update(tabs[0].id, { active: true });
    await chrome.windows.update(tabs[0].windowId, { focused: true }).catch(() => {});
    return;
  }
  await chrome.tabs.create({ url });
}

chrome.commands.onCommand.addListener((command) => {
  if (command === 'open-manager') openManagerPage();
});

chrome.runtime.onInstalled.addListener(async (details) => {
  if (details.reason === 'install') openManagerPage();
});
