# ApiDesk

[简体中文](README.zh-CN.md) · [MIT](LICENSE)

ApiDesk is a single-request HTTP/1.1 workbench. The default target is the Rust library. The `desktop` feature builds the Tauri application for Windows, Linux and macOS.

![Request and response in a compact dark window](docs/en-response.png)

## Send a request

1. Select GET, POST, PUT, PATCH, DELETE, HEAD or OPTIONS. Enter an HTTPS URL or an HTTP loopback URL. Use only endpoints you are authorized to call. The app sends nothing on launch.
2. Add query parameters and headers as separate name and value fields. Repeated query keys are supported. The client encodes parameters, sets the destination host and handles framing. Duplicate and connection headers are rejected. For a JSON body choose a method other than GET or HEAD. The default content type for a nonempty body is application/json.
3. Choose a timeout. Press Ctrl+Enter (⌘ Return on macOS) or **Send**. Cancel with **Cancel** or Esc. Cancellation and timeout stop local waiting and cannot undo work already received by the server.
4. Inspect the status, elapsed time, response size, text or JSON preview and selected headers. For formatted JSON use **Raw** to check the original spelling, keys and number precision. Responses are rendered as text only.
5. **Clear** asks for confirmation. **Settings…** (Ctrl+, on Windows and Linux) switches between English, Simplified Chinese and the system language. On macOS use **ApiDesk → Settings…** or ⌘, to open one reusable window. Closing settings keeps your current request. Closing the main window ends the session.

![Settings with a language selector](docs/en-settings.png)

The screenshots use synthetic data and show the Windows-style settings dialog. The macOS window has its own title and no minimize or maximize actions.

## Boundaries

- The program saves only your language preference. It has no request history, cookie jar or background service. Request and response data remain visible in the active session. Secret-like field names receive visual masking. This is not a secret store. Servers may echo sensitive information. Keep credentials out of URLs. Clear the session before sharing your screen.
- HTTPS uses rustls hostname and chain validation. Windows reads the ROOT store, while Linux and macOS use the first readable PEM bundle with usable roots from `/etc/ssl/certs/ca-certificates.crt`, `/etc/pki/tls/certs/ca-bundle.crt` or `/etc/ssl/cert.pem`. HTTPS fails if none is available. Custom macOS Keychain trust settings are not imported. There is no insecure mode. This prototype does not claim parity with all Windows enterprise certificate or revocation policies. Plain HTTP is restricted to loopback. Localhost connects directly to 127.0.0.1.
- Redirects are returned without following them. A request uses a fresh connection, no automatic retry and no proxy configuration. Only selected response header values are displayed. Binary or encoded content is not decoded.
- One active request per Desk. URLs up to 8 KiB. Up to 32 parameter and 32 header rows, 16 KiB custom headers and 256 KiB JSON. The body is read incrementally up to 1 MiB with a 128 KiB preview. JSON up to 32 KiB may be formatted. The desktop timeout range is 1–60 seconds, default 10 seconds.
- Collections, environments, scripts, credentials, automatic authentication, proxy support and bulk execution are outside this first stage. Keep your existing client for those tasks.

## Build and verify

Use Rust stable and Node.js. Desktop builds require Tauri prerequisites for each platform, including WebView2 on Windows. Keep WebView2Loader.dll beside ApiDesk.exe when generated. The tests below use synthetic ephemeral loopback sockets only. The browser tests mock native calls and require an existing Playwright installation with Chromium. Set APIDESK_PLAYWRIGHT to an existing Playwright module and APIDESK_CHROME to an installed Chrome path when needed.

```sh
cargo test --locked --offline --release --lib
node tests/messages.cjs
node tests/ui.cjs
cargo build --locked --offline --release --features desktop
```

The library exposes `Desk::send(id, draft)`, `Desk::cancel(id)` and `Reply`. Use one shared Desk and distinct request IDs. Map errors through the bilingual keys in ui/messages.js. No custom certificate or transport overrides are exposed.

## Offline reproduction and packaging

The two interface examples in each README use fixed synthetic data. With an existing Chrome and Playwright available, run `node tests/ui.cjs --readme` from the repository root. The script checks the light and dark layouts in both languages before replacing the four PNG files and their recorded hashes. Run `node tests/docs.cjs` to check the shipped images and release version offline. Font rendering can vary between hosts.

For a native Windows smoke test, use a clean test build directory. The helper creates a separate copy under target/native-fixture with a distinct identifier and a hidden window. Only the test executable contains the fixture commands. It exchanges synthetic data on an ephemeral loopback socket and puts its WebView2 profile in a dedicated work directory. No real endpoints or system certificate changes are required.

```powershell
node tests/native/prepare.cjs
cargo build --manifest-path target/native-fixture/Cargo.toml --target-dir target --locked --offline --release --features desktop --bin ApiDeskNativeSmoke
node tests/native/run.cjs target/release/ApiDeskNativeSmoke.exe
```

With the corresponding crates and Windows toolchain already available, build the production executable and the single portable archive locally. The packaging step expects a new output directory and checks the application's product name and version. The archive includes the executable, loader when generated, bilingual documentation, screenshots and license notices. Verify the ZIP against SHA256SUMS.txt before extracting. The build is unsigned.

```powershell
cargo build --locked --offline --release --features desktop --bin ApiDesk
node scripts/notices.cjs x86_64-pc-windows-msvc
./scripts/package.ps1
```

## Desktop packages

CI runs on main, the desktop integration branch, pull requests, manual runs and version tags. Only a pushed stable tag matching the app version publishes all four archives and `SHA256SUMS.txt`. Verify the archive against this file before extraction. The macOS settings bridge can be tested with `node tests/mac-settings.cjs`. That test simulates native events in Chromium.

| Platform | Archive | Requirements and limits |
|---|---|---|
| Windows x64 | `windows-x64.zip` | Extract the folder and open ApiDesk.exe. Requires WebView2. The archive is unsigned. |
| Linux x64 | `linux-x64.tar.gz` | Built on Ubuntu 24.04. Use a compatible GTK 3 desktop, WebKitGTK 4.1 and system CA certificates. Extract and run `./ApiDesk/ApiDesk`. |
| macOS Apple silicon | `macOS-arm64.zip` | Open ApiDesk.app on a compatible Mac. Ad hoc signature only. No Apple notarization. System policy can prevent launch. |
| macOS Intel | `macOS-x86_64.zip` | Select the Intel build. The same signature and policy limits apply. |

Build on the corresponding host with Rust stable, Node.js and Xcode Command Line Tools on macOS. On Ubuntu install `libwebkit2gtk-4.1-dev`, `libxdo-dev`, `libssl-dev`, `libayatana-appindicator3-dev`, `librsvg2-dev` and `ca-certificates`. Start with a clean package directory and cached crates for offline commands.

```sh
cargo build --locked --offline --release --features desktop --bin ApiDesk
node scripts/notices.cjs "$(rustc -vV | sed -n 's/^host: //p')"
bash scripts/unix-package.sh
```

Each package includes platform-specific dependency notices and bilingual documentation. System libraries stay on the host. Check native CI and device testing separately. To change versions, close the application after finishing a request. Extract a verified package into a separate directory and keep the previous package for rollback. Only the language preference persists. This project has no mobile builds.
