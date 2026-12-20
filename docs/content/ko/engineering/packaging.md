# 데스크톱 패키징

사용자와 같은 운영체제와 CPU 환경에서 빌드하세요. Mac에서는 앱을 먼저 테스트한 다음 DMG로 다른 Mac에 설치합니다.

## 환경 준비

저장소 루트에서 Node.js 22.12 이상, npm, 안정 버전 Rust와 [Tauri 필수 구성 요소](https://v2.tauri.app/start/prerequisites/)를 확인합니다.

![운영체제별로 필요한 형식을 선택하세요.](../../../public/diagrams/desktop-build.ko.png)

[SVG](../../../public/diagrams/desktop-build.ko.svg) · [PNG](../../../public/diagrams/desktop-build.ko.png)

```bash
node --version
npm --version
rustc -vV
npm --prefix apps/web ci
npm --prefix apps/desktop install
```

두 실행 파일에 같은 host 값을 사용하세요. 버전은 `apps/desktop/src-tauri/tauri.conf.json`에서 확인합니다.

## 엔진 포함하기

mateone-desktop은 창을 관리하고 mateone은 파일과 Git 작업을 처리합니다. 같은 터미널에서 Cargo 기본 경로를 사용하세요. 빌드가 실패하면 이전 파일을 복사하지 않도록 중단하세요.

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

Tauri는 binaries/mateone에 대상 플랫폼 접미사가 붙은 파일을 찾습니다. Windows에서는 .exe도 유지하세요. 엔진을 수정하면 이 과정을 반복합니다.

macOS 또는 Linux에서는 패키징 전에 복사한 실행 파일이 버전을 출력하는지 확인하세요.

```bash
"apps/desktop/src-tauri/binaries/mateone-$target" version
```

## 설치 형식 선택

해당 운영체제의 명령만 실행합니다. Tauri가 apps/web/dist를 빌드해 포함합니다. Java와 데이터베이스는 별도로 배포합니다.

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

`--target`을 지정하면 `apps/desktop/src-tauri/target/<target>/release/bundle/`에 생성됩니다. Mac은 macos/와 dmg/, Windows는 nsis/, Linux는 deb/를 확인하세요. MSI는 `--bundles msi`를 사용합니다.

## 배포 전 확인

개발 서버와 별도 엔진이 없는 컴퓨터에서 설정의 서비스 네 개와 `/files`를 확인하세요. 테스트 대화를 만든 후 앱을 다시 열어 [로컬 데이터](storage.md)를 확인합니다. 다음은 Apple Silicon 예시입니다.

```bash
bundle=apps/desktop/src-tauri/target/aarch64-apple-darwin/release/bundle
file "$bundle"/macos/MateOne.app/Contents/MacOS/*
hdiutil verify "$bundle"/dmg/*.dmg
codesign --verify --deep --strict --verbose=2 "$bundle/macos/MateOne.app"
```

DMG 검증이 성공해도 앱 서명은 실패할 수 있습니다. 내장 실행 파일과 서명 순서를 확인하고 다시 빌드하세요. 공개 태그를 배포하기 전 아래 세 가지도 함께 점검하세요.

- **버전 통일과 식별자 고정**: `tauri.conf.json`, `apps/desktop/package.json`, `rust/Cargo.toml`, `apps/web/package.json`, `java/pom.xml`의 버전을 맞추고 `apps/desktop/package-lock.json`을 커밋하며, 첫 배포 이후 `identifier`를 바꾸지 마세요.
- **종료 정리와 CLI 탐색**: GUI 런처에서 실행했을 때 Homebrew/npm 경로의 CLI가 인식되는지, 앱을 완전히 종료한 뒤 `mateone` 백그라운드 프로세스가 남지 않는지 확인하세요.
- 깨끗한 환경에서 macOS 서명과 공증 또는 Windows 게시자를 확인하세요. 설치가 차단되면 배포 파일을 확인하고 올바른 서명으로 다시 빌드하세요.

[Tauri · Sidecar](https://v2.tauri.app/develop/sidecar/) · [macOS](https://v2.tauri.app/distribute/sign/macos/) · [Windows](https://v2.tauri.app/distribute/windows-installer/) · [AppImage](https://v2.tauri.app/distribute/appimage/)

## 빌드 오류

엔진을 찾지 못하면 접미사와 CARGO_TARGET_DIR을 확인합니다. 화면 빌드는 `npm --prefix apps/web run build`로 따로 검사합니다. 개발 환경에서만 작동하면 [기술 구조](architecture.md)에서 기존 서비스 재사용 조건을 확인하세요.

## 자동 패키징, 서명 및 정리

macOS(Developer ID 서명 arm64/x64), Windows(x64 NSIS), Linux(x64)용 `0.1.0` 공식 배포본을 고정 절차로 빌드하려면 통합 스크립트를 실행하세요. 매니페스트 버전 일치 검증, sidecar·`.app`·`.dmg` 서명, `release-artifacts/SHA256SUMS.txt` 생성, 빌드 후 임시 파일 및 캐시 자동 정리를 수행합니다. 자세한 설정은 [PACKAGING.md](../../../../apps/desktop/PACKAGING.md) 및 [CODESIGNING.md](../../../../apps/desktop/CODESIGNING.md)를 참고하세요.

```bash
bash scripts/desktop-release.sh --all
bash scripts/desktop-notarize-macos.sh
bash scripts/desktop-clean.sh
bash scripts/desktop-publish-github.sh --push-tags
```
