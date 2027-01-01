# Agent-setup
Claude, Codex 개인 Setting

## 상태줄 구성

```text
Agent-setup/
├── codex/agent-statusline-context.py
├── claude/statusline/
│   ├── lucian-ref-frames.js       # Claude Code 상태줄
│   ├── lucian-ref-frames.test.js
│   ├── engine.js                  # Lucian Statusline 디자인 엔진 원본
│   └── LICENSE                    # engine.js 라이선스 (MIT)
├── setup.py      # 상태줄, 스킬, 플러그인, MCP 설치 목록과 실행 로직
└── setup.ps1
```

- **Codex CLI** — 컨텍스트 사용·최대 토큰과 사용률, 5h·7d 잔여율 10칸 막대, 오른쪽에 모은 초기화 시간
- **Claude Code** — [Lucian Statusline](https://github.com/Seokwoooo/lucian-statusline)의 Frames 디자인. 첫 줄에 모델·추론 강도·작업 폴더·브랜치·경과 시간, 아래 카드 세 개에 5시간·주간 한도(초기화 시간, 소진 예보)와 컨텍스트(남은 토큰, compact 기록)

## 새 Windows x64 PC에서 설정

Codex CLI, Claude Code, Python 3, Git for Windows, Node.js 18 이상(`npx` 포함)이 필요합니다. 기존 구성은 Codex CLI 0.174.0과 Claude Code 2.1.337에서 사용한 버전입니다.

```powershell
git clone https://github.com/GEMPRayelle/Agent-setup.git
cd Agent-setup
.\setup.ps1
```

설치 스크립트는 [Agent Statusline v0.7.0](https://github.com/scottlz0310/agent-statusline/releases/tag/v0.7.0) Windows 배포본의 SHA-256을 검증하고, 저장소의 두 스크립트를 각 CLI에 연결합니다. Codex에서는 관련 MCP 등록과 상태줄 선택을 저장하고, Claude Code에서는 `settings.json`의 `statusLine` 항목을 갱신합니다.

설치 후 두 CLI를 다시 열고 로그인한 뒤 첫 응답까지 확인하세요. Claude Code의 5h·7d 막대는 [계정 한도 데이터](https://code.claude.com/docs/en/statusline#available-data)를 받기 전까지 0%로 표시되고, 소진 예보는 사용량 기록이 5시간 한도는 10분, 주간 한도는 6시간 쌓인 뒤 나옵니다. 이 기록은 `claude/statusline/state/`에 저장되며 커밋되지 않습니다.

## 스킬 · 플러그인 · MCP

`setup.ps1`은 상태줄 다음에 아래 항목을 설치합니다. 목록은 `setup.py` 위쪽의 `EXTENSIONS`, `CLAUDE_MCP`, `CODEX_MCP`에 있고, 모든 명령은 다시 실행해도 안전합니다.

| 종류 | 항목 | 대상 |
|---|---|---|
| 스킬 | `find-skills`, `unity-cli` ([skills CLI](https://github.com/vercel-labs/skills)) | Claude, Codex |
| 스킬 | `pixelcore` ([xikhar/pixelcore](https://github.com/xikhar/pixelcore)) | Claude |
| 스킬 | `pixel` ([DeadInternetStudios/wet-pixels](https://github.com/DeadInternetStudios/wet-pixels)) | Claude, Codex |
| 스킬 | `afterbloom-paper-*` 9종 ([d8dzmf5mfn/afterbloom-paper-diorama](https://github.com/d8dzmf5mfn/afterbloom-paper-diorama)) | Claude, Codex |
| 스킬 + MCP | `reverse-engineer-anything` + `rea` (`rea-agents@7.2.0 setup`) | Claude, Codex |
| 플러그인 | `diagram-design`, `ponytail`, `caveman`, `pixelfx` (+ `openai-codex`, `unity-agent-plugin` 마켓플레이스) | Claude |
| MCP | `unity-editor-mcp` (Unity CLI가 있을 때만) | Claude |
| MCP | `notion`, `unityMCP` (`http://127.0.0.1:8080/mcp`) | Codex |

스킬이나 MCP를 새로 설치했다면 같은 명령을 목록에 한 줄 추가하고 커밋하세요.

설치하지 않는 것:

- Notion MCP 로그인: PC마다 첫 사용 때 OAuth 로그인이 필요합니다.
- REA 분석 엔진(Ghidra, JDK): `npx -y rea-agents@7.2.0 doctor` 안내를 따라 따로 설치합니다.
- `pixel`용 Pillow 10 이상과 Godot 4.8: Pillow는 프로젝트 가상 환경이나 `uv run --with "Pillow>=10"`으로 준비합니다. Godot은 조명·날씨 렌더링에만 필요합니다.
- `afterbloom-paper-*`용 Godot, Aseprite, Lua 5.4: 예제 실행이나 아트 재생성에만 필요합니다. Godot 버전은 스킬마다 4.7.2 또는 4.8이므로 각 스킬 문서를 확인하세요.
- 특정 프로젝트에만 등록한 MCP와 플러그인, Codex 앱에 기본 포함된 스킬과 플러그인

## 다른 PC에 변경 반영

```powershell
git pull
.\setup.ps1
```

CLI는 이 체크아웃의 스크립트를 실행합니다. 폴더를 옮겼다면 새 위치에서 다시 설치하세요.
