# 설치와 실행

팀에서 주소를 받았다면 설치가 필요 없습니다. 직접 체험할 때는 Docker로 서비스를 시작하세요.

[데스크톱 앱](desktop.md) · [GitHub](https://github.com/mateaix/mateone) · [Releases](https://github.com/mateaix/mateone/releases) (현재 공개 접속 불가)

## 서비스 시작

Compose가 포함된 Docker를 설치하고 `docker-compose.yml` 파일이 있는 저장소 루트에서 실행하세요.

```bash
docker compose up --build -d
docker compose ps
```

데이터베이스, Java, Rust, 웹 서비스가 실행되면 [MateOne](http://127.0.0.1:3000)을 열어 가입하거나 로그인하세요. 설정에서 모델 공급자를 선택하세요.

Docker만 사용한다면 설정에서 서버 전용 모드를 선택하세요.

![팀 계정으로 로그인하거나 로컬로 계속하기](../../../public/screens/ko-login.png)

> 기본 설정은 신뢰하는 개발 환경에서만 사용하세요. 외부에 공개하기 전에 기본 인증 정보를 변경하세요. 컨테이너는 프로젝트를 자동으로 연결하거나 모델을 설치하지 않습니다.

Docker만 쓴다면 서버 전용을 선택하세요. 로그인 화면이 열리면 첨부 없이 짧은 메시지를 보내 모델 응답도 확인하세요.

## 로컬 프로젝트 연결

데스크톱 앱이 이미 엔진을 실행했는지 확인하세요. 실행 중이 아니라면 Rust를 설치하고 저장소 루트에서 다음 명령을 실행한 뒤 터미널을 열어 두세요.

```bash
cd rust
cargo run -p mateone-cli -- daemon --bridge-port 8081 --runtime-port 8082 --relay-port 8083 --mcp-port 8084
```

하이브리드 또는 로컬 모드를 선택하세요. 로컬은 127.0.0.1의 8081–8084 포트, 컨테이너는 4900–4903 포트를 사용합니다.

## 중지와 재시작

`docker compose stop`으로 중지하고 `docker compose start`로 재시작합니다. 직접 시작한 Rust는 해당 터미널에서 Ctrl + C로 종료하세요.
