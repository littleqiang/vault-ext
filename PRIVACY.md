# 隐私政策 / Privacy Policy

最后更新：2026-12-02

## 中文

### 一句话

这个扩展不联网。你的所有数据只存在你自己电脑上的浏览器里，开发者无法访问，也没有任何服务器。

### 收集哪些数据

只保存在本机 `chrome.storage.local`，**不传输、不上传**：

| 数据 | 用途 | 存放位置 |
| --- | --- | --- |
| 条目信息（名称、网址、账号、密码、备注、分组） | 核心功能：记录并填充登录信息 | 加密后的保险库密文 |
| 设置（自动锁定分钟数） | 行为偏好 | 本机 |
| 主密码 | 仅用于派生加密密钥 | **不保存**，只存在于内存 |

### 不收集什么

不上传浏览历史、不采集访问的网址、不含任何统计或埋点、不接入第三方 SDK、不读取与登录表单无关的页面内容。

扩展自身不发起任何网络请求；全部代码随扩展一同分发，不加载远程脚本。

### 数据保护

- 整库使用 AES-256-GCM 加密，密钥由主密码经 PBKDF2-SHA256（310,000 次迭代）派生
- 解锁后的密钥仅存于 `chrome.storage.session`（内存态），关闭浏览器即失效
- 自动填表前校验页面 origin 与条目网址完全一致，避免密码被跳到其他域名的页面取走

### 数据共享

无。不存在服务端，因此也没有任何第三方能获得你的数据。

### 你的控制权

- 删除单条：详情页「删除此条」
- 清空全部：左下角「清空」（同时删除主密码与所有条目）
- 导出：左下角「导出」，得到一个加密 JSON 文件；该文件同样受主密码保护
- 卸载扩展会一并删除本地数据

### 风险提示

主密码无法找回。若忘记主密码、清除浏览器数据或设备丢失，数据将无法恢复。请自行备份导出的加密文件。

### 联系方式

通过本仓库的 [Issues](https://github.com/littleqiang/vault-ext/issues) 反馈。

---

## English

This extension does not connect to the network. All data lives in `chrome.storage.local` on your own device; the developer has no server and cannot access it.

**Data stored locally only:** vault entries (name, URL, username, password, note, group) encrypted as a single AES-256-GCM blob; the auto-lock setting. The master password is never stored — it is used only to derive the encryption key in memory.

**Not collected:** browsing history, visited URLs, analytics, telemetry, or any page content beyond the login form that is being filled. No third-party SDKs. No remote code.

**Protection:** AES-256-GCM for the whole vault; key derived via PBKDF2-SHA256 with 310,000 iterations and a random salt; the unlocked key is kept in `chrome.storage.session` (memory only); autofill only runs when the tab's origin exactly matches the saved URL.

**Sharing:** none — there is no backend.

**Your control:** delete single entries, wipe the whole vault, or export an encrypted JSON backup from the manager page. Uninstalling the extension removes local data.

**Risk:** the master password cannot be recovered. Without it (or after clearing browser data), the vault is unrecoverable. Keep an exported backup.

**Contact:** open an issue at https://github.com/littleqiang/vault-ext/issues
