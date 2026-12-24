# 上架与缺口清单

这台机器没有 Android SDK、没有 Xcode、没有开发者账号，
本地编不了原生包。已备好 GitHub Actions（.github/workflows/build.yml）：
推到 GitHub 后自动出安卓 debug APK，iOS 在 macOS runner 上编
模拟器包验证能编译；真机签名/上架仍要开发者账号，按下面走。
流水线未在真实 GitHub 上跑过，首次运行可能要修小问题。

## 安卓 APK/AAB

```bash
npm install
npx cap add android
# capacitor.config.ts 里 server.url 指向部署好的 HTTPS 服务
npx cap sync
cd android && ./gradlew assembleRelease   # 需要 JDK 17 + Android SDK
```

- 自用分发：assembleDebug 出 APK 直接装，不用上架。
- 上 Google Play：要开发者账号（一次性 $25）、签名 keystore、
  填数据安全表单（声明收集邮箱凭据的用途——我们只存内存，要如实写）。

## 苹果 iOS

```bash
npm install
npx cap add ios
npx cap sync
npx cap open ios   # 必须在 Mac + Xcode 上
```

- 本地没 Mac 编不了，但 GitHub 的 macOS runner 可以编译（流水线已备）；真机安装仍要签名。
- 真机安装要 Apple Developer 账号（$99/年）签名；
  免费账号签名 7 天过期，只能自用测试。
- 上 App Store 还要过审：邮箱类 APP 会查隐私政策 URL、
  账号删除入口、Gmail OAuth 敏感权限的 Google 审核证明。

## 后台推送（现在只有开着 APP 时的轮询提醒）

- 安卓：IMAP IDLE 长连接 + 前台服务（K-9/FairEmail 的做法），
  或 FCM 中继。国内安卓没 GMS，IDLE 前台服务更靠谱，但费电、要保活白名单。
- 苹果：只能走 APNs，必须有一台中继服务器拿着你的授权码
  盯 IMAP 有没有新信，只推「有新信」信号、不存内容。
  这意味着授权码要长期存在服务器上（加密存），和现在
  「只存内存 30 分钟」的设计冲突，上推送前要 BOSS 拍板这个取舍。
- Web Push：service worker 已留 push 处理，差 VAPID 密钥和
  服务器订阅存储，部署 HTTPS 后可加。

## 其他缺口

- 授权码每次会话要重输（安全取舍）。原生壳阶段可用
  Keychain/Keystore 存，输一次即可——需要加 Capacitor 安全存储插件。
- 本地加密缓存只存列表头（发件人/主题/日期），不存正文和授权码；
  密钥是设备内不可导出的 WebCrypto 密钥，防的是缓存文件被单独拷走，
  防不了拿着解锁手机的人。原生阶段换加密 SQLite。
- 置顶只在本机，不同步到邮箱服务器（IMAP 没有通用置顶标记）。
- 离线发件队列只存纯文本，带附件的信发送失败不入队。
- 文件夹只做了收件箱入口（接口已支持 folder 参数，界面没加切换）。
- HTML 邮件只显示纯文本部分，防追踪像素，暂时不渲染富文本。
- 发信附件上限受服务器 12MB 请求限制。
