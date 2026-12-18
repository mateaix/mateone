# 설치와 실행

혼자 사용하는 경우에는 Java나 데이터베이스를 설치할 필요가 없습니다. 팀 계정, 공유 할당량, 승인 흐름이 필요할 때만 Docker 전체 구성을 실행하세요.

[데스크톱 앱](desktop.md) · [GitHub](https://github.com/mateai/mateone) · [Releases](https://github.com/mateai/mateone/releases)

## 서비스 시작

### 개인용 빠른 시작 (Java 없이 약 15초)

단일 바이너리를 설치해 실행하면 대화, 15개 로컬 CLI, Ollama, Git 변경 검토, 백그라운드 Cron 예약 작업까지 모두 내 컴퓨터에서 바로 동작합니다.

```bash
curl -fsSL https://raw.githubusercontent.com/mateai/mateone/main/scripts/install.sh | bash
mateone start --open
```

브라우저에서 [http://127.0.0.1:5173/chat?mode=local](http://127.0.0.1:5173/chat?mode=local)이 바로 열리며 로그인 없이 바로 사용할 수 있습니다.

### 팀 환경 및 컨테이너 실행 (Docker Compose)

로컬 빌드 없이 미리 빌드된 이미지로 바로 시작하려면 다음을 실행하세요 (`mateone-rust + mateone-web`만으로 Java 없이 실행 가능):

```bash
cp .env.example .env
docker compose -f docker-compose.prebuilt.yml up -d
```

소스에서 직접 빌드하려면 저장소 루트에서 실행하세요.

```bash
docker compose up --build -d
docker compose ps
```

서비스가 모두 올라오면 [MateOne](http://127.0.0.1:3000)을 열어 로그인하거나 **로그인 건너뛰기(로컬 모드)**를 선택하세요.

![팀 계정으로 로그인하거나 로컬로 계속하기](../../../public/screens/ko-login.png)

> 기본 설정은 신뢰하는 개발 환경에서만 사용하세요. 외부에 공개하기 전에 기본 인증 정보를 변경하세요. 컨테이너는 프로젝트를 자동으로 연결하거나 모델을 설치하지 않습니다.

Docker만 쓴다면 설정에서 서버 전용을 선택하고, 첨부 없이 짧은 메시지를 보내 모델 응답도 확인하세요.

## 로컬 프로젝트 연결

`mateone start`와 데스크톱 앱은 로컬 엔진을 자동으로 함께 실행합니다. 웹을 Docker로 띄운 상태에서 내 컴퓨터의 프로젝트나 CLI를 쓰려면 Rust를 설치한 뒤 저장소 루트에서 다음 명령을 실행해 두세요.

```bash
cd rust
cargo run -p mateone-cli -- daemon --bridge-port 8081 --runtime-port 8082 --relay-port 8083 --mcp-port 8084
```

하이브리드 모드로 전환하고 새로고침하세요. 로컬 엔진과 컨테이너는 기본 포트를 **8081–8084**로 통일했고, `mateone start`에서 포트를 바꿔 실행해도 브라우저가 자동으로 새 포트를 인식합니다.

## 중지와 재시작

`mateone start`나 직접 띄운 엔진은 터미널에서 Ctrl + C로 종료합니다. Docker는 `docker compose stop`으로 중지하고 `docker compose start`로 재시작합니다.
