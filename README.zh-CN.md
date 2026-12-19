# ApiDesk

[English](README.md) · [MIT](LICENSE)

ApiDesk 是一次发送一个 HTTP/1.1 请求的本地工作台。默认编译 Rust 库，启用 `desktop` 功能可构建 Windows、Linux 和 macOS 的 Tauri 应用。

![浅色窗口中的请求与响应](docs/zh-response.png)

## 发送请求

1. 选择 GET、POST、PUT、PATCH、DELETE、HEAD 或 OPTIONS，输入 HTTPS 地址或本机回环 HTTP 地址。只调用你有权限使用的接口。启动时不发送请求。
2. 在参数与请求头中分别填写名称和值。参数允许同名，自动编码。客户端负责目标主机和报文长度，拒绝重复及连接控制类请求头。除 GET、HEAD 外可以填写 JSON 正文。提供正文时默认内容类型为 application/json。
3. 选择超时时间，按 Ctrl+Enter（macOS 上按 ⌘ Return） 或点「发送」。点击「取消」或按 Esc 可停止等待。服务器可能已收到请求，取消和超时都无法撤销服务器上的操作。
4. 检查状态码、耗时、响应大小、正文或 JSON 预览和常用响应头。格式化可能改变键顺序、重复键和数字精度，点击「原文」查看原始文本。响应只按文字显示。
5. 「清空」需要确认。「设置…」可切换简体中文、英文和跟随系统。Windows 和 Linux 使用 Ctrl+,，macOS 使用「ApiDesk → 设置…」或 ⌘, 打开可重复使用的单一设置窗口。关闭设置会保留当前请求，关闭主窗口结束会话。

![设置中的语言选项](docs/zh-settings.png)

截图使用合成数据，展示 Windows 风格的设置对话框。macOS 设置窗口有独立标题，不能最小化或最大化。

## 限制与隐私

- 仅保存语言选择。没有请求历史、Cookie 存储和后台服务。请求和响应在当前会话内可见，常见敏感字段按名称做视觉遮挡。这里不适合保存密钥。服务器可能回显敏感内容。不要把凭据放在网址中，分享屏幕前请清空内容。
- HTTPS 由 rustls 校验证书链和主机名。Windows 从 ROOT 证书库只读获取信任锚，Linux 和 macOS 依次尝试 `/etc/ssl/certs/ca-certificates.crt`、`/etc/pki/tls/certs/ca-bundle.crt` 及 `/etc/ssl/cert.pem`，选择首个能读取有效信任锚的系统 PEM 文件。均不可用时 HTTPS 请求失败。不会导入 macOS 钥匙串的自定义信任设置。没有关闭校验开关。Windows 企业证书策略和吊销检查的完整一致性未验证。明文 HTTP 仅限回环，localhost 固定连接 127.0.0.1。
- 不跟随跳转。每次独立连接，不自动重试，不读代理配置。仅显示部分常用响应头的值。二进制内容或已编码的响应不进行解码。
- 每个 Desk 一次一个请求。网址最长 8 KiB，参数和请求头各 32 行，自定义请求头 16 KiB，JSON 256 KiB。响应流式读取，上限 1 MiB，预览 128 KiB，32 KiB 以内的 JSON 可格式化。界面超时范围为 1 至 60 秒，默认 10 秒。
- 本阶段尚不支持集合、环境管理、脚本、凭证保管、自动认证、代理和批量执行。需要这些能力时请继续使用原客户端。

## 构建与验证

需要 Rust stable 和 Node.js，桌面版还需对应的 Tauri 构建环境，Windows 需要 WebView2。生成 WebView2Loader.dll 时需与 ApiDesk.exe 放在一起。下面的测试仅使用合成数据和临时回环连接。浏览器测试模拟原生命令，需要已有的 Playwright 和 Chromium，必要时通过 APIDESK_PLAYWRIGHT 指向已有模块，通过 APIDESK_CHROME 指向已安装的 Chrome。

```sh
cargo test --locked --offline --release --lib
node tests/messages.cjs
node tests/ui.cjs
cargo build --locked --offline --release --features desktop
```

核心公开 `Desk::send(id, draft)`、`Desk::cancel(id)` 和 `Reply`。共享同一个 Desk，按请求使用不同编号。错误键对应 ui/messages.js 的中英文文案。没有提供自定义证书或传输替换接口。

## 离线复现与打包

每份 README 的两张界面图使用固定合成数据。已有 Chrome 和 Playwright 时，在仓库根目录运行 `node tests/ui.cjs --readme`，脚本会先检查两种语言和浅深色布局，再更新四张 PNG 及其哈希。运行 `node tests/docs.cjs` 可离线核对随包图片与版本。不同设备的字体渲染可能略有差异。

Windows 原生测试使用干净的构建目录。辅助脚本在 target/native-fixture 生成独立副本，采用专用标识和隐藏窗口。测试命令仅存在于测试程序。它在临时回环端口交换合成数据，WebView2 使用工作目录内的独立配置，不需要真实接口或修改系统证书。

```powershell
node tests/native/prepare.cjs
cargo build --manifest-path target/native-fixture/Cargo.toml --target-dir target --locked --offline --release --features desktop --bin ApiDeskNativeSmoke
node tests/native/run.cjs target/release/ApiDeskNativeSmoke.exe
```

当本机已有对应依赖和 Windows 编译工具链，可执行以下命令制作单个便携压缩包。脚本检查程序名称和版本，需要新的输出目录。压缩包包含程序、构建时生成的加载库、中英说明、界面截图及许可声明。解压前请用 SHA256SUMS.txt 验证压缩包。构建未签名。

```powershell
cargo build --locked --offline --release --features desktop --bin ApiDesk
node scripts/notices.cjs x86_64-pc-windows-msvc
./scripts/package.ps1
```

## 桌面端成品

主分支、桌面移植分支、拉取请求、手动任务及版本标签均触发检查。仅推送与应用版本一致的正式标签，才在四包都通过后发布成品和 `SHA256SUMS.txt`。解压前请核对相应校验值。可运行 `node tests/mac-settings.cjs`，在 Chromium 内模拟 macOS 设置窗口的原生事件。

| 平台 | 压缩包后缀 | 要求及限制 |
|---|---|---|
| Windows x64 | `windows-x64.zip` | 整包解压后运行 ApiDesk.exe。需要 WebView2。未签名。 |
| Linux x64 | `linux-x64.tar.gz` | 在 Ubuntu 24.04 上构建，运行需要兼容的 GTK 3 桌面、WebKitGTK 4.1 和系统 CA 证书。解压后运行 `./ApiDesk/ApiDesk`。 |
| macOS Apple 芯片 | `macOS-arm64.zip` | 在兼容的 Mac 上打开 ApiDesk.app。仅临时签名，未经 Apple 公证。系统策略可能限制启动。 |
| macOS Intel | `macOS-x86_64.zip` | 使用 Intel 架构包。签名和启动限制同上。 |

在对应平台使用 Rust stable 和 Node.js 构建。macOS 需要 Xcode 命令行工具。Ubuntu 需要 `libwebkit2gtk-4.1-dev`、`libxdo-dev`、`libssl-dev`、`libayatana-appindicator3-dev`、`librsvg2-dev` 和 `ca-certificates`。打包前使用干净的输出目录，离线命令需要已有依赖缓存。

```sh
cargo build --locked --offline --release --features desktop --bin ApiDesk
node scripts/notices.cjs "$(rustc -vV | sed -n 's/^host: //p')"
bash scripts/unix-package.sh
```

每个包包含对应平台依赖声明和双语说明，系统库由宿主环境提供。原生 CI 与真机使用需分别验收。切换版本前先结束请求并关闭程序。将校验过的新包解压到单独目录，保留旧压缩包便于回退。仅语言选择持久保存。当前未提供手机端。
