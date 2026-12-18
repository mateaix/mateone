[![MateOne · 여러 에이전트, 하나의 작업 공간.](docs/public/readme/en-cover.png)](docs/public/readme/en-cover.svg)

[English](README.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · [Español](README.es.md) · **한국어**　｜　[제품 소개](docs/content/ko/start/product.md) · [빠른 시작](#빠른-시작) · [데스크톱 앱](docs/content/ko/start/desktop.md) · [이중 평면 구조](#이중-평면-구조)

> Java 없는 개인용 모드 (~15초 시작) · 15개 로컬 코딩 CLI · 5개 언어 UI · Apache 2.0

**MateOne은 오픈 소스 AI 작업 공간입니다.** 브라우저에서 두 모델이 기획서를 각자 검토하게 하고, 데스크톱에서는 파트너에게 로컬 저장소 확인·Git 변경 리뷰·구현과 테스트 역할 분담까지 맡길 수 있습니다.

Codex, Claude Code, Gemini CLI를 함께 쓰고 계신가요? [Orca·T3 Code·AionUi·cmux·Happy·MateOne 비교](docs/content/ko/start/compare.md)를 확인해 보세요.

이미 Magpie를 쓰고 있다면 [Magpie 연결](docs/content/ko/models/local.md#magpie-연결)로 활성화된 모델과 라우팅 그룹을 바로 동기화할 수 있습니다.

> “문서에는 삭제 후 10초 안에 되돌릴 수 있다고 되어 있는데, 6초 만에 버튼이 사라졌어요.”

## 1 · 아이디어 비교

**0초에 ‘보고서’, 6초에 ‘예산’을 삭제했습니다. 9초에 실행 취소를 누르면 어떤 메모가 복구되나요?**

**Arena**를 열고 두 모델에 6초·9초·10초 시점의 화면 상태를 설명하게 하면, 첫 번째 버튼이 언제 사라지는지 전제 차이를 바로 찾을 수 있습니다.

| 가능한 설계 | 9초에 ‘예산’을 복구한 뒤 |
| --- | --- |
| 새 알림이 이전 알림을 덮어씀 | ‘보고서’의 실행 취소 버튼이 6초에 사라져 4초 먼저 없어집니다. |
| 메모마다 독립 타이머 유지 | ‘보고서’를 되돌릴 시간이 1초 남습니다. ‘예산’을 복구해도 마감 시간이 유지됩니다. |

[![Arena · 같은 질문에 두 모델을 나란히 비교](docs/public/screens/ko-arena.png)](docs/public/screens/ko-arena.png)

모든 메모에 10초가 주어져야 한다면 인수 기준은 단순합니다. **9초에 ‘예산’을 복구해도 ‘보고서’의 실행 취소 버튼은 10초까지 남아 있어야 합니다.**

두 답변이 도착하면 **Start Consensus Debate**로 서로의 가정(예: 페이지 새로고침 후 동작)을 검토한 뒤 결론을 채택하세요.

[체험 가이드 따라하기](docs/content/ko/start/intro.md) · [모델 비교 방법](docs/content/ko/workspace/arena.md)

## 2 · 함께 코드 추적하고 수정하기

데스크톱 앱에서 저장소를 열고, 방금 정한 규칙을 코딩 에이전트에게 그대로 전달하세요.

```text
삭제 핸들러, 실행 취소 알림, 타이머 정리 코드를 파일과 함수 이름으로 찾아 주세요.
두 번째 삭제가 첫 번째 타이머를 취소하는지 근거를 보여 주세요.
먼저 실패하는 테스트를 작성하고, 구현을 고치기 전에 내 승인을 기다려 주세요.
```

짧은 확인은 `@`로 관련 파일만 첨부하면 됩니다. 구현과 테스트를 나눌 때는 [에이전트 팀](docs/content/ko/workspace/orca.md)에서 역할을 분담하고, 동시 편집 전에 별도 워크트리를 할당한 뒤 실행하세요.

[![Git Diff · 대화 옆에서 변경 사항과 줄별 코멘트 확인](docs/public/screens/ko-diff.png)](docs/public/screens/ko-diff.png)

수정 후 `/diff`로 각 메모의 타이머가 분리되었는지, 테스트가 두 번의 삭제를 모두 다루는지 확인하세요. **`/review`는 스테이징되지 않은 변경 사항을 즉시 전송합니다.** 클라우드 모델을 쓰기 전에 외부 전송 가능 여부를 먼저 확인하세요.

[로컬 도구](docs/content/ko/models/local.md) · [코드 리뷰](docs/content/ko/workspace/review.md)

## 3 · 팀과 함께 검증하고 배포하기

**페이지를 새로고침한 뒤에도 실행 취소가 살아 있어야 하나요?** 구현과 테스트 모두 새로고침을 고려하지 않았다면 테스트가 전부 통과해도 제품 결정은 비어 있게 됩니다.

1. 워크플로에서 안내 문구 점검과 회귀 테스트를 병렬로 실행해 실제 만료 시간과의 차이를 찾습니다.
2. 두 결과를 승인 단계로 모아 담당자가 새로고침 후 동작을 확정하도록 합니다.
3. 정기 점검이 필요하면 [예약 작업](docs/content/ko/workspace/agents.md)으로 별도 등록하세요.

잠시 자리를 비웠다가 돌아왔다면 작업 받은편지함의 **입력 필요**를 확인하고, 덜 급한 항목은 2시간 미룰 수 있습니다.

[![Workflow · 병렬 검증 결과를 사람 승인 단계로 모으기](docs/public/screens/ko-approval.png)](docs/public/screens/ko-approval.png)

[승인 워크플로](docs/content/ko/workspace/workflow.md) · [예약 작업](docs/content/ko/workspace/agents.md)

## 빠른 시작

사용 환경에 맞는 시작 방법을 고르세요.

### 방법 A · 개인 PC에서 바로 쓰기 (Java·DB 불필요)

대화, 15개 로컬 코딩 CLI, Ollama/Magpie, 파일·Diff 리뷰, 로컬 메모리, 파트너 협업, 백그라운드 Cron 예약 작업까지 모두 내 컴퓨터에서 바로 실행됩니다.

- **데스크톱 앱 (`.dmg` / `.exe` / `.deb`)**: [GitHub Releases](https://github.com/mateai/mateone/releases)에서 내려받고 [데스크톱 가이드](docs/content/ko/start/desktop.md)에서 처음 실행 안내를 확인하세요.
- **터미널 단일 바이너리 실행**:

```bash
curl -fsSL https://raw.githubusercontent.com/mateai/mateone/main/scripts/install.sh | bash
mateone start --open
```

소스 코드 저장소가 있는 경우:

```bash
make start      # 웹 번들이 없으면 빌드 후 http://127.0.0.1:5173/chat?mode=local 열기
make dev-local  # Vite HMR + Rust 로컬 개발 모드 (JDK 불필요)
```

### 방법 B · 팀 서버 운영하기 (계정·공유 할당량·승인)

로컬 빌드 없이 미리 만들어진 이미지로 바로 실행할 수 있습니다:

```bash
docker compose -f docker-compose.prebuilt.yml up -d
```

또는 소스에서 빌드하여 전체 개발 스택을 시작하세요:

```bash
cp .env.example .env
docker compose up --build -d
```

```bash
make doctor     # 툴체인, 포트, Ollama 및 로컬 CLI 상태 점검
make dev        # 전체 스택 (Rust :8081-8084 + Java :18080 + Web :5173)
```

[MateOne](http://127.0.0.1:3000)이 열리면 로그인하거나 **로그인 건너뛰기(로컬 모드)**를 선택한 뒤 [모델을 연결](docs/content/ko/models/models.md)해 질문을 보내 보세요. 로컬 엔진 없이 컨테이너만 띄울 때는 **서버 전용**을 선택하세요.

## 연결 모드 선택

| 환경 | 선택할 모드 | 작업 실행 위치 |
| --- | --- | --- |
| 내 컴퓨터 혼자 사용 (Java·DB 없음) | 로컬 (Java 불필요) | 15개 CLI, Ollama/Magpie, Git Diff, 로컬 메모리, Cron 예약 작업을 모두 `~/.mateone/`에서 실행합니다. |
| 팀 계정과 로컬 저장소 함께 사용 | 하이브리드 | Java가 팀 계정·공유 대화·승인을 맡고, 로컬 Rust 엔진이 파일·Git·CLI를 처리합니다. |
| 브라우저 또는 컨테이너만 사용 | 서버 전용 | 팀 서버가 접근할 수 있는 모델과 디렉터리만 사용합니다. |

[연결 설정](docs/content/ko/start/settings.md) · [로컬 데이터와 백업](docs/content/ko/engineering/storage.md)

## 이중 평면 구조

**팀 대화는 보이는데 왜 로컬 저장소는 열리지 않을까요?** 하이브리드 모드에서는 팀 대화가 Java로, 파일과 Git은 로컬 Rust 엔진(`8081–8084`)으로 각각 전달되기 때문입니다. `/diff`가 실패하면 먼저 작업 디렉터리와 `agent-runtime` 상태를 확인하세요.

[![작업 공간, Java 제어 평면, Rust 실행 평면 및 저장소 구조](docs/public/architecture.png)](docs/public/architecture.svg)

[요청 경로 따라가기](docs/content/ko/engineering/architecture.md) · [데스크톱 패키징](docs/content/ko/engineering/packaging.md) · [Architecture notes](ARCHITECTURE.md)

## 더 알아보기

- **사용 안내** · [한국어 매뉴얼 홈](docs/content/ko/start/home.md) · [로컬 CLI 및 모델 연결](docs/content/ko/models/local.md)
- **배포 및 API** · [설치와 실행](docs/content/ko/start/install.md) · [API 레퍼런스](docs/API.md) · [Architecture](ARCHITECTURE.md)
- **기여 및 정책** · [Contributing](CONTRIBUTING.md) · [Governance](GOVERNANCE.md) · [Code of Conduct](CODE_OF_CONDUCT.md) · [Support](SUPPORT.md) · [Changelog](CHANGELOG.md) · [Security](SECURITY.md) · [전체 문서](docs/README.md)

MateOne은 [Apache 2.0 라이선스](LICENSE)로 배포됩니다 ([NOTICE](NOTICE) 참고).
