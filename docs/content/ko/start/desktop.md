# 데스크톱에서 프로젝트 열기

팀 모델은 브라우저에서 사용할 수 있습니다. 로컬 파일, Git, Codex를 사용할 때는 데스크톱 앱이 편리합니다. 시작할 때 기존 엔진이 있는지 확인합니다.

## 설치 파일 찾기

[GitHub · 소스 코드](https://github.com/mateai/mateone) · [GitHub Releases · 릴리스](https://github.com/mateai/mateone/releases)

운영체제와 CPU에 맞는 설치 파일을 받고 릴리스의 `SHA256SUMS.txt`로 무결성을 확인하세요.

| 운영체제 및 CPU | 패키지 형식 | 처음 실행 안내 |
| --- | --- | --- |
| macOS (Apple Silicon) | `.dmg` (`aarch64`) | Applications로 복사해 실행하세요. 미공증 프리뷰 빌드에서 경고가 뜨면 `xattr -dr com.apple.quarantine /Applications/MateOne.app`을 한 번 실행하세요 |
| macOS (Intel) | `.dmg` (`x86_64`) | 미공증 프리뷰 빌드는 위와 동일하게 허용하세요 |
| Windows (64비트) | `.exe` (NSIS / `.msi`) | 미서명 프리뷰 빌드에서 SmartScreen이 뜨면 **추가 정보 → 실행**을 누르세요 |
| Linux (64비트) | `.deb` / `.AppImage` (`x86_64`) | Debian/Ubuntu는 `.deb`를 설치하고, 기타 배포판은 `.AppImage`에 실행 권한을 부여하세요 |

소스가 있다면 아래 절차 또는 `mateone start --open`으로 실행할 수 있습니다.

## 처음 실행

혼자 사용한다면 로그인 화면에서 **로그인 건너뛰기(로컬 모드)**를 누르세요. Java나 데이터베이스 없이도 15개 로컬 CLI, Ollama/Magpie, Git 변경 비교, 로컬 메모리, 백그라운드 Cron 작업이 바로 동작합니다.

팀 계정을 쓸 때는 로그인 화면에서 Java 서버 주소를 확인하세요. 모델과 Java 서버는 별도로 준비해야 합니다.

![설정에서 로컬 서비스 연결 상태를 확인하세요.](../../../public/screens/ko-settings.png)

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
