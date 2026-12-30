[![MateOne · 여러 에이전트, 하나의 작업 공간.](docs/public/readme/ko-cover.png)](docs/public/readme/ko-cover.svg)

[English](README.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · [Español](README.es.md) · **한국어**　｜　[제품 소개](docs/content/ko/start/product.md) · [빠른 시작](#빠른-시작) · [데스크톱 앱](docs/content/ko/start/quickstart.md) · [이중 평면 구조](#이중-평면-구조)

[GitHub · 소스 코드](https://github.com/mateaix/mateone) · [릴리스](https://github.com/mateaix/mateone/releases) · [Issues](https://github.com/mateaix/mateone/issues)

> **클라이언트·서버 동시 공개(Rust + Java)** · **개인 모드는 Java 불필요** · **코딩 CLI 30종(16종 ACP)** · **텔레메트리 없음** · **5개 언어** · **Apache 2.0**

**어떤 코딩 CLI든 원하는 모델로 실행하세요—나란히 비교하고, 기밀은 로컬에서 가리고, 팀 서버까지 직접 호스팅합니다.**

내장 Rust 브리지를 통해 **30종 로컬 코딩 CLI**(Claude Code, Codex, Gemini, Kimi, Aider 등)를 기존 구독, API 키 또는 로컬 Ollama/Magpie와 연결하고, 요청이 기기를 떠나기 전에 키와 민감 정보를 자동으로 가립니다. Arena에서 나란히 비교하고 격리된 Git 워크트리와 로컬 Diff로 검토한 뒤, RBAC·IM 승인·비용 관리가 필요할 때만 같은 Apache 2.0 저장소의 Java 서버를 켜세요.

[첫 질문](docs/content/ko/start/quickstart.md) · [CLI 연결](docs/content/ko/models/supported-clis.md) · [변경 검토](docs/content/ko/workspace/diff-review.md) · [승인 설정](docs/content/ko/workspace/automation-and-goals.md)

![MateOne v0.3.3 실제 데모 — 30종 AI CLI와 Diff, 코드/Git, Rust 멀티 DB 자동 마스킹, SSH 적대적 리뷰, 컬러 API 테스트, 지식 볼트, 인터랙티브 Artifacts](docs/public/readme/mateone-demo.gif)

## MateOne에서 AI 팀이 협업하는 방식

하나의 목표가 3개의 격리된 Git 워크트리로 나뉘어 실행되고, 사람의 검토 게이트를 거쳐 검증된 패치로 합쳐집니다.

[![멀티 에이전트 오케스트레이션 — 하나의 목표, 세 개의 격리 워크트리, 검증된 패치](docs/public/readme/ko-orchestration.png)](docs/public/readme/ko-orchestration.svg)

## 한눈에 보는 MateOne

| 영역 | 지금 바로 되는 기능 |
| --- | --- |
| **시나리오 앱·프로젝트·터미널 없는 실행** | 3D 아이콘 시나리오 앱 11종, 조합 세트, `/app` 맞춤 생성과 파트너 바인딩을 지원합니다. 프로젝트마다 전용 폴더와 자동 로컬 Git 스냅샷·격리 복사본을 제공하며, **터미널 없이** Node / Python / 정적 웹 / Blender 프로젝트를 원클릭 실행(실시간 로그·`SIGTERM` 정상 종료), Cron 식 없는 예약 실행(`매일 08:30` / `평일 09:00` / `매시간`), `Node.js`·`Python 3`·`uv/uvx`·`Git`·`Blender 3D` 확인 및 원클릭 설치(`brew` / `winget`)를 지원합니다. 우측 패널에서 이미지와 Three.js `.glb` 3D 모델을 바로 미리 볼 수 있습니다. |
| **30종 CLI + 로컬 브리지** | 국내 9종·글로벌 21종 CLI(16종 ACP 웜 풀 + Codex App Server)를 자동 탐지하고 TOML/JSON/YAML 기본 모델을 읽어 손상 shim을 제외합니다. **ACP 전용** 필터, 단건/일괄 테스트, 로컬 모델 기반 CLI 구동을 지원합니다. |
| **Arena 비교·합의 토론** | `로컬 vs 클라우드`, `모델 vs CLI`, `CLI vs CLI` 프리셋과 A ⇄ B 교체를 제공합니다. **블라인드 모드**는 상호 비평·심판까지 이름을 가리며, Diff 뷰, 속도/비용 요약, **W-L-T 순위표**, `.md` 복사/저장, `Alt+B` / `Alt+D`를 지원합니다. |
| **4프로토콜 네이티브 멀티모달** | 이미지 붙여넣기/드래그와 라이트박스 주석을 지원합니다. Rust `llm-bridge`가 **OpenAI Chat ⇄ Responses ⇄ Anthropic ⇄ Gemini** 간 이미지를 변환해 `codex`, `opencode`, `aider`, ACP로 직접 보냅니다. |
| **병렬 에이전트 팀 & Worktree** | 독립 Git 워크트리에서 병렬 작업하며 **Split / Unified Diff 뷰**(파일 필터·턴 완료 자동 갱신), 스마트 코드 블록(줄바꿈·터미널 프리필), 롤백 영향 미리보기, 간결한 도구 호출 카드와 승인 확인을 제공합니다. |
| **일상 작업 편의 기능** | 2단 모델 선택기 및 추론 강도 바, 샌드박스 HTML 미리보기·Markdown/HTML/PDF 결과물 카드, 채팅 내 병렬 Squad, 파트너/그룹 실시간 진행 표시(이력·타이머·도구 상태), 능동형 스킬과 MCP 플레이그라운드(`team_*` / `plugin_*`), 시각적 Cron 빌더, **8개 IM 플랫폼**, 12주 히트맵. |
| **개인 단독 → 엔터프라이즈 서버** | 개인은 Java 없는 SQLite 모드로 즉시 실행하고, 팀·기업은 하이브리드/Docker Compose로 멀티테넌트 RBAC, Flyway V6/V7 영속화, 거버넌스 콘솔, 실시간 SSE 동기화, IM 승인 발송, SSH/샌드박스 원격 실행 및 ROI 집계를 확장할 수 있습니다. |
| **SSH 운영 워크벤치 & 홈 게이트웨이** | 순수 Rust SSH 워크벤치(`/ssh`, C 의존성 없음): `~/.ssh/config` 자동 동기화, 키체인/SSH Agent 인증, JumpHost·포트 포워딩, 멀티탭/분할 `xterm.js` WebGL 터미널, SFTP 드래그 업로드 및 LF/CRLF 편집기, 고위험 차단·**적대적 리뷰** 게이트, SQLite 감사 원장, 녹화 재생, 일괄 실행 및 13개 `ssh_*` MCP 도구. 단일 포트 홈 원격 게이트웨이는 페어링 잠금 해제, Wake-on-LAN(WOL), SSH 키 배포와 원격 터미널을 지원합니다. |
| **브라우저 조작·Computer Use·Android ADB** | Chrome/Edge MV3 확장(`apps/chrome-extension`)과 격리 Chrome CDP를 내장하며 `sidebar` 기본값·미연결 시 자동 폴백과 URL 보정을 지원합니다. macOS / Windows / Linux Computer Use(13개 함수 동등성, 다국어 앱 별칭 가시 실행, 안전 가드)와 Android ADB가 43개 자동화 MCP 도구(`:8084/mcp` 총 89개)를 제공하며 CLI와 직접 연결 클라우드/로컬/BYOK 모델에서 바로 호출됩니다. |
| **서명된 데스크톱 자동 업데이트** | `v0.2.0`부터 Ed25519 서명 검증을 거치는 앱 내 자동 업데이트를 지원합니다(GitHub Releases 기본 + Gitee `docs/releases/latest-gitee.json` 폴백). |
| **순수 Rust 코드·Git 워크벤치(`/git`)** | IDE 없이 4개 탭으로 동작(`mateone-git-studio`): 커밋·이중 Diff(우클릭 삭제/되돌리기/`.gitignore`), SVG 토폴로지 로그, 멀티탭 가상 코드 리더(Blame, `⌘P`/`⌘⇧F`/`⌘F`/`⌘⇧O`, 우클릭 모두 닫기/다른 탭 닫기, 8탭 LRU 상한), 통합 PR 탭과 커밋 후 자동 새로고침 지원. |
| **Artifacts·자동 승인·아이케어 그린·내보내기** | `/artifacts` 스튜디오(`mateone-artifact-engine`, 격리 `/a/{ref}/`, Three.js PBR 3D), `기본 / 자동 승인 / 전체 접근 / 계획` 권한 모드, 눈 보호 그린 테마와 전체 글꼴 확대(`90%–125%`), **CJK 인식 표** 및 전체 화면 모달, 완전한 GFM HTML 내보내기 및 네이티브 PDF 인쇄 지원. 웹 메인 번들 **−56.8% gzip** 절감. |
| **멀티 DB·API/QA·툴킷(`v0.3.2`)** | OpenSSL 없는 [멀티 DB 워크벤치](docs/content/ko/workspace/workbench-tools.md)(7개 엔진·ER 다이어그램·3계층 감사·7개 `db_*` MCP 도구), [API/QA 스튜디오·통합 로그](docs/content/ko/workspace/workbench-tools.md), **⌘K 오프라인 툴킷**(내장 전체 화면), OS 우클릭 연동 [코드·Git](docs/content/ko/workspace/diff-review.md), [상태 및 장치](docs/content/ko/workspace/automation-and-goals.md), `/goal` 루프·내장 워크플로·강제 종료 자동 재개·Codex 예열 풀 지원. |
| **Knowledge Vault·네이티브 FFI(`v0.3.3`)** | Obsidian 호환 로컬 **Knowledge Vault**(`~/.mateone/vault/`·`[[wikilink]]` 그래프·DLP·하이브리드 검색·신규 MCP 도구 3종으로 총 **`89`개**), macOS 네이티브 CG/AX FFI(최대 1000× 고속화) 및 구조화 JSON 요약, 호스트 중심 SSH 운영·전체 너비 듀얼 SFTP(`Ctrl+\``)·모니터 7종 업그레이드, IDEA급 전역 검색·대규모 Worktree 최적화, 컬러 JSON API Studio, `UiWorkbenchShell` 및 **Quiet Mineral & Ink** 5개 테마 지원. [v0.3.3 노트](docs/releases/en/0.3.3.md). |

## 빠른 시작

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

터미널을 열어 두고 [127.0.0.1:5173/chat?mode=local](http://127.0.0.1:5173/chat?mode=local) 에서 [모델을 연결](docs/content/ko/start/quickstart.md)하세요. 첨부 없이 “OK만 답해 줘”를 보내 응답을 확인하세요. 로컬 CLI도 질문과 코드를 클라우드로 보낼 수 있습니다.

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

[MateOne](http://127.0.0.1:3000) · [설치 안내](docs/content/ko/start/quickstart.md) · [연결 모드](docs/content/ko/support/config-schema.md)

> “문서에는 삭제 후 10초 안에 되돌릴 수 있다고 되어 있는데, 6초 만에 버튼이 사라졌어요.”

## 1 · 아이디어 비교

**0초에 ‘보고서’, 6초에 ‘예산’을 삭제했습니다. 9초에 실행 취소를 누르면 어떤 메모가 복구되나요?**

**Arena**(`로컬 vs 클라우드` / `모델 vs CLI` / `CLI vs CLI` 프리셋 지원)에서 6·9·10초 시점의 화면 상태를 물어보세요. `Alt+B` **블라인드 모드**로 편견 없이 평가하고, `Alt+D` **Diff 뷰**(차이만 보기)로 전제 차이를 바로 찾습니다.

| 가능한 설계 | 9초에 ‘예산’을 복구한 뒤 |
| --- | --- |
| 새 알림이 이전 알림을 덮어씀 | ‘보고서’의 실행 취소 버튼이 6초에 사라져 4초 먼저 없어집니다. |
| 메모마다 독립 타이머 유지 | ‘보고서’를 되돌릴 시간이 1초 남습니다. ‘예산’을 복구해도 마감 시간이 유지됩니다. |

[![Arena · 같은 질문에 두 모델을 나란히 비교](docs/public/readme/ko-arena.png)](docs/public/screens/ko-arena.webp)

모든 메모에 10초가 주어져야 한다면 인수 기준은 단순합니다. **9초에 ‘예산’을 복구해도 ‘보고서’의 실행 취소 버튼은 10초까지 남아 있어야 합니다.**

답변 후에는 요약 바(속도 차·유사도·토큰·비용)를 확인하고 **무승부** 기록 또는 승자 채택으로 **W-L-T 순위표**를 갱신하거나 `.md` 보고서를 저장할 수 있습니다. **Start Consensus Debate**로 서로의 가정을 교차 검토한 뒤 결론을 채택하세요.

[체험 가이드 따라하기](docs/content/ko/start/quickstart.md) · [모델 비교 방법](docs/content/ko/workspace/arena.md)

## 2 · 함께 코드 추적하고 수정하기

데스크톱 앱에서 저장소를 열고 **30종의 로컬 CLI**(Claude Code, Codex, Gemini CLI, Kimi Code, Qoder, Qwen Code, Aider, Copilot, Goose, Amp, Droid, Cline, Kiro, Augment, Kilo, Crush, Vibe, OpenHands, Rovo Dev, Roo Code, Plandex 등) 중 하나를 선택해 코드 근거를 확인하세요.

```text
삭제 핸들러, 실행 취소 알림, 타이머 정리 코드를 파일과 함수 이름으로 찾아 주세요.
두 번째 삭제가 첫 번째 타이머를 취소하는지 근거를 보여 주세요.
먼저 실패하는 테스트를 작성하고, 구현을 고치기 전에 내 승인을 기다려 주세요.
```

짧은 확인은 `@`로 관련 파일이나 주석 스크린샷을 첨부하면 됩니다. 구현과 테스트를 나눌 때는 [에이전트 팀](docs/content/ko/workspace/automation-and-goals.md)에서 별도 워크트리를 할당한 뒤 실행하세요.

![에이전트 팀 · 격리된 Git 워크트리에서 병렬 협업](docs/public/readme/ko-team.png)

수정 후 대화 옆에서 `/diff`로 각 메모의 타이머가 분리되었는지, 테스트가 두 번의 삭제를 모두 다루는지 확인하세요. **`/review`는 스테이징되지 않은 변경 사항을 즉시 전송합니다.** 클라우드 모델을 쓰기 전에 외부 전송 가능 여부를 먼저 확인하세요.

[![Git Diff · 대화 옆에서 변경 사항과 줄별 코멘트 확인](docs/public/readme/ko-diff.png)](docs/public/screens/ko-diff.webp)

[로컬 도구](docs/content/ko/models/supported-clis.md) · [코드 리뷰](docs/content/ko/workspace/diff-review.md)

## 3 · 팀과 함께 검증하고 배포하기

**페이지를 새로고침한 뒤에도 실행 취소가 살아 있어야 하나요?** 구현과 테스트 모두 새로고침을 고려하지 않았다면 테스트가 전부 통과해도 제품 결정은 비어 있게 됩니다.

1. 워크플로에서 안내 문구 점검과 회귀 테스트를 병렬로 실행해 실제 만료 시간과의 차이를 찾습니다.
2. 두 결과를 승인 단계로 모아 담당자가 새로고침 후 동작을 확정하도록 합니다.
3. 정기 점검이 필요하면 [예약 작업](docs/content/ko/workspace/automation-and-goals.md)으로 별도 등록하세요.

잠시 자리를 비웠다가 돌아왔다면 작업 받은편지함의 **입력 필요**를 확인하고, 덜 급한 항목은 2시간 미룰 수 있습니다.

[![Workflow · 병렬 검증 결과를 사람 승인 단계로 모으기](docs/public/readme/ko-approval.png)](docs/public/screens/ko-approval.webp)

[승인 워크플로](docs/content/ko/workspace/automation-and-goals.md) · [예약 작업](docs/content/ko/workspace/automation-and-goals.md)

## 다른 AI 코딩 도구와 다른 점

| 비교 항목 | 단일 CLI 래퍼 | 클라이언트 오픈 + 폐쇄형 클라우드 | **MateOne** |
| --- | --- | --- | --- |
| **백엔드 소스 코드** | 없음 / 로컬 스크립트 | 비공개 서버 | **동일 저장소 Apache 2.0(Rust + Java)** |
| **로그인 없는 사용** | 단일 터미널 | 팀 기능 클라우드 종속 | **단독 완결(Java 불필요 SQLite)** |
| **지원 CLI 수** | 1종 | 보통 3~5종 | **30종(16종 ACP 웜 풀 + 일괄 테스트)** |
| **Ollama/Magpie CLI 브리지** | 환경 변수 수동 설정 | 제한적 | **Rust 4프로토콜 멀티모달 브리지** |
| **Arena 비교 & 합의 토론** | 없음 | 없음 | **블라인드·Diff·W-L-T·`.md` 저장** |
| **사용량 텔레메트리** | 도구별 상이 | 공식 빌드 기본 활성 다수 | **분석 SDK 없음·백그라운드 전송 없음** |

## 연결 모드 선택

| 환경 | 선택할 모드 | 작업 실행 위치 |
| --- | --- | --- |
| 내 컴퓨터 혼자 사용 (Java·DB 없음) | 로컬 (Java 불필요) | 로컬 엔진이 선택한 폴더를 읽고 설치된 CLI를 실행합니다. |
| 팀 계정과 로컬 저장소 함께 사용 | 하이브리드 | Java가 팀 계정·공유 대화·승인을 맡고, 로컬 Rust 엔진이 파일·Git·CLI를 처리합니다. |
| 브라우저 또는 컨테이너만 사용 | 서버 전용 | 팀 서버가 접근할 수 있는 모델과 디렉터리만 사용합니다. |

[연결 설정](docs/content/ko/support/config-schema.md) · [로컬 데이터와 백업](docs/content/ko/security/data-privacy.md)

## 이중 평면 구조

**팀 대화는 보이는데 왜 로컬 저장소는 열리지 않을까요?** 하이브리드 모드에서는 팀 대화가 Java로, 파일과 Git은 로컬 Rust 엔진(`8081–8084`)으로 각각 전달되기 때문입니다. `/diff`가 실패하면 먼저 작업 디렉터리와 `agent-runtime` 상태를 확인하세요.

[![작업 공간, Java 제어 평면, Rust 실행 평면 및 저장소 구조](docs/public/architecture.ko.png)](docs/public/architecture.ko.svg)

[요청 경로 따라가기](docs/content/ko/support/architecture-dev.md) · [데스크톱 패키징](docs/content/ko/support/architecture-dev.md) · [Architecture notes](ARCHITECTURE.md)

## 개인정보 보호 및 로컬 데이터

- **사용 통계를 수집하지 않습니다.** 소스 빌드와 데스크톱 패키지 모두 외부 분석 SDK나 강제 클라우드 로그인을 포함하지 않습니다.
- **API 키는 로컬에 암호화 저장합니다.** AES-256-GCM 암호화를 사용하며 실행 기록은 SHA-256 해시 체인으로 남깁니다.
- **전송 경로를 먼저 보여 줍니다.** 요청 전에 로컬 Ollama/LM Studio인지 외부 API나 Magpie 라우팅인지 바로 확인할 수 있습니다.

## 더 알아보기

Codex, Claude Code, Gemini CLI를 함께 쓰고 계신가요? [Orca·T3 Code·AionUi·cmux·Happy·MateOne 비교](docs/content/ko/start/product.md)를 확인해 보세요.

이미 Magpie를 쓰고 있다면 [Magpie 연결](docs/content/ko/models/supported-clis.md)로 활성화된 모델과 라우팅 그룹을 바로 동기화할 수 있습니다.

- **사용 안내** · [한국어 매뉴얼 홈](docs/content/ko/start/home.md) · [13편 실전 공략(프롬프트·리뷰)](docs/content/ko/playbooks/prompt-engineering.md) · [적대적 리뷰](docs/content/ko/playbooks/adversarial-review.md) · [30종 로컬 CLI 및 브리지](docs/CLI_AND_BRIDGE.md) · [Blender 3D 및 MCP](docs/content/ko/workspace/blender-mcp.md)
- **배포 및 API** · [설치와 실행](docs/content/ko/start/quickstart.md) · [API 레퍼런스](docs/API.md) · [Architecture](ARCHITECTURE.md)
- **기여 및 정책** · [Contributing](CONTRIBUTING.md) · [Governance](GOVERNANCE.md) · [Code of Conduct](CODE_OF_CONDUCT.md) · [Support](SUPPORT.md) · [Changelog](CHANGELOG.md) · [v0.3.1 Release Notes](docs/releases/en/0.3.1.md) · [v0.3.0 Release Notes](docs/releases/en/0.3.0.md) · [Security](SECURITY.md) · [전체 문서](docs/README.md)

## 지원 및 기여

[버그 신고](https://github.com/mateaix/mateone/issues/new?template=bug_report.yml) · [기능 제안](https://github.com/mateaix/mateone/issues/new?template=feature_request.yml) · [취약점 비공개 신고](SECURITY.md)

운영체제, 연결 모드, 재현 절차와 예상 결과를 적고 키, 개인 경로와 프로젝트 내용은 지워 주세요. 첫 기여로 설치 문제를 재현하고 [다섯 언어 안내서](docs/README.md)에 확인 절차를 추가해 보세요.

MateOne은 [Apache 2.0 라이선스](LICENSE)로 배포됩니다 ([NOTICE](NOTICE) 참고).
