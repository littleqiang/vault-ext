# 网址与账号保险库 · Vault Ext

> 本地加密、零联网的 Chrome 扩展。收藏常用网址与登录账号，按分组归类，一键「打开并登录」。

一个不依赖服务器、不联网、不引入任何第三方脚本的轻量密码管理器。整个保险库以 AES-256-GCM 加密保存在本机浏览器里，主密码只用于派生密钥，不落盘、不上传。

- **零网络请求**：扩展自身不发起任何网络访问，数据只存在 `chrome.storage.local`
- **一个文件就是全部**：没有构建步骤、没有 npm 依赖，克隆下来直接「加载已解压的扩展程序」即可用
- **Manifest V3**，原生 ES Module + Vanilla JS

## 截图

| 按分组排列的卡片视图 | 深色模式 |
| --- | --- |
| ![管理页](docs/screenshots/manager-grouped.png) | ![深色模式](docs/screenshots/manager-dark.png) |

| 条目详情 | 工具栏弹窗 |
| --- | --- |
| ![详情](docs/screenshots/manager-light.png) | ![弹窗](docs/screenshots/popup.png) |

## 功能

- **网址 + 账号密码**：名称、网址、账号、密码、备注，输入即自动保存
- **分组**：左侧新建 / 双击改名 / 悬停删除；条目可**拖拽**归组；卡片按分组分区块展示，区块标题吸顶
- **一键打开并登录**：打开网址 → 等页面加载稳定 → 注入填表脚本；可选「填写后自动点登录」
- **重命名**：列表卡片里双击标题就地改，详情页直接改
- **搜索**：名称 / 网址 / 账号 / 备注，`Ctrl+K` 聚焦，结果仍按分组分块
- **显示明文**：密码默认遮蔽，点「显示」才解密；「复制」写入剪贴板
- **自动锁定**：默认 30 分钟，可调 5/15/30/60 分钟或关闭；关浏览器必锁
- **导入导出**：加密 JSON 备份，换机器可恢复
- **深色 / 浅色**跟随系统

快捷键：`Alt+Shift+V` 打开管理页，`Ctrl+K` 聚焦搜索，双击标题重命名。

## 安装

1. 克隆仓库

   ```bash
   git clone git@github.com:littleqiang/vault-ext.git
   ```

2. 打开 `chrome://extensions/`，右上角开启「开发者模式」
3. 点「加载已解压的扩展程序」，选择仓库根目录
4. 固定到工具栏，首次打开设置**主密码**

不想 clone 的话，也可以从 [Releases](https://github.com/littleqiang/vault-ext/releases) 下载最新的 zip，解压后加载解压出的文件夹。

无需 `npm install`，无需打包。

## 使用

| 操作 | 说明 |
| --- | --- |
| 新建条目 | 右上角「+ 新增」，填完自动保存 |
| 打开 | 只打开网址 |
| 打开并登录 | 打开网址 → 自动填账号密码（可勾选「填写后自动点登录」） |
| 重命名 | 卡片里双击标题；或改详情页输入框 |
| 分组 | 左侧「+ 新建」；把条目拖到分组上；双击分组名改名；悬停 `×` 删除 |
| 显示密码 | 密码框旁「显示」，点击才解密 |
| 备份 | 左下「导出」得到加密 JSON，「导入」可恢复 |

## 工作原理

```
管理页 (manager.html)
      │  chrome.runtime.sendMessage
      ▼
后台 service worker ──► chrome.storage.local（整库密文）
      │  chrome.scripting.executeScript({ func: fillInPage })
      ▼
目标网页 DOM（仅当 origin 与条目网址完全一致）
```

1. 管理页只发消息，**不接触密钥**；加解密、锁定计时都在后台
2. 点「打开并登录」后，后台复用或新建标签页，等 URL 稳定，**校验 origin 严格相等**才注入
3. 填表用原生 `value` setter + 派发 `input`/`change` 事件，React / Vue 的双向绑定也能读到值
4. 不是常驻 content script —— 只在用户主动点击时才往目标页注入，其余时间任何网页都碰不到这个扩展

## 安全设计

| 项 | 做法 |
| --- | --- |
| 加密 | AES-256-GCM，整库单密文，每次保存重新生成 IV |
| 密钥派生 | PBKDF2-SHA256，310,000 次迭代，16 字节随机 salt |
| 密钥存放 | 只在后台内存 + `chrome.storage.session`（纯内存，关闭浏览器即失效） |
| 主密码 | 从不落盘，也不存哈希；解密失败即视为密码错误 |
| 自动填充 | 目标页 origin 必须与条目网址完全一致，跳转其他域名（如 SSO）直接放弃 |
| 密码下发 | 只在点击「显示」时按需解密单条，列表数据不含密码 |
| 外部依赖 | 无。不引 CDN、不发网络请求、不使用远程代码 |

⚠️ **主密码无法找回**。忘记只能「清空重建」，建议设好后立刻导出一份备份。

## 已知限制

- **扫码 / 短信验证码 / Passkey / 企业 SSO** 这类登录无法自动填，只能打开页面后手动操作
- 表单识别不到时，展开详情页「高级：自定义选择器」，手填账号框 / 密码框 / 登录按钮的 CSS 选择器
- 银行、政务类站点常检测自动化行为，填了也可能提交失败
- 登录页在**跨域 iframe** 中且域名与条目不同时，出于安全会拒绝填写
- 只适合个人在**自己的设备**上使用；`chrome.storage.local` 不防能读取你系统用户目录的人，主密码加密是唯一屏障

## 开发

改代码后到 `chrome://extensions/` 点扩展卡片上的刷新按钮即可生效；后台改动会重载 service worker。

重新生成图标（纯 Python，无第三方依赖）：

```bash
python tools/make_icons.py
```

### 目录结构

```
manifest.json       扩展清单（MV3）
background.js       后台：加解密、自动锁定、打开与填表编排、消息路由
lib/crypto.js       PBKDF2 + AES-GCM 封装
lib/fill.js         注入页面的填表逻辑（自包含，可被序列化）
lib/api.js          页面调用后台的统一入口
manager.html/js     管理页（三栏：分组 / 卡片列表 / 详情）
popup.html/js       工具栏弹窗（搜索 + 快速打开）
ui.css              主样式，跟随系统深浅色
popup.css           弹窗补充样式
tools/make_icons.py 生成 16/32/48/128 图标
docs/screenshots/   README 用截图
```

### 什么没做（欢迎 PR）

- TOTP / 二次验证码
- 多设备同步（当前刻意保持零后端）
- 剪贴板定时清除（需要 `clipboardRead`，会扩大权限面）
- 主密码修改（需整库重加密）

## 权限说明

| 权限 | 用途 |
| --- | --- |
| `storage` | 保存加密保险库与设置 |
| `scripting` | 在你点击「打开并登录」时向目标页注入填表脚本 |
| `tabs` | 复用已打开的同源标签页、等待页面加载完成 |
| `host_permissions: <all_urls>` | 让填表脚本能作用于任意站点；注入前必校验 origin |
| `clipboardWrite` | 复制账号 / 密码 |
| `favicon` | 卡片上显示站点图标 |
| `alarms` | 自动锁定计时 |

扩展本身不发起任何网络请求。若想进一步收窄权限，可把 `<all_urls>` 换成 `optional_host_permissions`，代价是每个新站点首次使用都要手动授权。

## 隐私

不上传、不收集、不统计。详见 [PRIVACY.md](PRIVACY.md)。

## 许可证

[MIT](LICENSE)

## 免责声明

本项目为个人自用工具，按「现状」提供，不附带任何担保。密码数据的安全性最终取决于你的主密码强度与设备安全。请自行做好备份（导出加密 JSON），因忘记主密码、浏览器数据被清除或设备丢失造成的数据损失无法恢复。

---

### English

A local-first Chrome extension for saving bookmarked URLs together with their login credentials. The whole vault is encrypted with AES-256-GCM (key derived from your master password via PBKDF2-SHA256, 310k iterations) and stored in `chrome.storage.local`. No server, no network requests, no third-party dependencies, no build step — clone and load unpacked.

Features: single-level groups with drag-and-drop, card grid grouped by folder, inline rename, search, one-click **open & autofill** (injects a fill script only on user action, and only when the tab's origin strictly matches the saved URL), auto-lock, encrypted export/import.

Licensed under MIT.
