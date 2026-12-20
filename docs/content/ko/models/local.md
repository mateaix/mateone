# 로컬 Codex와 모델

Codex, Claude Code, Gemini, Kimi, Aider, Copilot, Goose, Kiro, Augment, Kilo, Crush, Vibe, OpenHands, Rovo Dev, Roo Code, Plandex 등 **30종 로컬 코딩 CLI**(16종 ACP 웜 풀)는 CLI 설정에서 연결하세요. ACP 전용 필터, 모델 자동 탐지, 단건/일괄 테스트, 네이티브 이미지 전달을 지원하며 모델 서버는 로컬 앱 가져오기에서 연결합니다.

## Codex 로그인 사용

**더 보기 → 모델 공급자 → 로컬 CLI 피어** → Codex → **대화 연동**

터미널에서 다음을 실행하세요. 필요하면 `codex login`으로 로그인하세요.

```bash
codex --version
codex login status
```

로컬 CLI를 다시 검색하세요. Codex를 채팅에 사용하도록 설정하고 네이티브 CLI 인증을 선택하세요.

![자동 설정은 Codex 기본값을 사용합니다.](../../../public/screens/ko-cli.webp)

실행 파일은 `command -v codex` 또는 Windows의 `where.exe codex`로 찾습니다. 경로만 입력하고 다시 검색하세요.

## GPT-6.3 Astra 사용

Codex 기본 모델이 `gpt-6.3-astra`라면 이전 선택을 Auto로 돌리세요. 새 대화에서 Codex CLI를 고르고 읽기 전용 요청으로 시험하세요.

![입력창 아래에서 도구와 인증 방식을 확인하세요.](../../../public/screens/ko-native.webp)

`codex -m gpt-6.3-astra`는 해당 터미널 세션에만 적용됩니다.

## 로컬 모델 가져오기

Ollama나 LM Studio에서 모델을 로드한 뒤 로컬 앱 가져오기에서 주소와 모델 수를 확인하세요.

![예시에서는 Ollama 모델 하나를 사용할 수 있습니다.](../../../public/screens/ko-local.webp)

기본 포트는 Magpie 3425, Ollama 11434, LM Studio 1234, llama.cpp 8088입니다. Docker로 실행해도 호스트의 Ollama와 LM Studio를 자동으로 찾습니다. 오프라인이면 서비스를 시작하고 0개이면 모델을 로드한 뒤 다시 검색하세요. 계정에 저장하려면 서버가 필요합니다.

모델 서버가 있는 컴퓨터에서 해당 명령을 실행하세요. 예시는 기본 포트입니다. 목록이 비어 있으면 서버가 응답했지만 모델 ID를 반환하지 않은 것입니다.

```bash
# Ollama
curl -fsS http://127.0.0.1:11434/api/tags

# LM Studio
curl -fsS http://127.0.0.1:1234/v1/models
```

터미널에서만 목록이 보이면 [연결 설정](../start/settings.md)에서 브리지 주소를 확인하세요.

## Magpie 연결

Magpie를 실행하고 모델을 활성화한 뒤 공급자 설정에서 로컬 앱으로 가져옵니다. 이미 등록했다면 모델을 동기화하고 새 대화에서 짧게 테스트하세요. 기본 주소는 `http://127.0.0.1:3425/v1`입니다. 필요한 경우 포트와 인증 정보를 조정합니다. 클라우드로 전달될 수 있으므로 코드 전송 전에 경로를 확인하세요. CLI는 별도로 설치합니다.

[Magpie · Magpie 연결](https://usemagpie.ai/docs/integrate)
