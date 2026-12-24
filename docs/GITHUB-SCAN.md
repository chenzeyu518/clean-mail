# GitHub 扫描记录（2026-12-24）

做之前扫过的现成项目，用了什么、没用什么、为什么。

| 项目 | 许可 | 结论 |
|---|---|---|
| K-9 Mail / Thunderbird for Android | Apache-2.0 | 安卓端最成熟的开源邮件底子，统一收件箱、IMAP IDLE 推送都现成。但只有安卓、Kotlin 原生，苹果端还得另写一套；fork 它等于维护两个代码库。没拿代码，只确认了「IMAP IDLE + 前台服务」是安卓推送的正道。 |
| FairEmail | GPL-3.0 | 功能最全、隐私细，同样只有安卓。GPL 对以后闭源收费不友好，界面密度也不符合「简洁明了」。没用。 |
| Roundcube | GPL-3.0 | 自建 webmail 老牌，单账号、界面旧、要 PHP+数据库。只参考三栏布局。 |
| SnappyMail | AGPL-3.0 | 轻快干净，但 AGPL 收费不友好。没碰代码。 |
| Cypht | LGPL-2.1 | 多账号聚合思路对路，插件架构太重，MVP 用不上。 |
| Amail（MRJOAK2007/Amail） | MIT | 2026-12-21 新仓、0 star、只有安卓，成熟度低，**不整仓复制、不拿代码**。只借思路：多账号聚合收件箱、填地址自动认服务商、端侧发件人风险分析、星标/置顶/全部已读、深色主题。它的「手机直连、无中转」是我们的长期路线，当前自托管中转先行并在 README 写明。 |
| Loupe（BuenGenio/loupe，loupe.mx） | MPL-2.0 | Flutter 双端、13 包契约分层、加密本地库（drift+FTS5+sqlite3mc）、确定性 ID、离线队列、2100+ 测试。**不拿代码**（MPL 逐文件传染且栈不同），借规则：本地缓存加密、account/folder/UIDVALIDITY/UID 做稳定 ID、发信离线队列、接口契约先行、iOS 无长连接要明说。落地见 docs/ARCHITECTURE.md。 |
| Capacitor | MIT | **用了它的方案**：一套 Web 界面套安卓/iOS 壳。配置在 `capacitor.config.ts`，构建步骤见 RELEASE.md。 |
| Flutter | BSD-3 | 跨端正统方案，但这台机器没装 Flutter SDK，且邮件协议层（IMAP）生态里没有成熟包，最后还是要自己写或桥原生。PWA 先行验证手感，量大了再迁。 |

最终路线：自写零依赖 PWA + Node IMAP/SMTP 后端，
界面一份代码跑安卓、苹果、电脑。真要上架再套 Capacitor 壳。
