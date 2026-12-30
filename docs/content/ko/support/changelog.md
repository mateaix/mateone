# 변경 로그

MateOne 정식 릴리스의 주요 변경 사항과 업그레이드 안내입니다. 전체 이력과 설치 파일은 [GitHub Releases](https://github.com/mateaix/mateone/releases), [Gitee Releases](https://gitee.com/mateos/mateone/releases) 또는 저장소의 [CHANGELOG.md](https://github.com/mateaix/mateone/blob/main/CHANGELOG.md)에서 확인할 수 있습니다.

## v0.3.3 — 2026-12-30

상세 기록: [docs/releases/en/0.3.3.md](https://github.com/mateaix/mateone/blob/main/docs/releases/en/0.3.3.md) · [中文](https://github.com/mateaix/mateone/blob/main/docs/releases/zh-CN/0.3.3.md)

- **Obsidian 호환 로컬 Knowledge Vault**: `~/.mateone/vault/` 양방향 Markdown + `[[wikilink]]` 그래프 동기화, 저장 전 DLP 마스킹, 하이브리드 검색(BM25 + Semantic + PPR + ACT-R + MMR), 저위험 자동 진화 및 충돌 수신함, 그래프 뷰, SSH/DB 자동 결정화, 신규 MCP 도구 3종(`:8084/mcp` 총 **`89`개**)을 추가했습니다.
- **네이티브 macOS CG/AX FFI 및 구조화 MCP 요약**: `computer_list_windows`를 `20,000 ms`에서 **`21.3 ms`**(필터 **`4.6 ms`**), `computer_get_window_state`를 **`15.5 ms`**, `computer_status`를 **`4.9 ms`**로 단축하고 43개 자동화 MCP 도구에 구조화 JSON 요약을 제공합니다.
- **SSH 운영 개편 및 호스트 모니터 7종 업그레이드**: 호스트 중심 단계적 탐색, 접이식 공유 하단 터미널(`Ctrl+\``)을 갖춘 100% 너비 듀얼 SFTP, 기본 단일 창 멀티 터미널 탭 전환, 중복 제거 상단 바, 가상 마운트 필터, 컨테이너 로그/AI 진단, OS별 로그 프리셋, 서비스 `Start`, 프로브 루프 수정 및 원클릭 연결을 반영했습니다.
- **코드·Git, 멀티 DB, API Studio 고도화**: IDEA급 전역 퍼지 검색, 리더 우클릭 메뉴 및 선택 영역 AI 팝오버, Worktree 접기 및 180줄 Diff 윈도잉, Rust `spawn_blocking` + `porcelain=v2`(`317 ms` → `194 ms`), `status` 프리페치/중복 제거 및 `preferredFilePath`; SQL 편집기/AI 질의 강화; API Studio `User-Agent`/`gzip`/Chrome cURL/`queryParams` 수정(실 API 12/12 통과)과 컬러 JSON 접기·검색을 추가했습니다.
- **`UiWorkbenchShell` 및 Quiet Mineral & Ink 팔레트**: 5개 테마 전반에 통일된 시맨틱 토큰을 적용해 `#38bdf8` 및 저대비 색상을 제거하고, 5개 언어 Diátaxis 문서 체계(236페이지)로 재구성했습니다.

## v0.3.2 — 2026-12-29

상세 기록: [docs/releases/en/0.3.2.md](https://github.com/mateaix/mateone/blob/main/docs/releases/en/0.3.2.md) · [中文](https://github.com/mateaix/mateone/blob/main/docs/releases/zh-CN/0.3.2.md)

- **순수 Rust 코드 및 Git 워크벤치**: 가상화 커밋·듀얼 Diff(우클릭 삭제/`.gitignore`), SVG 토폴로지, 멀티탭 리더(Blame·8탭 LRU·일괄 닫기), 통합 PR, 자동 갱신, 14개 OS 우클릭 연결 프로그램 연동.
- **순수 Rust 멀티 DB와 3계층 보안 감사**: OpenSSL 없이 PostgreSQL, MySQL, SQLite, ClickHouse, Redis, MSSQL, MongoDB를 지원하며 자동 감지, 멀티탭 SQL, 가상화 그리드, ER 다이어그램, 점검, AST 가드, 마스킹, TOCTOU 토큰, SHA-256 감사 원장, 7개 `db_*` MCP 도구 포함.
- **API·QA 스튜디오, 컨테이너/K8s 및 통합 로그**: HTTP 러너, HAR 비교, PRD 체크리스트, Docker/K8s 조회, TraceID 기반 통합 로그 검색 제공.
- **⌘K 오프라인 툴킷**: JWT, Cron, JSON Diff, 정규식, 인코딩/타임스탬프, 로컬 포트 6종과 알약 최소화·워크벤치 내장 전체 화면 지원.
- **Artifacts 3D 및 장치 상태**: 격리 런타임, Three.js PBR 3D 댓글 핀, 11개 `artifact_*` MCP 도구(총 **86개**), SSE 실시간 동기화, QR 페어링, WOL 추가.
- **`/goal` 루프·UX·성능**: 기존 독립 페이지를 `/goal` 및 내장 `/workflow`로 통합하고, 4단계 권한 모드, 받은 편지함 수정, 강제 종료 자동 재개, Codex 예열, Office/PPTX 미리보기, 아이케어 그린, 네이티브 PDF 인쇄, CJK 표 최적화 적용.

## v0.3.1 — 2026-12-27

상세 기록: [docs/releases/en/0.3.1.md](https://github.com/mateaix/mateone/blob/main/docs/releases/en/0.3.1.md) · [中文](https://github.com/mateaix/mateone/blob/main/docs/releases/zh-CN/0.3.1.md)

- **크로스플랫폼 SSH 및 자동화 운영 워크벤치(`/ssh`)**: 순수 Rust 크레이트(C 의존성 없음)로 SSH 설정 자동 동기화, 키체인/SSH Agent 인증, JumpHost·포트 포워딩, 멀티탭/분할 WebGL 터미널, SFTP 드래그 업로드 및 LF/CRLF 편집기, 고위험 차단·적대적 리뷰 게이트, SQLite 감사 원장, 세션 녹화/재생, 일괄 실행, 13개 `ssh_*` MCP 도구를 제공합니다.
- **원격 연결 및 홈 게이트웨이**: 단일 포트 Rust 원격 접근 엔진으로 집 PC의 작업 공간과 터미널에 원격 접속할 수 있으며, 페어링 잠금 해제, Wake-on-LAN(WOL), SSH 피어 키 관리, 락프리 텔레메트리, 무버퍼 프록시, 데몬 자동 시작을 지원합니다.
- **브라우저 자동화(확장 + 격리 Chrome + 3대상 라우터)**: MV3 확장을 내장(6자리 페어링, WS 첫 프레임 인증, 도메인 정책, 리다이렉트 차단, 탭 마스킹, 안전 업로드, 관측, 빠른 클립)하고 격리 Chrome CDP 백엔드, 자동 폴백, URL 보정, 18개 `browser_*` MCP 도구를 제공합니다.
- **Computer Use 및 Android ADB 자동화**: macOS / Windows / Linux 13개 함수 드라이버 동등성, 다국어 앱 별칭을 포함한 가시적 앱 실행, 창/AX 검사, 화면 캡처, 포인터/키보드 시퀀스, 안전 가드, 일시정지, Android ADB(`computer_*` 18 + `android_*` 7, 총 73개 MCP 도구)를 추가했습니다.
- **직접 연결 모델의 네이티브 MCP 도구 호출 루프**: 클라우드·로컬·BYOK 모델도 스트리밍 `tool_calls` 조립, `structuredContent` 우선 파싱, 대용량 base64 축소, 자동 폴백을 통해 로컬 MCP 도구를 직접 실행합니다.
- **클라우드 게이트웨이·UI 개선·의존성 업그레이드**: 채널 라우팅/별칭/할인 표시, 모델 선택기 출처별 브랜드 로고, 3 OS 프레임리스 타이틀바/레이아웃 개선, 시작 프롬프트 말줄임 수정, 스케줄러 P0 수정, 전체 스택 의존성 업그레이드를 완료했습니다.

## v0.3.0 — 2026-12-25

상세 기록: [docs/releases/en/0.3.0.md](https://github.com/mateaix/mateone/blob/main/docs/releases/en/0.3.0.md) · [中文](https://github.com/mateaix/mateone/blob/main/docs/releases/zh-CN/0.3.0.md)

- **시나리오 앱 및 3D 아이콘 체계**: 기본 앱 11종(Blender 3D 제작 포함), 조합 세트 3종, 32개 3D 아이콘 × 10색 팔레트, 채팅 내 `/app` 맞춤 생성과 파트너 바인딩을 지원합니다.
- **관리형 프로젝트 및 자동 로컬 Git**: 전용 폴더 자동 생성·탐색, 턴별 로컬 스냅샷, 격리 복사본(Git Worktree) 원클릭 병합, 깨끗한 작업 트리의 최근 스냅샷 Diff 폴백, 대용량 3D 파일 자동 `.gitignore`를 추가했습니다.
- **터미널 없는 실행·Cron 없는 예약·내장 런타임**: Node / Python / 정적 웹 / Blender를 자동 감지해 실시간 로그와 `SIGTERM` 정상 종료를 제공하며, 프로젝트 프리셋 예약 카드와 `brew` / `winget` 기반 내장 런타임 관리(`Node.js`, `Python 3`, `uv / uvx`, `Git`, `Blender 3D`)를 추가했습니다.
- **실제 MCP 런타임 및 멀티모달 3D 미리보기**: 외부 `stdio` / `http` / `sse` MCP 게이트웨이 집계 및 안내형 설정, 앱 ⇄ 플러그인 ⇄ 스킬 ⇄ MCP 양방향 연결, 우측 패널 이미지·Three.js `.glb` 3D 미리보기를 지원합니다.
- **CLI / ACP 안정화 및 테스트 정렬**: `ToolLoopDetector` 중복 제거, 순수 채팅 샌드박스 격리, Magpie 우선 라우팅, 예약 오탐 방지, 시크릿 플레이스홀더 정리, `MarketplaceControllerTest`(14 플러그인) 정렬을 완료했습니다.

## v0.2.1 — 2026-12-24

상세 기록: [docs/releases/en/0.2.1.md](https://github.com/mateaix/mateone/blob/main/docs/releases/en/0.2.1.md) · [中文](https://github.com/mateaix/mateone/blob/main/docs/releases/zh-CN/0.2.1.md)

- **2단 모델 선택기, 추론 강도 바 및 결과물 카드**: 준비된 CLI 우선 정렬 및 검색 모델 선택기, 추론 강도 제어, 샌드박스 HTML 실시간 미리보기, Markdown / HTML / PDF 결과물 카드, 사이드바 요약, 다음 단계 제안 바를 추가했습니다.
- **능동형 스킬, MCP 플레이그라운드 및 마켓 연동**: 상시 기능 팝오버, `SKILL.md` 가져오기/편집, 실시간 MCP 도구 실행기를 추가하고 플러그인/에이전트 마켓 상세 화면(8개 역할 팩, 원클릭 설치, 시작 프롬프트)을 개선했습니다.
- **채팅 내 병렬 Squad 및 명칭 정리**: 대화 안에서 2역할 병렬 팀을 실행하고 자동 종합합니다. MCP 도구 이름을 `team_*` / `plugin_*` 로 통일하고 기본 경로를 `/teams` 로 전환했습니다(`/orca` 호환 유지).
- **파트너 스튜디오 및 이력 관리**: 인플레이스 파트너/그룹 생성 모달(AI 초안, NFKC 중복 검사, Markdown 미리보기), 기본 세션 자동 재개, 전용 이력 팝오버, 대체 모델 칩, 플러그인 연동, 이름 확인 삭제 모달, 카드 고정을 추가했습니다.
- **그룹 실시간 진행 표시 및 실행 안정화**: 실시간 발언 카드(경과 타이머, 도구/추론 상태)와 문구가 통일된 `@멘션만 응답` 안내를 추가하고, 빈 토픽 컨텍스트 유지, 메인 탭 강조 수정, `@` 아바타 표시, 자동 스크롤, 신규 작업 큐 마이그레이션, 중단 시 부분 저장, `중지됨` 배지, 실제 CLI 취소를 구현했습니다.
- **저해상도 반응형 레이아웃 개선**: 사이드바가 열린 `1024px–1279px` 환경에서 그룹 채팅, 7개 마스터-디테일 화면, 카드 그리드, 컴팩트 탭의 압축과 잘림 문제를 해결했습니다.

## v0.2.0 — 2026-12-22

상세 기록: [docs/releases/en/0.2.0.md](https://github.com/mateaix/mateone/blob/main/docs/releases/en/0.2.0.md) · [中文](https://github.com/mateaix/mateone/blob/main/docs/releases/zh-CN/0.2.0.md)

- **30종 로컬 CLI 및 4프로토콜 멀티모달 브리지**: 지원 CLI를 30종(16종 ACP 웜풀)으로 확대하고, 손상된 shim 필터링, 네이티브 시스템 지침 라우팅, 일괄 읽기 전용 테스트를 추가했습니다. Rust `llm-bridge`는 OpenAI Chat, Responses, Anthropic, Gemini 간 이미지를 양방향 변환합니다.
- **코드 리뷰, Diff 및 채팅 UX 개선**: Split / Unified Git Diff 뷰, 파일 필터, 라이트/다크 시맨틱 색상, 긴 코드 블록 자동 접기 및 터미널 미리 채우기, 플랫한 도구 호출 요약, 롤백 확인 미리보기, 여러 줄 LaTeX 렌더링, 실제 컨텍스트 사용량 링, 메시지별 모델 표시를 추가했습니다.
- **Arena 비교 강화**: 빠른 매치 프리셋, 좌우 전환, 전 구간 블라인드 모드, 줄 단위 Diff 필터, 요약 지표 바, 무승부 기록 및 W-L-T 리더보드, Markdown 내보내기를 지원합니다.
- **8개 IM 플랫폼 및 시각적 자동화**: Feishu/Lark, DingTalk, WeCom, WeChat(iLink), Slack, Telegram, Discord, iMessage(macOS 로컬) 공식 아이콘을 정비하고, 시각적 Cron 빌더, 스크립트 실행 모드, 전역 실행 이력 타임라인을 추가했습니다.
- **서명된 데스크톱 자동 업데이트**: Tauri v2 Ed25519 서명 검증 업데이트, GitHub 기본 및 Gitee 미러 이중 매니페스트, 5개 언어 **설정 → 데스크톱 업데이트** 패널을 통합했습니다.
- **엔터프라이즈 제어 평면 강화**: `401` 시 `refreshToken` 자동 갱신, 멀티 테넌트 RBAC 가드, Flyway V6/V7 테이블, 인증 기반 SSE 실시간 동기화, IM 승인 카드 발송, 비동기 SSH / 클라우드 샌드박스 오프로드를 추가했습니다.

## v0.1.0 — 2026-12-20

상세 기록: [docs/releases/en/0.1.0.md](https://github.com/mateaix/mateone/blob/main/docs/releases/en/0.1.0.md) · [中文](https://github.com/mateaix/mateone/blob/main/docs/releases/zh-CN/0.1.0.md)

- **이중 평면 작업 공간**: 로컬 Rust 실행 평면(`:8081–:8084`)과 선택적 Java 21 제어 평면, React 19 UI, Tauri v2 데스크톱 래퍼를 결합한 첫 정식 릴리스입니다.
- **Java 없는 개인 모드**: 단일 바이너리로 Web UI와 4개 로컬 Rust 서비스를 실행하며 브라우저 자동 열기와 포트 주입을 지원합니다.
- **초기 15종 CLI 및 Arena**: 로컬 도구 탐색, 나란히 비교, 합의 토론, SQLite FTS5 로컬 메모리, Git Diff 리뷰, 백그라운드 병렬 스트리밍, 5개 언어 UI를 포함했습니다.
- **영속 로컬 Cron 스케줄러**: `~/.mateone/schedules.json` 기반 Rust 스케줄러로 표준 5필드 Cron 규칙, 동시성 제한, 실행 기록 보존, 연속 실패 시 절전을 지원합니다.
- **서명된 데스크톱 설치 파일**: Developer ID 서명 및 Apple 공증을 마친 macOS(Apple Silicon / Intel), Windows x64 NSIS, Linux x64 `.deb` / `.rpm` 패키지를 배포했습니다.

## 업그레이드 및 다운로드

- **`v0.3.2`에서 `v0.3.3`으로 업그레이드**: `~/.mateone/` 로컬 데이터와 완벽 호환되며, 첫 동기화 시 `~/.mateone/vault/`가 자동 초기화되고 기존 SQLite 메모리가 보존됩니다(`:8084/mcp` 도구 **`89`개**).
- **`v0.3.0`에서 `v0.3.1`로 업그레이드**: 앱 식별자와 `~/.mateone/` 로컬 데이터는 그대로 호환되며, macOS에서 동일 서명 인증서로 업데이트하면 손쉬운 사용 및 화면 기록 권한(TCC)이 유지되고 `chrome-extension/` 리소스가 내장됩니다.
- **`v0.2.x`에서 `v0.3.0`으로 업그레이드**: DB 호환성 깨짐이 없습니다(Flyway V1–V7 유지). macOS·Windows 데스크톱은 **설정 → 데스크톱 업데이트**에서 Ed25519 서명 검증을 거친 원클릭 자동 업데이트를 이용할 수 있습니다(GitHub 기본 + Gitee 미러).
- **`v0.1.0`에서 `v0.2.x`로 업그레이드**: `v0.1.0`에는 자동 업데이터가 내장되어 있지 않으므로 최신 설치 파일을 한 번 직접 덮어 설치해 주세요. 앱 식별자와 `~/.mateone/` 데이터는 그대로 유지됩니다.
- **설치 파일 및 체크섬**: 시스템 요구 사항과 검증 방법은 [데스크톱 앱 안내](../start/quickstart.md)를 참고하세요.
- **소스 실행 및 팀 배포**: Java 없는 로컬 실행 또는 Docker Compose 구성은 [설치 가이드](../start/quickstart.md)를 따르세요.
- **릴리스 패키징**: 서명, 공증, 이중 원격 배포 절차는 [데스크톱 패키징](architecture-dev.md)에서 확인할 수 있습니다.
