# 데스크톱에서 프로젝트 열기

팀 모델은 브라우저에서 사용할 수 있습니다. 로컬 파일, Git, Codex를 사용할 때는 데스크톱 앱이 편리합니다. 시작할 때 기존 엔진이 있는지 확인합니다.

## 설치 파일 찾기

[GitHub · 소스 코드](https://github.com/mateaix/mateone) · [GitHub Releases · 릴리스](https://github.com/mateaix/mateone/releases)

두 공개 주소 모두 현재 404를 반환하여 공개 설치 파일을 확인할 수 없습니다. 팀에서 제공한 패키지가 있다면 운영체제와 CPU에 맞는 버전을 선택하세요. 소스가 있다면 아래에서 시작할 수 있습니다.

## 처음 실행

팀 계정은 로그인 화면에서 Java 서버 주소를 확인하세요. 로컬 도구만 쓰려면 로그인을 건너뛰세요. 모델과 Java 서버는 따로 준비해야 합니다.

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
