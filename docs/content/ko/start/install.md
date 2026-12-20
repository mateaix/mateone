# 설치와 실행

혼자 사용하는 경우에는 Java나 데이터베이스를 설치할 필요가 없습니다. 팀 계정, 공유 할당량, 승인 흐름이 필요할 때만 Docker 전체 구성을 실행하세요.

[데스크톱 앱](desktop.md) · [GitHub](https://github.com/mateaix/mateone) · [Releases](https://github.com/mateaix/mateone/releases)

## 서비스 시작

### 소스에서 개인 모드 실행

Git, Make, 안정 버전 Rust, Node.js 22.12 이상과 npm을 설치하세요. 이미 소스가 있다면 다음 두 명령을 건너뛰세요.

```bash
git clone https://github.com/mateaix/mateone.git
cd mateone
```

저장소 루트에서 실행하세요.

```bash
npm --prefix apps/web ci
make start
```

터미널을 열어 두고 [127.0.0.1:5173/chat?mode=local](http://127.0.0.1:5173/chat?mode=local) 에서 [모델을 연결](../models/models.md)하세요. 첨부 없이 “OK만 답해 줘”를 보내 응답을 확인하세요. 로컬 CLI도 질문과 코드를 클라우드로 보낼 수 있습니다.

### 릴리스 사용

macOS 또는 Linux(x86_64, ARM64)에서는 Releases에 CLI 압축 파일, `mateone-web-dist.tar.gz`, `SHA256SUMS.txt`가 모두 있는지 확인하세요. 모두 있으면 스크립트를 검토한 뒤 저장소 루트에서 실행하세요. 파일이 빠졌다면 위의 소스 빌드를 사용하세요.

```bash
bash scripts/install.sh && "$HOME/.local/bin/mateone" start --open
```

### Docker Compose로 팀 환경 실행

팀 환경은 신뢰할 수 있는 개발망에서 저장소 루트를 기준으로 별도로 실행하세요. Compose는 DB와 엔진 포트를 공개하므로 먼저 `.env`의 기본 인증 정보를 변경하세요.

```bash
test -f .env || cp .env.example .env
```

`POSTGRES_PASSWORD` · `MATEONE_JWT_SECRET` · `MATEONE_CRYPTO_KEY`

```bash
docker compose up --build -d
docker compose ps
```

서비스가 모두 올라오면 [MateOne](http://127.0.0.1:3000)을 열어 로그인하거나 **로그인 건너뛰기(로컬 모드)**를 선택하세요.

![팀 계정으로 로그인하거나 로컬로 계속하기](../../../public/screens/ko-login.webp)

> 기본 설정은 신뢰하는 개발 환경에서만 사용하세요. 외부에 공개하기 전에 기본 인증 정보를 변경하세요. 컨테이너는 프로젝트를 자동으로 연결하거나 모델을 설치하지 않습니다.

Docker만 쓴다면 설정에서 서버 전용을 선택하고, 첨부 없이 짧은 메시지를 보내 모델 응답도 확인하세요.

## 로컬 프로젝트 연결

Compose가 `8081–8084` 포트를 사용합니다. 호스트 저장소를 쓰려면 `docker compose stop`으로 컨테이너를 멈추고 위의 개인 모드를 실행하세요. 하이브리드 모드에서는 팀 백엔드를 다른 호스트에 두고 데스크톱 엔진을 사용하세요. 변경 요청 전에 `/files`로 README가 보이는지 확인하세요.

## 중지와 재시작

`mateone start`나 직접 띄운 엔진은 터미널에서 Ctrl + C로 종료합니다. Docker는 `docker compose stop`으로 중지하고 `docker compose start`로 재시작합니다.

**다음 날 다시 열려면 어떻게 하나요?** 소스 버전은 `make start`를 다시 실행하세요. 기존 `dist/index.html`을 재사용하므로 화면을 수정했다면 먼저 다시 빌드하세요.

```bash
npm --prefix apps/web run build && make start
```
