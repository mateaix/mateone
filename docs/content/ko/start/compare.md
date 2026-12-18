# 로컬 CLI 관리

Codex가 파일을 수정하는 동안 Claude Code가 입력을 기다립니다. 여러 로컬 CLI를 관리하는 오픈 소스 프로젝트 다섯 개와 MateOne을 비교합니다.

- [Orca · 패치 비교](#orca--패치-비교)
- [T3 Code · 다른 기기에서 계속하기](#t3-code--다른-기기에서-계속하기)
- [AionUi · 로컬 CLI 감지](#aionui--로컬-cli-감지)
- [cmux · 터미널 관리](#cmux--터미널-관리)
- [Happy · 동료와 세션 공유](#happy--동료와-세션-공유)
- [MateOne · 역할 분담](#mateone--역할-분담)

MateOne의 에이전트 팀 기능은 별도의 Orca 앱 없이 사용할 수 있습니다.

2026년 12월 13일 기준 GitHub 스타 근삿값입니다. 공개 문서와 MateOne 소스 코드를 비교했으며 성능을 측정하지 않았습니다.

## Orca · 패치 비교

[Orca](https://github.com/stablyai/orca) [★ 179.4k](https://github.com/stablyai/orca/stargazers)의 [병렬 작업 예시](https://orca.dev/docs/recipes/parallel-agents)처럼 각 에이전트에 별도 Git 작업 트리를 할당하세요. 같은 테스트를 실행하고 데스크톱에서 변경 사항을 비교한 뒤 브랜치를 선택합니다.

## T3 Code · 다른 기기에서 계속하기

[T3 Code](https://github.com/pingdotgg/t3code) [★ 99.3k](https://github.com/pingdotgg/t3code/stargazers)는 컴퓨터에 로그인된 CLI를 사용합니다. 같은 서버에 연결하면 데스크톱과 브라우저, 휴대폰에서 같은 대화를 이어갈 수 있습니다.

휴대폰으로 다음 작업을 승인하거나 Claude가 시작한 일을 Codex에 넘길 수 있습니다.

## AionUi · 로컬 CLI 감지

[AionUi](https://github.com/iOfficeAI/AionUi) [★ 34.8k](https://github.com/iOfficeAI/AionUi/stargazers)는 설치된 Claude Code와 Codex 등을 감지하고 각자의 맥락을 유지하는 세션을 병렬로 실행합니다.

팀에서는 리더가 작업을 나누고 구성원은 공유 작업 보드와 메시지로 결과를 전달합니다.

## cmux · 터미널 관리

[cmux](https://github.com/manaflow-ai/cmux) [★ 29.2k](https://github.com/manaflow-ai/cmux/stargazers)는 macOS 터미널 사이드바에 브랜치와 작업 폴더, 포트, 알림을 표시합니다. 알림에서 입력 대기 중인 세션으로 이동합니다.

Claude Code 팀원을 분할 화면에 표시할 수 있습니다. 동시에 편집하기 전에 각 폴더를 확인하세요.

## Happy · 동료와 세션 공유

[Happy](https://github.com/slopus/happy) [★ 25.1k](https://github.com/slopus/happy/stargazers)는 같은 세션에 동료를 초대합니다. 두 사람 모두 에이전트를 지켜보고 지시할 수 있으며 휴대폰에서도 이어서 작업합니다.

서로 독립된 패치를 원한다면 세션과 작업 트리를 분리하세요.

## MateOne · 역할 분담

[로컬 CLI](../models/local.md)의 경로와 로그인 상태를 확인하고 파트너별로 엔진과 권한을 설정하세요. 병렬 편집 전에 [팀](../workspace/orca.md)에서 별도 작업 트리를 지정합니다.

![팀 템플릿에서 역할을 확인합니다.](../../../public/screens/ko-orca.png)

한 명은 타이머를 수정하고 다른 한 명은 테스트를 작성합니다. 0초에 보고서, 6초에 예산을 삭제하고 9초에 보고서를 복원해도 예산은 16초까지 복원할 수 있어야 합니다. 누락된 보고서를 확인하고 수정 버전에서 테스트를 다시 실행합니다. 모델은 [Magpie 연결](../models/local.md#magpie-연결)에서 별도로 설정합니다.
