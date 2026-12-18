# 기술 구조

팀 대화가 보이는데 `/diff`가 실패하면 어느 컴퓨터가 저장소를 읽는지 확인하세요.

## 화면 로딩

Tauri는 개발 중에는 5173 포트에서, 설치 후에는 내장 리소스에서 React를 불러옵니다. 상태 확인과 재시작은 IPC를, Git과 파일 작업은 `apps/web/src/lib/localRuntime.ts`의 HTTP 요청을 사용합니다.

![녹색은 프로세스 관리, 주황색은 로컬 요청, 파란색은 서버 연결입니다.](../../../public/diagrams/ko-desktop.png)

[SVG](../../../public/diagrams/ko-desktop.svg) · [PNG](../../../public/diagrams/ko-desktop.png)

## 엔진 관리

`apps/desktop/src-tauri/src/lib.rs`는 8081과 8082에 모두 연결되면 엔진 실행을 건너뜁니다. 서비스 종류와 나머지 포트는 확인하지 않습니다. 실행할 때는 MATEONE_CLI_BIN, 앱 옆 실행 파일, release, debug, PATH 순서로 찾습니다. 종료 시 직접 실행한 자식 프로세스만 중지합니다.

## 서비스 네 개

`mateone daemon` 하나가 데스크톱·단독 CLI·컨테이너 공통 기본 포트 **8081–8084**로 아래 네 서비스를 함께 실행합니다. `mateone start`를 쓰면 **5173** 포트로 웹 화면도 함께 열고, 사용 중인 포트를 브라우저에 자동 전달합니다.

- 8081 llm-bridge 모델 탐색 및 프로토콜 변환
- 8082 agent-runtime 파일, Git, CLI, 로컬 저장소
- 8083 relay 기기 연결 및 상태
- 8084 mcp-gateway MCP 도구 목록 및 실행

```bash
curl -fsS http://127.0.0.1:8081/health
curl -fsS http://127.0.0.1:8082/health
curl -fsS http://127.0.0.1:8083/health
curl -fsS http://127.0.0.1:8084/health
```

Git 오류는 8082와 폴더 권한도 확인합니다.

## 변경 사항과 리뷰

로컬 및 하이브리드 모드는 먼저 Runtime에 요청합니다. 로컬 모드에서는 오류를 바로 표시합니다. 하이브리드에서 일부 작업은 서버에서 재시도하며 서버에도 프로젝트가 필요합니다. 클라우드 모델로 `/review`를 실행하면 스테이징하지 않은 변경 사항이 외부로 전송될 수 있습니다.

![계정과 대화를 관리하는 Java의 localhost는 서버 자신을 가리킵니다.](../../../public/architecture.png)

[SVG](../../../public/architecture.svg) · [PNG](../../../public/architecture.png)

## 소스 위치

Java는 mateone-interfaces, mateone-application, mateone-domain 순서로 살펴보세요. 저장 경로는 `apps/web/src/lib/localWorkspaceStore.ts`, API는 `rust/crates/agent-runtime/src/server.rs`에서 확인합니다. 엔진 포함 방법은 [데스크톱 패키징](packaging.md)을 참고하세요.
