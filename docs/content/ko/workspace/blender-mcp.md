# Blender 3D와 MCP로 복잡한 3D 장면 만들기

MateOne은 두 가지 3D 작업 방식을 지원합니다. 처음부터 건축물과 정원을 생성해 `.blend`/`.glb`와 다각도 렌더를 뽑을 때는 **헤드리스 Blender CLI**가 유리하고, 열려 있는 Blender 창을 실시간으로 조작·수정할 때는 **Blender 3D MCP(`uvx blender-mcp`)**가 적합합니다.

## 헤드리스 스크립트와 실시간 MCP 선택

| 작업 목표 | 권장 방식 | 설명 |
| --- | --- | --- |
| 궁전·도시·정원을 처음부터 구축 | 헤드리스 Blender CLI | `src/*.py` 모듈 구조로 재현성과 버전 관리가 쉬움 |
| 열려 있는 `.blend` 화면을 보며 미세 조정 | Blender 3D MCP | 오브젝트, 재질, 조명, 뷰포트를 실시간으로 제어 |
| 고해상도 렌더와 웹 3D 모델을 동시 납품 | 두 방식 병행 | CLI로 일괄 생성·내보내기, MCP로 세부 보정 |

## Blender와 uvx 설치 및 확인

터미널에서 아래 명령으로 Blender를 설치하고 `blender`와 `uvx` 동작을 확인하세요. 로컬 CLI 기본 설정은 [로컬 도구](../models/local.md)를 참고하세요.

```bash
brew install --cask blender
blender --version
uvx --version
```

Windows/Linux 환경에서는 공식 사이트에서 Blender를 설치하고 `blender --version` 실행 여부를 확인합니다. `uvx`가 없으면 `uv`를 먼저 설치한 뒤 MateOne을 재시작하세요.

## MateOne에 Blender 3D MCP 연결하기

1. **더보기 → 스킬 및 플러그인 → MCP 도구**에서 **Blender**를 검색해 내장 템플릿 **Blender 3D MCP**를 선택합니다.
2. 전송 방식은 `stdio`, 실행 명령은 `uvx blender-mcp`로 유지합니다.
3. JSON 붙여넣기 모드에서 아래 설정을 그대로 가져올 수도 있습니다.

```json
{
  "mcpServers": {
    "blender": {
      "command": "uvx",
      "args": ["blender-mcp"]
    }
  }
}
```

4. Blender에 [mcp-for-blender](https://github.com/ahujasid/mcp-for-blender) 애드온을 활성화하고 3D 뷰포트 사이드바(`N`) → **BlenderMCP**에서 로컬 서버(`9876` 포트)를 켭니다.
5. MateOne에서 연결 테스트로 온라인 상태를 확인합니다. `:8084/mcp` 게이트웨이가 자동 집계하므로 Codex CLI, Claude Code 등에서 바로 호출할 수 있습니다.

![MateOne MCP 도구 패널에서 Blender 3D MCP 템플릿을 바로 연결합니다.](../../../public/tutorials/blender/mateone-blender-mcp.png)

## Blender 3D 앱으로 원명원(Yuanmingyuan) 복원하기

**앱 → Blender 3D Studio**에서 **바로 사용**을 누르면 내장 `blender-3d-studio` 스킬이 활성화되어 4단계 절차로 장면을 완성합니다.

1. **좌표계 설계**: `PLAN.md`와 `scene_spec.json`에 미터 좌표, 수면 높이, 카메라 구도를 먼저 기록해 겹침과 공중 부양을 방지합니다.
2. **모듈형 bpy 스크립트**: `src/materials.py`, `src/terrain_water.py`, `src/western_palace.py`, `src/chinese_palace.py`, `src/foliage_props.py`, `src/atmosphere.py`, `src/assemble_scene.py`로 분리합니다.
3. **내보내기 및 다각도 렌더**: `scene/yuanmingyuan.blend`와 대화형 `exports/yuanmingyuan.glb`를 저장하고 `1280×720` 이미지 3장을 렌더링합니다.
4. **시각 검수 및 보정**: 실제 렌더 PNG를 확인해 시야를 가리는 수목이나 밋밋한 하늘을 고치고 원산 안개를 추가해 다시 렌더링합니다.

![앱 채널에서 Blender 3D Studio를 선택해 4단계 파이프라인으로 시작합니다.](../../../public/tutorials/blender/mateone-blender-app.png)

실제 MateOne에서 Codex CLI와 Blender 5.3.1로 2라운드(초기 생성 + 황금빛 노을 리파인, GPU 인스턴싱으로 GLB 775만→261만 삼각형 / 16.5 MB 최적화)를 거쳐 생성한 `Yuanmingyuan3D` 결과물입니다.

![원명원 조감도: 황금빛 노을의 긴 그림자, 가을 은행나무, 정대광명전, 복해 봉도요대, 서양루 구역.](../../../public/tutorials/blender/yuanmingyuan-aerial.png)

![대수법 클로즈업: 노을빛과 원경 산맥, 바로크 시계 박공, 늘씬한 청동 사슴, 물안개 분수와 파문.](../../../public/tutorials/blender/yuanmingyuan-dashuifa.png)

![복해 봉도요대: 따뜻한 궁등 불빛의 수면 반사, 깎아지른 태호석, 은행나무와 대리석 아치교.](../../../public/tutorials/blender/yuanmingyuan-fuhai.png)

## 워크벤치에서 렌더·3D 모델 보기 및 Git 보호

생성 후 오른쪽 **코드 및 터미널 → 파일** 탭을 열면 다음을 바로 확인할 수 있습니다.

- **렌더 이미지(`.png`/`.jpg`/`.webp`)**: 해상도 표시 및 원본 크기 전환 미리보기.
- **대화형 3D(`.glb`/`.gltf`/`.obj`)**: Three.js 뷰어에서 회전, 확대/축소, 그리드, 와이어프레임, 시점 초기화 지원.
- **원본 씬(`.blend` 등 바이너리)**: **기본 앱으로 열기**와 **폴더에서 보기** 버튼이 있는 전용 카드 제공.

관리 프로젝트의 `.gitignore`는 `*.blend`, `*.glb`, `*.gltf`, `*.fbx`, `*.obj`, `*.exr`를 자동 제외하므로 Git 스냅샷이 비대해지지 않으며, 파일 트리에서는 여전히 정상 표시·미리보기됩니다.

![MateOne 오른쪽 인스펙터에서 3D 모델과 렌더 이미지를 바로 확인합니다.](../../../public/tutorials/blender/mateone-3d-inspector.png)

## 문제 해결

- **MCP가 오프라인이거나 시간 초과**: Blender가 실행 중이고 **BlenderMCP** 서버가 `9876` 포트에서 대기 중인지 확인하세요. 배치 렌더링만 필요하면 헤드리스 CLI를 사용하면 됩니다.
- **`uvx` 또는 `blender`를 찾지 못함**: 터미널에서 `which uvx`, `which blender`로 경로를 확인하고 MateOne을 재시작해 `PATH`를 갱신하세요.
- **Blender 5.x API 오류**: 에이전트가 먼저 `blender --version`을 확인하고 `src/render_views.py`의 Principled BSDF 소켓과 렌더 엔진을 맞추도록 요청하세요.
- **`.glb` 용량이 크거나 로딩이 느림**: 원경 식생을 줄이거나 Draco 압축으로 다시 내보내거나, **기본 앱으로 열기**로 `.blend` 원본을 Blender에서 바로 확인하세요.
