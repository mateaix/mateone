# 데스크톱에서 프로젝트 열기

팀 모델은 브라우저에서 사용할 수 있습니다. 로컬 파일, Git, Codex를 사용할 때는 데스크톱 앱이 편리합니다. 시작할 때 기존 엔진이 있는지 확인합니다.

## 설치 파일 찾기

[GitHub · 소스 코드](https://github.com/mateaix/mateone) · [GitHub Releases · 릴리스](https://github.com/mateaix/mateone/releases) · [Gitee Releases · 미러](https://gitee.com/mateos/mateone/releases)

운영체제와 CPU에 맞는 설치 파일을 받고 릴리스의 `SHA256SUMS.txt`로 무결성을 확인하세요.

| 운영체제 및 CPU | 패키지 형식 | 처음 실행 안내 |
| --- | --- | --- |
| macOS (Apple Silicon) | `.dmg` (`aarch64`) | Developer ID 서명 및 Apple 공증 완료. 응용 프로그램 폴더로 옮기세요. |
| macOS (Intel) | `.dmg` (`x86_64`) | Developer ID 서명 및 Apple 공증 완료. 응용 프로그램 폴더로 옮기세요. |
| Windows (64비트) | `.exe` (NSIS) | 설치 프로그램을 열고 `SHA256SUMS.txt`를 확인하세요. |
| Linux (64비트) | `.deb` / `.rpm` (`x86_64`) | Debian/Ubuntu는 `apt`로 `.deb`, Fedora/RHEL은 `dnf`로 `.rpm`을 설치하세요. |

**설치 파일이 없거나 게시자가 다른가요?** 설치를 멈추고 버전과 CPU 아키텍처를 확인하세요. [소스로 웹 버전 실행](install.md)을 시도하거나 아래 절차로 데스크톱 앱을 빌드하세요.

`v0.2.0`부터 **설정 → 일반 및 모양 → 데스크톱 업데이트**에서 Ed25519 서명 검증을 거치는 앱 내 자동 업데이트(GitHub Releases 기본 + Gitee 폴백)를 제공합니다. `v0.1.0` 사용자는 최신 `v0.2.x` 버전을 한 번 덮어씌워 설치하면 기존 설정과 `~/.mateone/` 데이터가 유지됩니다.

## 처음 실행

혼자 사용한다면 로그인 화면에서 **로그인 건너뛰기(로컬 모드)**를 누르세요. Java나 데이터베이스 없이도 30종 로컬 CLI(16종 ACP), Ollama/Magpie, Git 변경 비교, 로컬 메모리, 백그라운드 Cron 작업이 바로 동작합니다.

팀 계정을 쓸 때는 로그인 화면에서 Java 서버 주소를 확인하세요. 모델과 Java 서버는 별도로 준비해야 합니다.

![설정에서 로컬 서비스 연결 상태를 확인하세요.](../../../public/screens/ko-settings.webp)

팀 계정과 로컬 파일을 함께 쓰려면 하이브리드를 선택하세요. 새 대화에서 폴더를 선택하고 `/files`를 입력하세요. [Codex 설정](../models/local.md)과 [문제 해결](../support/help.md)을 참고하세요.

## 소스에서 실행

Node.js, npm, Rust와 [Tauri 필수 구성 요소](https://v2.tauri.app/start/prerequisites/)를 설치하고 저장소 루트에서 실행하세요.

```bash
npm --prefix apps/web ci
npm --prefix apps/desktop install
cargo build --release --manifest-path rust/Cargo.toml -p mateone-cli
```

엔진을 빌드한 뒤 운영체제에 맞는 명령을 실행하세요.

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

웹 서버는 자동으로 시작합니다. 5173 포트를 비워 두세요. 배포 파일은 `npm --prefix apps/desktop run build`로 만들고 `apps/desktop/src-tauri/target/release/bundle/`에서 확인하세요.

[데스크톱 패키징](../engineering/packaging.md) · [기술 구조](../engineering/architecture.md) · [로컬 데이터](../engineering/storage.md)
