# MateOne · 여러 에이전트, 하나의 작업 공간

모델 하나로 대화를 시작하세요. Arena에서 두 답변을 비교하고 로컬 CLI로 원인을 찾은 뒤 변경 사항을 한 줄씩 검토하세요.

[시작하기](intro.md) [제품 소개](product.md) [모델 연결](../models/models.md)

## 01　프로젝트 연결 경로

![01　프로젝트 연결 경로](../../../public/diagrams/home-0.webp)

**작업 공간** 팀 대화와 로컬 파일은 서로 다른 경로를 사용합니다. [기술 구조](../engineering/architecture.md)

**Java** 계정, 대화, 워크플로를 관리합니다. [연결 설정](settings.md)

**Rust** Git, 파일, CLI와 MCP를 처리합니다. Magpie의 클라우드 전송 여부를 확인하세요. [로컬 도구](../models/local.md)

## 02　두 파트너가 오류를 조사하는 과정

![02　두 파트너가 오류를 조사하는 과정](../../../public/diagrams/home-1.webp)

**배정** 10초 동안 유지될 버튼이 6초에 사라집니다. 먼저 권한과 폴더를 확인하세요. [팀](../workspace/orca.md)

**구현** 두 번째 삭제가 첫 타이머를 취소하는지 확인합니다. [대화](../workspace/chat.md)

**테스트** 0초와 6초에 삭제하고 9초에 첫 메모를 복구하면 두 번째 메모에는 7초가 남습니다. [예시](product.md)

**검토** 두 보고서를 확인하고 수정 버전에서 테스트를 실행하세요. [코드 리뷰](../workspace/review.md)

## 최근 업데이트

- [개인 모드로 시작](install.md) Java·텔레메트리 없는 로컬 모드에서 30종 CLI(16종 ACP)를 통합 관리합니다.
- [로컬 백그라운드 Cron 작업](../workspace/agents.md) 개인 모드에서도 탭을 닫은 뒤 정시에 자동 실행됩니다.
- [병렬 작업·멀티모달·Arena PK](../workspace/chat.md) 4프로토콜 이미지 변환, 블라인드 비교, Diff, W-L-T 순위표, `.md` 저장을 지원합니다.
- [줄별 의견](../workspace/review.md#변경된-줄에-의견-남기기) 변경된 줄을 선택하고 전송 전에 검토하세요.
