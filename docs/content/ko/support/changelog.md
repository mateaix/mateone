# 변경 로그

MateOne 정식 릴리스의 주요 변경 사항과 업그레이드 안내입니다. 전체 이력과 설치 파일은 [GitHub Releases](https://github.com/mateaix/mateone/releases), [Gitee Releases](https://gitee.com/mateos/mateone/releases) 또는 저장소의 [CHANGELOG.md](https://github.com/mateaix/mateone/blob/main/CHANGELOG.md)에서 확인할 수 있습니다.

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

- **`v0.2.x`에서 `v0.3.0`으로 업그레이드**: DB 호환성 깨짐이 없습니다(Flyway V1–V7 유지). macOS·Windows 데스크톱은 **설정 → 데스크톱 업데이트**에서 Ed25519 서명 검증을 거친 원클릭 자동 업데이트를 이용할 수 있습니다(GitHub 기본 + Gitee 미러).
- **`v0.1.0`에서 `v0.2.x`로 업그레이드**: `v0.1.0`에는 자동 업데이터가 내장되어 있지 않으므로 최신 설치 파일을 한 번 직접 덮어 설치해 주세요. 앱 식별자와 `~/.mateone/` 데이터는 그대로 유지됩니다.
- **설치 파일 및 체크섬**: 시스템 요구 사항과 검증 방법은 [데스크톱 앱 안내](../start/desktop.md)를 참고하세요.
- **소스 실행 및 팀 배포**: Java 없는 로컬 실행 또는 Docker Compose 구성은 [설치 가이드](../start/install.md)를 따르세요.
- **릴리스 패키징**: 서명, 공증, 이중 원격 배포 절차는 [데스크톱 패키징](../engineering/packaging.md)에서 확인할 수 있습니다.
