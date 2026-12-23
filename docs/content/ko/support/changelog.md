# 변경 로그

MateOne 정식 릴리스의 주요 변경 사항과 업그레이드 안내입니다. 전체 이력과 설치 파일은 [GitHub Releases](https://github.com/mateaix/mateone/releases), [Gitee Releases](https://gitee.com/mateos/mateone/releases) 또는 저장소의 [CHANGELOG.md](https://github.com/mateaix/mateone/blob/main/CHANGELOG.md)에서 확인할 수 있습니다.

## v0.2.0 — 2026-12-22

- **30종 로컬 CLI 및 4프로토콜 멀티모달 브리지**: 지원 CLI를 30종(16종 ACP 웜풀)으로 확대하고, 손상된 shim 필터링, 네이티브 시스템 지침 라우팅, 일괄 읽기 전용 테스트를 추가했습니다. Rust `llm-bridge`는 OpenAI Chat, Responses, Anthropic, Gemini 간 이미지를 양방향 변환합니다.
- **코드 리뷰, Diff 및 채팅 UX 개선**: Split / Unified Git Diff 뷰, 파일 필터, 라이트/다크 시맨틱 색상, 긴 코드 블록 자동 접기 및 터미널 미리 채우기, 플랫한 도구 호출 요약, 롤백 확인 미리보기, 여러 줄 LaTeX 렌더링, 실제 컨텍스트 사용량 링, 메시지별 모델 표시를 추가했습니다.
- **Arena 비교 강화**: 빠른 매치 프리셋, 좌우 전환, 전 구간 블라인드 모드, 줄 단위 Diff 필터, 요약 지표 바, 무승부 기록 및 W-L-T 리더보드, Markdown 내보내기를 지원합니다.
- **8개 IM 플랫폼 및 시각적 자동화**: Feishu/Lark, DingTalk, WeCom, WeChat(iLink), Slack, Telegram, Discord, iMessage(macOS 로컬) 공식 아이콘을 정비하고, 시각적 Cron 빌더, 스크립트 실행 모드, 전역 실행 이력 타임라인을 추가했습니다.
- **서명된 데스크톱 자동 업데이트**: Tauri v2 Ed25519 서명 검증 업데이트, GitHub 기본 및 Gitee 미러 이중 매니페스트, 5개 언어 **설정 → 데스크톱 업데이트** 패널을 통합했습니다.
- **엔터프라이즈 제어 평면 강화**: `401` 시 `refreshToken` 자동 갱신, 멀티 테넌트 RBAC 가드, Flyway V6/V7 테이블, 인증 기반 SSE 실시간 동기화, IM 승인 카드 발송, 비동기 SSH / 클라우드 샌드박스 오프로드를 추가했습니다.

## v0.1.0 — 2026-12-20

- **이중 평면 작업 공간**: 로컬 Rust 실행 평면(`:8081–:8084`)과 선택적 Java 21 제어 평면, React 19 UI, Tauri v2 데스크톱 래퍼를 결합한 첫 정식 릴리스입니다.
- **Java 없는 개인 모드**: 단일 바이너리로 Web UI와 4개 로컬 Rust 서비스를 실행하며 브라우저 자동 열기와 포트 주입을 지원합니다.
- **초기 15종 CLI 및 Arena**: 로컬 도구 탐색, 나란히 비교, 합의 토론, SQLite FTS5 로컬 메모리, Git Diff 리뷰, 백그라운드 병렬 스트리밍, 5개 언어 UI를 포함했습니다.
- **영속 로컬 Cron 스케줄러**: `~/.mateone/schedules.json` 기반 Rust 스케줄러로 표준 5필드 Cron 규칙, 동시성 제한, 실행 기록 보존, 연속 실패 시 절전을 지원합니다.
- **서명된 데스크톱 설치 파일**: Developer ID 서명 및 Apple 공증을 마친 macOS(Apple Silicon / Intel), Windows x64 NSIS, Linux x64 `.deb` / `.rpm` 패키지를 배포했습니다.

## 업그레이드 및 다운로드

- **`v0.1.0`에서 `v0.2.0`으로 업그레이드**: `v0.1.0`에는 자동 업데이터가 내장되어 있지 않으므로 `v0.2.0` 설치 파일을 한 번 직접 덮어 설치해 주세요. 앱 식별자와 `~/.mateone/` 데이터는 그대로 유지됩니다. **`v0.2.0`**부터는 **설정 → 데스크톱 업데이트**에서 원클릭 자동 업데이트를 사용할 수 있습니다.
- **설치 파일 및 체크섬**: 시스템 요구 사항과 검증 방법은 [데스크톱 앱 안내](../start/desktop.md)를 참고하세요.
- **소스 실행 및 팀 배포**: Java 없는 로컬 실행 또는 Docker Compose 구성은 [설치 가이드](../start/install.md)를 따르세요.
- **릴리스 패키징**: 서명, 공증, 이중 원격 배포 절차는 [데스크톱 패키징](../engineering/packaging.md)에서 확인할 수 있습니다.
