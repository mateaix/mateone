# 把 MateOne 打成桌面安装包

要给同事试用，先确认对方用的是哪种操作系统和处理器。下面按**在目标系统上构建同架构安装包**来做。以 Apple 芯片的 Mac 为例，最终应拿到能独立打开的 `MateOne.app` 和供拷贝安装的 `.dmg`。Windows 和 Linux 要分别在对应环境构建。

## 开始前准备什么

从 MateOne 仓库根目录执行命令。准备 Node.js 22.12 或更高的兼容版本、npm、Rust 稳定版，以及 [Tauri 的系统依赖](https://v2.tauri.app/start/prerequisites/)。macOS 检查 Xcode 命令行工具，Windows 检查 MSVC 构建工具和 WebView2，Linux 按发行版安装 WebKitGTK 4.1 等开发库。

![图中列出各系统可选的格式。一次构建只生成当前平台选中的格式。](../../../public/diagrams/desktop-build.zh-CN.png)

[SVG](../../../public/diagrams/desktop-build.zh-CN.svg) · [PNG](../../../public/diagrams/desktop-build.zh-CN.png)

```bash
node --version
npm --version
rustc -vV
npm --prefix apps/web ci
npm --prefix apps/desktop install
```

在 `rustc -vV` 的输出里找 `host:`。例如 `aarch64-apple-darwin` 对应 Apple 芯片的 Mac。把这个值记下来，后面编译 Rust 引擎和桌面程序都要用它。发布前再核对 `apps/desktop/src-tauri/tauri.conf.json` 里的产品名、版本和应用标识。

## 先准备随包分发的引擎

桌面主程序叫 `mateone-desktop`，负责窗口和进程管理。真正处理文件、Git 和模型请求的是另一个可执行文件 `mateone`。Tauri 把这个随应用分发的程序叫作 sidecar。这里配置的 `externalBin` 是 `binaries/mateone`，打包前文件名还要带上平台后缀。

以下命令假设使用默认的 Cargo 输出目录。请在同一终端内按顺序执行，看到编译失败时先停下，避免复制上一次留下的旧文件。

**macOS / Linux**

```bash
target=$(rustc -vV | sed -n 's/^host: //p')
cargo build --release --manifest-path rust/Cargo.toml -p mateone-cli --target "$target" &&
mkdir -p apps/desktop/src-tauri/binaries &&
cp "rust/target/$target/release/mateone" "apps/desktop/src-tauri/binaries/mateone-$target"
```

**Windows PowerShell**

```powershell
$target = (rustc -vV | Select-String '^host: ').Line.Substring(6)
cargo build --release --manifest-path rust/Cargo.toml -p mateone-cli --target $target
if ($LASTEXITCODE -ne 0) { throw "Rust build failed" }
New-Item -ItemType Directory -Force -Path apps/desktop/src-tauri/binaries
Copy-Item "rust/target/$target/release/mateone.exe" "apps/desktop/src-tauri/binaries/mateone-$target.exe"
```

Apple 芯片的 Mac 上应出现 `apps/desktop/src-tauri/binaries/mateone-aarch64-apple-darwin`。Windows 的文件名以 `.exe` 结束。**只给旧程序换一个后缀不会改变架构。** 更新了 Rust 引擎后，要重新编译并复制它。

macOS 或 Linux 打包前，先确认复制后的程序可执行并能输出版本号。

```bash
"apps/desktop/src-tauri/binaries/mateone-$target" version
```

## 选择一种安装包格式

只执行当前系统对应的那一段。Tauri 会先运行 Web 构建，把 `apps/web/dist` 嵌入应用。无需同时运行前端开发服务器，也不用把 Java 后端和数据库装进桌面包。

**macOS**

```bash
npm --prefix apps/desktop run build -- --target "$target" --bundles app,dmg
```

**Windows PowerShell**

```powershell
npm --prefix apps/desktop run build -- --target $target --bundles nsis
```

**Linux**

```bash
npm --prefix apps/desktop run build -- --target "$target" --bundles deb
```

示例明确传入了 `--target`，因此产物在 `apps/desktop/src-tauri/target/<目标平台>/release/bundle/`。只有省略 `--target` 并使用默认输出目录时，才去 `target/release/bundle/` 找。

- **macOS**：`macos/MateOne.app` 是应用，`dmg/` 是磁盘镜像。只排查窗口和引擎时可以先用 `--bundles app`。
- **Windows**：`nsis/` 下的安装程序适合逐台试装。团队需要 MSI 时改为 `--bundles msi`，在 `msi/` 找结果。
- **Linux**：示例生成 Debian 系安装包。要生成 AppImage 或 RPM，按发行环境准备相应工具，将格式改成 `appimage` 或 `rpm`。

## 怎样确认安装包能交付

1. 在没有源码目录、没有提前启动 MateOne 服务的测试机上安装。退出开发服务器后，确认工作台仍能打开。
2. 打开「设置 → 通用与外观」。确认四项本机服务都在线，再选一个临时目录，用 `/files` 打开测试文件。模型权重、编程 CLI 和团队账号需要另行准备。
3. 新建一段不含真实资料的测试会话，完全退出应用再重开。按[本地数据](storage.md)检查会话是否仍在。
4. 核对包的架构、签名和完整性。以下命令以 Apple 芯片的 Mac 为例，若目录里有多个版本，请把通配符换成要发布的具体文件名。

```bash
bundle=apps/desktop/src-tauri/target/aarch64-apple-darwin/release/bundle
file "$bundle"/macos/MateOne.app/Contents/MacOS/*
hdiutil verify "$bundle"/dmg/*.dmg
codesign --verify --deep --strict --verbose=2 "$bundle/macos/MateOne.app"
```

`hdiutil verify` 检查镜像本身。即使镜像校验通过，应用仍可能缺少有效签名。若看到 `code has no resources but signature indicates they must be present`，先暂停分发，核对最终应用、内嵌程序和签名顺序，再重新构建。公开分发前还需核对三件事：

- **版本与身份锁死**：公开版需在发布前统一 `tauri.conf.json`、`apps/desktop/package.json`、`rust/Cargo.toml`、`apps/web/package.json` 与 `java/pom.xml` 的版本号并提交 `apps/desktop/package-lock.json`；`identifier` 一经发布不要再改。
- **冷机清理与 CLI 发现**：从 Finder/开始菜单双击启动后，确认能识别 Homebrew / npm / nvm 下安装的本机 CLI；彻底退出桌面应用后 `ps` 中不应残留 `mateone` 后台进程。
- 在干净环境验证 macOS 签名和公证，或核对 Windows 发布者。系统拦截时，检查发行文件并用正确签名重新构建。

[Tauri · Sidecar](https://v2.tauri.app/develop/sidecar/) · [macOS](https://v2.tauri.app/distribute/sign/macos/) · [Windows](https://v2.tauri.app/distribute/windows-installer/) · [AppImage](https://v2.tauri.app/distribute/appimage/)

## 打包中断时先查哪里

- **找不到 binaries/mateone**：对照报错末尾的目标平台，检查文件名、所在目录和 Windows 扩展名。自定义了 `CARGO_TARGET_DIR` 时，复制来源也要随之调整。
- **卡在 beforeBuildCommand**：单独运行 `npm --prefix apps/web run build`，先解决第一条 TypeScript 或 Vite 错误。
- **有 .app 却没有 .dmg**：查看最后的镜像打包日志。名称以 `rw.` 开头的文件可能是临时镜像，不能当作最终安装包。
- **开发机能用，换电脑看不到文件**：检查应用里是否带了同架构的引擎。开发机可能复用了外部服务，详见[技术架构](architecture.md)。

## 自动化打包、签名与清理

如需按固定流程一次打包 `0.1.0` 全平台版本（macOS arm64/x64 Developer ID 正式签名、Windows x64 NSIS、Linux x64），直接运行统一发布脚本。脚本会锁定校验各端版本号、依次预签 sidecar / 校验 `.app` / 签名 `.dmg`、生成 `release-artifacts/SHA256SUMS.txt`，并在结束后自动清理临时文件与构建缓存。证书配置与清理参数详见 [PACKAGING.md](../../../../apps/desktop/PACKAGING.md) 与 [CODESIGNING.md](../../../../apps/desktop/CODESIGNING.md)。

```bash
bash scripts/desktop-release.sh --all
bash scripts/desktop-notarize-macos.sh
bash scripts/desktop-clean.sh
bash scripts/desktop-publish-github.sh --push-tags
```
