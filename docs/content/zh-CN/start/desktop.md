# 在桌面端打开本机项目

如果你只用团队提供的模型，在浏览器里登录就够了。要读电脑上的文件、检查 Git 差异或使用已登录的 Codex，可以用桌面端。它会在启动时检查本机引擎，已有服务在运行时会尝试复用。

## 在哪里下载安装包

[GitHub · 开源项目](https://github.com/mateai/mateone) · [GitHub Releases · 发行版本](https://github.com/mateai/mateone/releases)

按你的电脑系统与处理器架构选择对应安装包，并对照发布页里的 `SHA256SUMS.txt` 校验文件：

| 系统与芯片 | 安装包后缀 | 适用说明 |
| --- | --- | --- |
| macOS (Apple Silicon M1–M4) | `.dmg` (`aarch64`) | 拖入 Applications 后使用；若当前是未公证预览包提示“无法打开/已损坏”，可运行一次 `xattr -dr com.apple.quarantine /Applications/MateOne.app` |
| macOS (Intel) | `.dmg` (`x86_64`) | 拖入 Applications 后使用（同上放行说明） |
| Windows (64 位) | `.exe`（NSIS，含可选 `.msi`） | 双击安装；若 SmartScreen 拦截未签名预览版，点「更多信息 → 仍要运行」 |
| Linux (64 位) | `.deb` / `.AppImage` (`x86_64`) | Debian/Ubuntu 直接 `apt install ./MateOne*.deb`，通用发行版给 `.AppImage` 加可执行权限即可 |

如果有源码，也可以直接按下方「从源码启动」或运行 `mateone start --open` 启动。

## 第一次打开

只自己使用，直接点击「跳过登录（本机模式）」即可开始——**不用安装 Java 或数据库**，15 个本机编程 CLI、Ollama/Magpie、文件与 Git 差异、本地记忆与后台 Cron 定时任务全部都能直接跑。

需要用团队账号时，在登录页展开「远程 Java 后端配置」，核对团队地址后登录。桌面端不会替你下载模型权重或启动团队的 Java 后端。

![打开「设置 → 通用与外观」，查看「执行面」的在线服务数。](../../../public/screens/zh-CN-settings.png)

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
