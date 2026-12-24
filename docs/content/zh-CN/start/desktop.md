# 在桌面端打开本机项目

如果你只用团队提供的模型，在浏览器里登录就够了。要读电脑上的文件、检查 Git 差异或使用已登录的 Codex，可以用桌面端。它会在启动时检查本机引擎，已有服务在运行时会尝试复用。

## 在哪里下载安装包

[GitHub · 开源项目](https://github.com/mateaix/mateone) · [GitHub Releases · 发行版本](https://github.com/mateaix/mateone/releases) · [Gitee Releases · 国内镜像](https://gitee.com/mateos/mateone/releases)

按你的电脑系统与处理器架构选择对应安装包，并对照发布页里的 `SHA256SUMS.txt` 校验文件：

| 系统与芯片 | 安装包后缀 | 适用说明 |
| --- | --- | --- |
| macOS (Apple Silicon) | `.dmg` (`aarch64`) | 已通过 Developer ID 正式签名与 Apple 公证，拖入「应用程序」即可。 |
| macOS (Intel) | `.dmg` (`x86_64`) | 已通过 Developer ID 正式签名与 Apple 公证，拖入「应用程序」即可。 |
| Windows (64 位) | `.exe`（NSIS） | 运行安装程序，安装前核对 `SHA256SUMS.txt`。 |
| Linux (64 位) | `.deb` / `.rpm` (`x86_64`) | Debian/Ubuntu 执行 `sudo apt install ./MateOne*.deb`，Fedora/RHEL 执行 `sudo dnf install ./MateOne*.rpm`。 |

**没有匹配的安装包，或发布者与预期不符？** 暂停安装，核对版本和处理器架构。可按[源码启动指南](install.md)试用网页版，或按下文构建桌面端。

自 `v0.2.0` 起，桌面端在「设置 → 通用与外观 → 桌面端更新」中内置 Ed25519 签名校验的应用内自动更新（GitHub Releases 主源 + Gitee 回退）。若当前版本为 `v0.1.0`，请先直接覆盖安装一次最新 `v0.2.x` 版本，原有配置与 `~/.mateone/` 数据会自动保留。

## 第一次打开

只自己使用，直接点击「跳过登录（本机模式）」即可开始——**不用安装 Java 或数据库**，30 个本机编程 CLI（16 款支持 ACP 暖连接）、Ollama/Magpie、文件与 Git 差异、本地记忆与后台 Cron 定时任务全部都能直接跑。

需要用团队账号时，在登录页展开「远程 Java 后端配置」，核对团队地址后登录。桌面端不会替你下载模型权重或启动团队的 Java 后端。

![打开「设置 → 通用与外观」，查看「执行面」的在线服务数。](../../../public/screens/zh-CN-settings.webp)

团队账号配合本机目录时选混合模式。新建对话，选择一个熟悉的项目目录，输入 `/files` 查看文件。要用 Codex，接着看[本机工具](../models/local.md)。文件列表为空时，先[检查本机服务](../support/help.md)。

## 从源码启动

安装 Node.js、npm、Rust 和 [Tauri 系统依赖](https://v2.tauri.app/start/prerequisites/)，在 MateOne 仓库根目录运行。下面按当前系统构建，不需要单独启动 Web 开发服务器。

```bash
npm --prefix apps/web ci
npm --prefix apps/desktop install
cargo build --release --manifest-path rust/Cargo.toml -p mateone-cli
```

准备好本机引擎后，按系统选择下面一组命令。

**macOS / Linux**

```bash
target=$(rustc -vV | sed -n 's/^host: //p')
mkdir -p apps/desktop/src-tauri/binaries
cp rust/target/release/mateone "apps/desktop/src-tauri/binaries/mateone-$target"
npm --prefix apps/desktop run dev
```

**Windows PowerShell**

```powershell
$target = (rustc -vV | Select-String '^host: ').Line.Substring(6)
New-Item -ItemType Directory -Force -Path apps/desktop/src-tauri/binaries
Copy-Item rust/target/release/mateone.exe "apps/desktop/src-tauri/binaries/mateone-$target.exe"
npm --prefix apps/desktop run dev
```

如果 5173 端口已被 Web 开发服务器占用，先停止那一份服务。桌面端会自行启动前端。需要制作安装包时，在同一目录运行 `npm --prefix apps/desktop run build`，完成后查看 `apps/desktop/src-tauri/target/release/bundle/`。

[桌面打包](../engineering/packaging.md) · [技术架构](../engineering/architecture.md) · [本地数据](../engineering/storage.md)
