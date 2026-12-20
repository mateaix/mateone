# API 공급자 연결

같은 프로젝트의 API 키와 모델 ID를 사용하세요. 화면과 JSON의 `gpt-6.3-astra`는 예시입니다. 계정에서 호출 가능한 ID로 바꾸세요. Codex에 로그인했다면 [CLI를 연결](local.md)할 수 있습니다.

## 공급자 선택

**더 보기 → 모델 공급자 → 공급자 추가** → OpenAI

공급자 추가에서 OpenAI를 검색하고 키를 발급한 서비스를 고르세요.

![OpenAI와 Azure는 설정이 다릅니다.](../../../public/screens/ko-presets.webp)

이름을 OpenAI API로 지정하고 키 입력 전에 도메인을 확인하세요.

![API Key 칸에만 키를 입력하세요.](../../../public/screens/ko-provider.webp)

## 프로토콜 확인

OpenAI 직접 연결은 `https://api.openai.com/v1`과 `openai-responses`를 유지하세요. 끝에 `/responses`를 추가하지 마세요.

![팀 게이트웨이는 지정받은 경로를 유지하세요.](../../../public/screens/ko-protocol.webp)

`/chat/completions`에는 `openai-chat`, `/responses`에는 `openai-responses`, Messages에는 `anthropic`, Google GenAI에는 `google-genai`를 선택하세요.

## 탐색과 저장

모델 탐색 후 감지된 프로토콜과 개수를 확인하세요. 개인용은 원격 호출을 끄고 저장한 뒤 새 대화에서 확인한 모델 ID를 선택하세요.

![모델 하나를 찾은 예시입니다. 실제 전송도 확인하세요.](../../../public/screens/ko-probe.webp)

목록을 제공하지 않는다면 관리자에게 ID를 확인하고 [직접 추가](manage.md)하세요.

## 파일 가져오기

JSON을 선택하거나 아래 예시를 붙여 넣으세요. 가져온 뒤 공급자 편집에서 개인 키를 추가하세요.

```json
{
  "name": "OpenAI API",
  "protocolType": "openai-responses",
  "baseUrl": "https://api.openai.com/v1",
  "models": [
    "gpt-6.3-astra"
  ],
  "shareEnabled": false
}
```

![주소와 공유 설정을 확인하고 진행하세요.](../../../public/screens/ko-file.webp)

여러 항목은 배열로 지정합니다. 중간에 실패하면 저장된 항목을 확인한 뒤 나머지만 다시 가져오세요.

**공유 값에 따옴표를 붙여도 되나요?** JSON 불리언 `false`를 사용하세요. 가져올 때 빈 문자열이 아닌 `"false"`는 참으로 처리됩니다. 저장 전에 공유 설정을 확인하세요.
