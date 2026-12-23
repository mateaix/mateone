# macOS 代码签名与公证操作指南

本文档参考 MateClaw Desktop 的正式签名流程，适配 **MateOne Desktop (Tauri v2)**（Bundle Identifier: `vip.mate.mateone.desktop`），说明如何配置 **Developer ID Application** 证书、Hardened Runtime 权限文件、sidecar/应用/DMG 签名顺序与 Apple 公证。

---

## 前置条件

- [Apple Developer Program](https://developer.apple.com/programs/) 会员
- macOS 主机（Xcode Command Line Tools 已安装，`codesign` / `xcrun notarytool` / `xcrun stapler` / `spctl` 可用）

## 1. 创建并安装 Developer ID Application 证书

若本机钥匙串尚未安装有效的 `Developer ID Application` 证书：

1. 打开 **钥匙串访问** → 菜单栏 → **证书助理** → **从证书颁发机构请求证书…**
   - 填写 Apple ID 邮箱与常用名称，选择 **存储到磁盘**，导出 CSR。
2. 登录 Apple Developer 后台 Certificates → Add，在 **Software** 分类下选择 **Developer ID Application**，上传 CSR。
3. 下载 `.cer` 文件并双击安装到 **登录（login）** 钥匙串。
4. 验证本机签名身份：

```bash
security find-identity -v -p codesigning | grep "Developer ID Application"
```

期望输出示例（括号内 10 位字符串为 `APPLE_TEAM_ID`）：

```text
1) <SHA1> "Developer ID Application: Beijing Daotiandi Technology Co., Ltd. (5C8T5KLB8W)"
```

展开钥匙串中的证书，确认其下包含对应的**私钥**。

## 2. Hardened Runtime 与 Entitlements

MateOne 已在以下两个文件中固定配置 macOS 正式签名所需的最小权限：

- [Entitlements.plist](src-tauri/Entitlements.plist)：
  - `com.apple.security.network.client`（访问远程 LLM / Git / Java 控制面）
  - `com.apple.security.network.server`（本机 8081–8084 四服务守护进程监听）
  - `com.apple.security.files.user-selected.read-write`（读写用户打开的工作区文件）
- [tauri.conf.json](src-tauri/tauri.conf.json) `bundle.macOS`：
  - `hardenedRuntime: true`
  - `entitlements: "Entitlements.plist"`
  - `minimumSystemVersion: "10.15"`

开源仓库不在 `tauri.conf.json` 中硬编码 `signingIdentity`，而是由打包脚本通过环境变量 `APPLE_SIGNING_IDENTITY` 传入。

## 3. 两种签名方式

### 方式 A：本地钥匙串自动发现（推荐）

证书已安装到本机登录钥匙串时，**无需设置 `CSC_LINK` / `APPLE_CERTIFICATE`**，避免临时钥匙串导致的 `codesign` 静默卡死：

```bash
bash scripts/desktop-release.sh --mac
```

脚本会自动执行 `security find-identity -v -p codesigning` 提取第一条 `Developer ID Application` 身份并导出为 `APPLE_SIGNING_IDENTITY`。若本机有多张证书，可显式指定：

```bash
export APPLE_SIGNING_IDENTITY="Developer ID Application: Your Company (TEAMID1234)"
bash scripts/desktop-release.sh --mac
```

### 方式 B：CI/CD `.p12` 证书导入

在 GitHub Actions 等无本地钥匙串的环境中，导出 `.p12` 并 Base64 编码：

```bash
base64 -i developer_id_application.p12 | pbcopy
```

脚本同时兼容 Tauri 原生变量与 MateClaw 命名变量：

| 用途 | Tauri 变量 | 兼容的 MateClaw 变量 |
|---|---|---|
| Base64 `.p12` 证书 | `APPLE_CERTIFICATE` | `MAC_CSC_LINK` / `CSC_LINK` |
| `.p12` 密码 | `APPLE_CERTIFICATE_PASSWORD` | `MAC_CSC_KEY_PASSWORD` / `CSC_KEY_PASSWORD` |
| 签名身份名称 | `APPLE_SIGNING_IDENTITY` | — |

> **安全提醒**：绝不要将 `.p12`、`.p8`、密码或包含真实凭据的 `.env` 提交到 Git 仓库。参见 [.env.example](.env.example)。本机可将凭据写入已忽略的 `apps/desktop/.env`（建议 `chmod 600`），`scripts/desktop-notarize-macos.sh` 与 `scripts/desktop-release.sh` 会自动加载且不覆盖终端中已导出的环境变量。

## 4. 固定签名顺序

`scripts/desktop-release.sh` 对每个架构（`aarch64-apple-darwin`、`x86_64-apple-darwin`）按以下顺序完成正式签名：

1. 编译 Rust sidecar `mateone-cli` 并复制到 `apps/desktop/src-tauri/binaries/mateone-$target`。
2. 对本机同架构 sidecar 运行 `version` 冒烟校验。
3. 预签 sidecar：
   `codesign --force --options runtime --timestamp --entitlements apps/desktop/src-tauri/Entitlements.plist --sign "$APPLE_SIGNING_IDENTITY" <sidecar>`。
4. 运行 `tauri build --target "$target" --bundles app,dmg`（如无头环境下 `bundle_dmg.sh` 失败，则回退 `hdiutil create -volname "MateOne" -srcfolder <stage> -ov -format UDZO`）。
5. 严格校验 `MateOne.app`、`Contents/MacOS/mateone-desktop` 与 `Contents/MacOS/mateone`，确认均含 `Developer ID Application`、`runtime` 与 `Timestamp=`。
6. 对 `.dmg` 容器本身签名并加时间戳：`codesign --force --sign "$APPLE_SIGNING_IDENTITY" --timestamp <dmg>`，执行 `codesign --verify --strict` 与 `hdiutil verify`。

## 5. Apple 公证（Notarization）与装订（Stapling）

未公证的正式签名应用在从浏览器下载后仍会被 Gatekeeper 拦截。`scripts/desktop-notarize-macos.sh` 支持以下三种认证模式（按优先级检测）：

### 模式 1：本地钥匙串 Profile（推荐）

先一次性生成 App 专用密码并写入钥匙串：

```bash
xcrun notarytool store-credentials "mateone-notarize" \
  --apple-id "your@apple.id" \
  --team-id "5C8T5KLB8W" \
  --password "xxxx-xxxx-xxxx-xxxx"
```

后续打包或补做公证只需设置：

```bash
export APPLE_NOTARY_PROFILE="mateone-notarize"
bash scripts/desktop-release.sh --mac --notarize
# 或对已生成的签名 DMG 单独公证：
bash scripts/desktop-notarize-macos.sh release-artifacts/MateOne_0.2.0_aarch64.dmg release-artifacts/MateOne_0.2.0_x64.dmg
```

### 模式 2：App Store Connect API Key（CI 推荐）

```bash
export APPLE_API_KEY="YOUR_KEY_ID"
export APPLE_API_ISSUER="00000000-0000-0000-0000-000000000000"
export APPLE_API_KEY_PATH="/path/to/AuthKey_YOUR_KEY_ID.p8"
bash scripts/desktop-notarize-macos.sh
```

### 模式 3：Apple ID + App 专用密码（兼容 MateClaw 命名）

```bash
export APPLE_ID="your@apple.id"
export APPLE_APP_SPECIFIC_PASSWORD="xxxx-xxxx-xxxx-xxxx"  # 或 APPLE_PASSWORD
export APPLE_TEAM_ID="5C8T5KLB8W"                         # 可省略，脚本会从本地证书自动提取
bash scripts/desktop-notarize-macos.sh
```

## 6. 验证命令

```bash
# 验证 DMG 签名与镜像完整性
codesign --verify --strict --verbose=2 release-artifacts/MateOne_0.2.0_aarch64.dmg
codesign -dvv release-artifacts/MateOne_0.2.0_aarch64.dmg
hdiutil verify release-artifacts/MateOne_0.2.0_aarch64.dmg

# 挂载后验证 .app 与内嵌 sidecar
hdiutil attach release-artifacts/MateOne_0.2.0_aarch64.dmg -nobrowse -readonly -mountpoint /tmp/mateone-verify
file /tmp/mateone-verify/MateOne.app/Contents/MacOS/*
codesign --verify --deep --strict --verbose=2 /tmp/mateone-verify/MateOne.app
codesign -dvv /tmp/mateone-verify/MateOne.app/Contents/MacOS/mateone
hdiutil detach /tmp/mateone-verify

# 完成公证后验证装订票据与 Gatekeeper
xcrun stapler validate release-artifacts/MateOne_0.2.0_aarch64.dmg
spctl --assess --type open --context context:primary-signature --verbose=4 release-artifacts/MateOne_0.2.0_aarch64.dmg
```

## 7. GitHub Actions Secrets（可选）

| Secret 名称 | 说明 |
|---|---|
| `APPLE_CERTIFICATE` | `.p12` 文件的 Base64 内容 |
| `APPLE_CERTIFICATE_PASSWORD` | `.p12` 导出密码 |
| `APPLE_SIGNING_IDENTITY` | `Developer ID Application: ... (TEAMID)` |
| `APPLE_ID` | Apple ID 邮箱 |
| `APPLE_PASSWORD` | App 专用密码 |
| `APPLE_TEAM_ID` | 10 位 Team ID |
| `TAURI_SIGNING_PRIVATE_KEY` | Tauri v2 自动更新 Ed25519 私钥内容（独立于 Apple Developer ID 代码签名证书，对应 `tauri.conf.json` 中的 `pubkey`） |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | 可选；Ed25519 私钥口令 |

## 8. 常见问题排查

- **`codesign` 静默卡死**：避免设置 `CSC_LINK`，改用方式 A 本地钥匙串自动发现；若钥匙串被锁，先执行 `security unlock-keychain ~/Library/Keychains/login.keychain-db`。
- **sidecar 签名缺失或权限不足**：确保使用 `scripts/desktop-release.sh`（已在打包前预签 sidecar 并校验 `Contents/MacOS/mateone`）。
- **公证上传超时**：`scripts/desktop-release.sh` 在 `tauri build` 期间不触发公证，仅在最终 DMG 生成后调用 `scripts/desktop-notarize-macos.sh`；超时后直接重跑 `scripts/desktop-notarize-macos.sh` 即可，无需重新编译。
- **公证被拒绝（Invalid）**：按脚本打印的 submission id 执行 `xcrun notarytool log <id> <auth-flags>` 查看具体文件问题。
- **开发测试跳过签名**：使用 `bash scripts/desktop-release.sh --mac --unsigned`（仅限本地测试，勿用于公开分发）。
