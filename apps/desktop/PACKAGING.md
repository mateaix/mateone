# MateOne Desktop 多平台打包与清理手册（v0.2.0）

本文档记录 MateOne Desktop `0.2.0` 的固定打包流程、产物规范、macOS 正式签名与公证、以及构建后临时文件与缓存清理方案。所有流程已固化到以下脚本中：

- [scripts/desktop-release.sh](../../scripts/desktop-release.sh)：多平台一键构建、macOS 正式签名、校验、生成 `SHA256SUMS.txt`、自动清理。
- [scripts/desktop-notarize-macos.sh](../../scripts/desktop-notarize-macos.sh)：macOS Apple 公证、装订票据（staple）与 Gatekeeper 校验。
- [scripts/desktop-clean.sh](../../scripts/desktop-clean.sh)：清理构建缓存与临时垃圾文件（严格保留 `release-artifacts/` 最终安装包）。
- [apps/desktop/CODESIGNING.md](CODESIGNING.md)：macOS Developer ID Application 证书与公证配置详述。

## 1. 交付产物矩阵

所有最终安装包统一输出到仓库根目录的 `release-artifacts/`（已被 `.gitignore` 忽略）：

| 平台 | Rust Target | 产物文件名 | 格式说明 |
|---|---|---|---|
| macOS (Apple Silicon) | `aarch64-apple-darwin` | `MateOne_0.2.0_aarch64.dmg` | Developer ID 正式签名 + Hardened Runtime + 时间戳 |
| macOS (Intel) | `x86_64-apple-darwin` | `MateOne_0.2.0_x64.dmg` | Developer ID 正式签名 + Hardened Runtime + 时间戳 |
| Windows (x64) | `x86_64-pc-windows-msvc` | `MateOne_0.2.0_x64-setup.exe` | NSIS 安装程序 |
| Linux (x64) | `x86_64-unknown-linux-gnu` | `MateOne_0.2.0_amd64.deb`、`MateOne-0.2.0-1.x86_64.rpm`、`MateOne_0.2.0_amd64.AppImage` | Debian / RPM / AppImage |
| 校验清单 | — | `SHA256SUMS.txt` | 全部发布包的 SHA-256 校验值 |
| 自动更新产物（macOS） | `aarch64` / `x86_64-apple-darwin` | `MateOne_0.2.0_aarch64.app.tar.gz`（+`.sig`）、`MateOne_0.2.0_x64.app.tar.gz`（+`.sig`） | Tauri v2 Ed25519 签名更新包 |
| 自动更新签名（Windows） | `x86_64-pc-windows-msvc` | `MateOne_0.2.0_x64-setup.exe.sig` | 对应 NSIS 安装包的 Ed25519 更新签名 |
| 更新清单 | — | `latest.json`、`docs/releases/latest-gitee.json` | GitHub Releases 主源与 Gitee 回退清单 |

> 说明：在原生 Linux 主机或 GitHub Actions 上默认构建 `deb,rpm,appimage`；在 macOS 上通过 Docker `linux/amd64` 模拟构建时，`linuxdeploy`（AppImage）可能因模拟环境限制失败，因此脚本在非 Linux 主机下默认构建 `deb,rpm`（如需尝试 AppImage，可显式传入 `--linux-bundles deb,rpm,appimage`）。

## 2. 构建主机前置条件

在 macOS（Apple Silicon）上一次打包全部三端需要：

- **通用工具**：Node.js 22.12+、npm、Python 3、Rust 稳定版（已安装 `aarch64-apple-darwin`、`x86_64-apple-darwin`、`x86_64-pc-windows-msvc`、`x86_64-unknown-linux-gnu` 目标）。
- **macOS 签名**：Xcode Command Line Tools、`login` 钥匙串中的 `Developer ID Application` 证书及私钥（详见 [CODESIGNING.md](CODESIGNING.md)）。
- **Tauri v2 自动更新签名密钥**：`~/.tauri/mateone.key`（建议 `chmod 600`，绝不提交到仓库），通过 `TAURI_SIGNING_PRIVATE_KEY` 与可选 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` 传入；对应公钥已固定在 `apps/desktop/src-tauri/tauri.conf.json` 的 `plugins.updater.pubkey` 中。
- **Windows 交叉打包**：`cargo-xwin`、LLVM（`/opt/homebrew/opt/llvm/bin/{clang-cl,llvm-rc}`、`/opt/homebrew/bin/lld-link`）、`makensis`（NSIS）。
- **Linux x64 交叉打包**：支持 `linux/amd64` 的 Docker 上下文（脚本自动探测 `desktop-linux`、`default` 或当前上下文，使用 [docker/Dockerfile.linux-builder](docker/Dockerfile.linux-builder) 在 Debian 12 容器内隔离构建，不污染宿主 `node_modules` 和 `target`）。

## 3. 一键打包命令

从仓库根目录执行：

```bash
# 全平台正式打包 + macOS 正式签名 + SHA256SUMS + 自动清理缓存
bash scripts/desktop-release.sh --all

# 或使用 Makefile 快捷目标
make desktop-release
```

### 按平台单独打包

```bash
bash scripts/desktop-release.sh --mac                         # macOS arm64 + x64（正式签名）
bash scripts/desktop-release.sh --mac --mac-arch arm64        # 仅 macOS Apple Silicon
bash scripts/desktop-release.sh --mac --mac-arch x64          # 仅 macOS Intel
bash scripts/desktop-release.sh --win                         # 仅 Windows x64 NSIS
bash scripts/desktop-release.sh --linux                       # 仅 Linux x64（macOS Docker 默认 deb,rpm；原生 Linux 默认 deb,rpm,appimage）
bash scripts/desktop-release.sh --linux --linux-bundles deb,rpm,appimage
```

### 常用可选参数

- `--notarize`：强制要求存在 Apple 公证凭据并自动完成公证 + 装订；不传该参数时，如环境或 `apps/desktop/.env` 中存在凭据仍会自动公证，否则签名完成后打印后续手动公证命令。
- `--unsigned`：允许 macOS 未签名构建（仅限本地开发测试）。
- `--keep-cache`：打包完成后保留编译缓存（便于紧接着调试增量编译）。
- `--deep-clean`：打包完成后执行深度清理（额外删除 `node_modules`、Tauri 缓存及 Linux 构建镜像）。
- `--clean-only`：仅执行清理脚本并退出。
- `--docker-context <name>`：显式指定支持 `linux/amd64` 的 Docker 上下文。

## 4. 固定打包流程（6 个阶段）

1. **Stage 0 — 预检与版本锁定**：校验 `apps/desktop/src-tauri/tauri.conf.json`、`apps/desktop/package.json`、`apps/desktop/src-tauri/Cargo.toml`、`rust/Cargo.toml`、`apps/web/package.json` 版本号完全一致（Java 侧 5 个 Maven POM 已统一由根 `java/pom.xml` 的 `${revision}` 属性配合 `flatten-maven-plugin` 管理，生成的 `.flattened-pom.xml` 已被 `.gitignore` 忽略）；校验工具链、签名身份、Docker `linux/amd64` 上下文及剩余磁盘空间，并清除待重建平台的旧包。
2. **Stage 1 — 前端与桌面 CLI 依赖**：如缺失 `node_modules`，分别在 `apps/web` 与 `apps/desktop` 执行 `npm ci`。
3. **Stage 2 — macOS 正式签名打包**：
   - 自动发现本机钥匙串 `Developer ID Application`（方式 A）或使用 CI `.p12`（方式 B）。
   - 编译并暂存 `mateone-cli` sidecar，对本机架构运行 `version` 校验。
   - 使用 `--options runtime --timestamp --entitlements apps/desktop/src-tauri/Entitlements.plist` 预签 sidecar。
   - 运行 `tauri build --target <target> --bundles app,dmg`（如无头环境 `bundle_dmg.sh` 失败则自动回退 `hdiutil create`）。
   - 严格校验 `.app`、主程序与内嵌 sidecar 签名/架构/Hardened Runtime/时间戳。
   - 对 `.dmg` 容器本身签名并加时间戳，运行 `codesign --verify --strict` 与 `hdiutil verify`。
   - 若配置了公证凭据，调用 `scripts/desktop-notarize-macos.sh` 提交公证、装订票据并通过 `spctl`。
4. **Stage 3 — Windows x64 NSIS 打包**：通过 `cargo-xwin`（macOS/Linux 主机）或原生 `cargo`（Windows 主机）编译 `mateone-cli` 与 `mateone-desktop` 并打包 NSIS `.exe`，校验文件类型后复制到 `release-artifacts/MateOne_0.2.0_x64-setup.exe`。
5. **Stage 4 — Linux x64 打包**：在 macOS 上使用 `mateone-linux-desktop-builder:latest`（`linux/amd64`，Debian 12 / glibc 2.36）容器隔离复制源码至容器内 `/work`，编译 sidecar 与 Tauri 包并导出 `.deb` / `.rpm` / `.AppImage` 到 `release-artifacts/`；容器采用 `--rm`，退出时自动销毁全部 Linux 编译缓存。
6. **Stage 5 & 6 — 更新清单、校验清单与自动清理**：配置了 `TAURI_SIGNING_PRIVATE_KEY` 时，脚本自动生成 `.app.tar.gz`/`.sig`、Windows `.exe.sig` 与 `latest.json`（调用 `tauri signer sign` 时通过 `env -u TAURI_SIGNING_PRIVATE_KEY_PATH` 避免环境变量冲突），并同步维护仓库内的 `docs/releases/latest-gitee.json` 作为 Gitee 回退源；随后生成 `release-artifacts/SHA256SUMS.txt`，自动调用 `scripts/desktop-clean.sh` 清理所有临时文件与编译缓存并打印前后磁盘空间对比。

## 5. 打包后清理策略

默认情况下，`scripts/desktop-release.sh` 在打包结束时自动运行 `scripts/desktop-clean.sh`。也可以单独执行：

```bash
bash scripts/desktop-clean.sh --dry-run      # 仅预览待清理内容与体积
bash scripts/desktop-clean.sh                # 标准清理（默认）
bash scripts/desktop-clean.sh --deep         # 深度清理
bash scripts/desktop-clean.sh --purge-xwin   # 额外清除 Windows xwin SDK 缓存
```

| 类别 | 路径 / 对象 | 标准清理 | `--deep` | `--purge-xwin` |
|---|---|---|---|---|
| **始终保留** | `release-artifacts/MateOne_*`、`release-artifacts/SHA256SUMS.txt` | 保留 | 保留 | 保留 |
| 临时挂载 | `/Volumes/MateOne*` | 卸载 | 卸载 | 卸载 |
| Rust / Tauri 产物 | `rust/target/`、`apps/desktop/src-tauri/target/`、`binaries/`、`gen/` | 删除 | 删除 | 删除 |
| Web 编译产物 | `apps/web/dist/` | 删除 | 删除 | 删除 |
| 临时垃圾文件 | `rw.*.dmg`、`.DS_Store`（`release-artifacts/`、`apps/desktop/`）、`/tmp/mateone-desktop-*` | 删除 | 删除 | 删除 |
| Docker 临时资源 | 残留 `mateone-desktop-linux-build-*` 容器及悬空构建缓存 | 清理 | 清理 | 清理 |
| Linux 构建镜像 | `mateone-linux-desktop-builder:latest` | 保留 | 删除 | 保留 |
| JS 依赖与 Tauri 缓存 | `apps/web/node_modules/`、`apps/desktop/node_modules/`、`~/Library/Caches/tauri`、`~/.cache/tauri` | 保留 | 删除 | 保留 |
| Windows SDK 缓存 | `~/Library/Caches/cargo-xwin` | 保留 | 保留 | 删除 |

## 6. 发布前验收清单

- [ ] `release-artifacts/SHA256SUMS.txt` 与实际文件一一对应（`cd release-artifacts && shasum -a 256 -c SHA256SUMS.txt` 全部 `OK`）
- [ ] 已生成并核对 `.sig` 签名文件、`release-artifacts/latest.json` 及仓库内 `docs/releases/latest-gitee.json`（下载地址、版本 `0.2.0` 与签名字段完整；`v0.1.0 → v0.2.0` 需一次性覆盖安装，自 `v0.2.0` 起支持应用内自动更新）
- [ ] macOS `.dmg` 与挂载后的 `MateOne.app`、`Contents/MacOS/mateone-desktop`、`Contents/MacOS/mateone` 均通过 `codesign --verify --deep --strict` 且含 `Developer ID Application`、`runtime` 与时间戳
- [ ] 如需面向公网免警告分发，已完成 `bash scripts/desktop-notarize-macos.sh` 且 `spctl --assess` 输出 `accepted`
- [ ] Windows `.exe` 经 `file` 校验为 PE/NSIS 可执行安装程序，并在干净 Windows 机器测试安装、四项本机服务与退出清理
- [ ] Linux `.deb`/`.rpm`（及 `.AppImage`）经 `file` 校验通过，在目标发行版验证安装与启动
- [ ] 清理后无 `rust/target`、`apps/desktop/src-tauri/target`、`binaries/`、临时 `rw.*.dmg` 或残留 `/Volumes/MateOne*` 挂载

## 7. 发布到 GitHub Releases 与 Gitee

打包并校验 `release-artifacts/` 后，参考 MateClaw 流程使用 [scripts/desktop-publish-github.sh](../../scripts/desktop-publish-github.sh) 一键发布正式版本并同步双端仓库：

```bash
# 预览将要上传的产物、校验和与 Release Notes（不推送、不上传）
bash scripts/desktop-publish-github.sh --dry-run --tag=v0.2.0 --notes-lang=en

# 创建 tag v0.2.0（若不存在），推送 main + v0.2.0 到 github / gitee / origin，并发布 GitHub Release
bash scripts/desktop-publish-github.sh --push-tags --tag=v0.2.0 --notes-lang=en

# 仅发布到 GitHub Release（草稿预览 / 代理 / 覆盖重试）
bash scripts/desktop-publish-github.sh --draft
bash scripts/desktop-publish-github.sh --proxy --retry

# 仅发布/更新 Gitee Release（不改动 GitHub Release）
bash scripts/desktop-publish-github.sh --gitee-only --tag=v0.2.0 --notes-lang=zh-CN
```

- **Release Notes 自动解析顺序**：`--notes-file` → `docs/releases/<lang>/<VERSION>.md` → `docs/releases/<other-lang>/<VERSION>.md` → Git 附注 tag 说明 → commit message → GitHub `--generate-notes`。
- **Gitee 同步**：`--push-tags` 会自动将 `main` 分支与 `v<VERSION>` tag 同步至 `gitee`（除非传入 `--no-gitee`）。如在环境或 `apps/desktop/.env` 中配置了 `GITEE_TOKEN`，脚本还会自动调用 Gitee OpenAPI v5 创建 Release 并上传全部安装包与 `SHA256SUMS.txt`；未配置时可在 Gitee Release 页面手动补充附件。
- **CI 防覆盖保护**：[.github/workflows/release.yml](../../.github/workflows/release.yml) 默认仅在手动 `workflow_dispatch` 或显式设置仓库变量 `ENABLE_CI_DESKTOP_RELEASE=true` 时才触发 `build-desktop`，避免 CI 未公证产物覆盖本机已公证的 macOS DMG；`github-release` 也会合并保留既有 `SHA256SUMS.txt`。
