# 架构与借鉴规则（2026-12-24）

借 Amail / Loupe 的思路，不拿两家的代码。借了什么、落在哪、没借什么，
写清楚，免得以后误以为已经是直连或全加密。

## 从 Amail 借的

- **多账号聚合**：多个账号同时保持会话，「全部收件箱」并行拉取、
  按日期合并、每封标注收件账号；某个账号失败只在状态行报错，
  不拖垮其他账号。实现在 `public/app.js` 的 sessions Map + loadMessages。
- **填地址认服务商**：域名表自动选类型，服务器地址不用用户记。
  客户端 `DOMAIN_PROVIDER` 与服务端 imap/smtp 两张 HOSTS 表要同步增删。
- **端侧发件人分析**：`public/risk.js` 纯本地规则（品牌显示名配免费
  邮箱、punycode 域名、催促话术），只挂「关注/可疑」徽标并写明理由，
  不联网、不冒充杀毒结论。
- **星标/置顶/全部已读**：星标走 IMAP `\Flagged` 同步到服务器；
  置顶 IMAP 没有通用标记，只存本机并在界面注明；全部已读走
  `UID SEARCH UNSEEN` + `UID STORE`，见 `server/imap.mjs`。
- **深色主题**：跟随系统/浅色/深色三档，CSS 变量一套。

没借：滑动手势、HTML 富文本渲染（我们故意只显纯文本防追踪）、
Material You 动态取色。Amail 是 2026-12-21 的新仓、0 star，
它的实现质量未经验证，所以只借产品思路。

## 从 Loupe 借的

- **加密本地缓存**：列表头用 AES-GCM 加密存 IndexedDB，密钥在设备内
  生成且不可导出（`public/vault.js`）。断网或会话过期时显示缓存并
  明说「可能不是最新」。不缓存正文、不缓存授权码。
- **确定性 ID**：本地 ID = 账号|文件夹|UIDVALIDITY|UID，服务端
  SELECT 时解析 UIDVALIDITY 一并返回。置顶、缓存都挂这个 ID，
  不再靠列表下标。
- **离线队列**：发送失败的纯文本信进本机队列，账号重连后自动重试；
  带附件不入队（体积和隐私都不合适），失败时明说。
- **契约先行**：界面只认 `/api/*` 这组接口（connect/messages/message/
  unseen/flag/read-all/send/logout），协议细节全在 server/。
  以后换直连原生实现，界面层不用重写。
- **明说平台限制**：iOS 没有长连接、推送要中继且与「授权码不落盘」
  冲突，写在 RELEASE.md，不假装能即时推送。

没借：JMAP、Sieve 规则、OpenPGP/S/MIME、日历、全文索引库。
简洁优先，这些等真有用户再说。

## 还差的直连路线

Amail/Loupe 都是手机直接连邮箱服务器，没有中转。清邮现在是
自托管 server 中转：好处是 PWA 一份代码跑三端，代价是 server
必须跑在自己信任的机器上。迁直连要原生壳里写 IMAP/SMTP
（或迁 Flutter 用 enough_mail），凭据进 Keychain/Keystore，
本地库换加密 SQLite + FTS。接口契约已经按这个方向留好，
迁移时主要换 server/ 那一层。
