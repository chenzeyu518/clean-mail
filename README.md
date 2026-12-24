# 清邮 Clean Mail

简洁、无广告的邮箱。网易（163/126/yeah）、腾讯 QQ/Foxmail、Gmail、
Outlook、Yahoo、iCloud、139、阿里云企业邮，填地址自动认服务商。
多个账号可同时连接，看「全部收件箱」聚合列表，也可单看某个账号。
星标同步到邮箱、置顶只在本机、全部已读、搜索语法
（from: / subject: / is:unread / is:starred / has:attachment）、
本地发件人风险提示（不联网）、深色主题、附件、发信离线队列。
安卓和苹果共用一套界面（PWA + Capacitor 壳，GitHub Actions 双端编译）。

和 Amail 那种「手机直连邮箱服务器」不同：清邮现在是自托管服务
中转（server/ 跑在你自己的机器上），授权码只在服务内存待 30 分钟。
别把 server 部署到不受信任的机器上。直连路线见 docs/ARCHITECTURE.md。

## 跑起来

```bash
node server/server.mjs
# 打开 http://localhost:4173
```

手机上打开同一地址（需部署到带 HTTPS 的服务器或内网穿透），
浏览器菜单里「添加到主屏幕」就是一个 APP 图标，离线能开界面。

接账号：点「＋账号」→ 选邮箱类型 → 填地址和**授权码**（不是登录密码）。
各家开 IMAP、拿授权码的详细步骤、参数表和报错对照，见
[docs/IMPORT-GUIDE.md](docs/IMPORT-GUIDE.md)（网易 163/126、QQ/Foxmail、
Gmail、Outlook）。

授权码只在服务器内存里待 30 分钟会话，不写硬盘、不打日志；
账号地址存在浏览器本地，下次点账号重新输授权码即可。

## Gmail / Outlook OAuth 现状

还没做完。`public/config.js` 的 `gmailClientId` 只是预留配置位，
光填 Client ID 不能登录，「使用 Google 账号登录」和微软 OAuth
的授权跳转、XOAUTH2 认证都还没写。Gmail 现在用应用专用密码走
IMAP，收发一样；Outlook 微软已停用密码登录，OAuth 做完前接不了，
细节在导入教程里写清了。

## 结构

- `public/` 界面（PWA：manifest + service worker，邮件接口永不缓存）
- `public/risk.js` 本地发件人风险判断（纯函数，不联网）
- `public/search.js` 搜索语法解析（纯函数）
- `public/vault.js` 列表的本地加密缓存（AES-GCM，密钥不出设备）
- `server/server.mjs` 本地服务：静态文件 + 会话接口
- `server/imap.mjs` IMAP over TLS 自写客户端（含网易/QQ 需要的 ID 命令）
- `server/smtp.mjs` SMTP over TLS 发信，支持附件
- `capacitor.config.ts` 安卓/iOS 原生壳配置
- `test/` mock IMAP 集成测试 + 纯逻辑单测：`npm test`
- `.github/workflows/build.yml` 安卓 APK + iOS 编译（推到 GitHub 后自动跑）

零运行时依赖，Node 18+ 就能跑。

## 已知缺口

见 `docs/RELEASE.md`：安卓 debug APK 已由 GitHub Actions 编译产出；
iOS 真机包、后台推送、上架审核需要开发者账号和真机环境，
步骤都写在那份文档里。
