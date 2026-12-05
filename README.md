# Agent-setup
Claude, Codex 개인 Setting

## 상태줄 구성

```text
Agent-setup/
├── codex/agent-statusline-context.py
├── claude/statusline.sh
├── setup.py      # 상태줄, 스킬, 플러그인, MCP 설치 목록과 실행 로직
└── setup.ps1
```

- **Codex CLI** — 컨텍스트 사용·최대 토큰과 사용률, 5h·7d 잔여율 10칸 막대, 오른쪽에 모은 초기화 시간
- **Claude Code** — 모델·추론 강도·작업 폴더·브랜치·컨텍스트 토큰, 둘째 줄에 한도 막대와 초기화 시간

## 새 Windows x64 PC에서 설정

Codex CLI, Claude Code, Python 3, Git for Windows, Node.js(`npx`), `jq`가 필요합니다. `jq`는 `winget install jqlang.jq`로 설치할 수 있습니다. 기존 구성은 Codex CLI 0.174.0과 Claude Code 2.1.337에서 사용한 버전입니다.

```powershell
git clone https://github.com/GEMPRayelle/Agent-setup.git
cd Agent-setup
.\setup.ps1
```

설치 스크립트는 [Agent Statusline v0.7.0](https://github.com/scottlz0310/agent-statusline/releases/tag/v0.7.0) Windows 배포본의 SHA-256을 검증하고, 저장소의 두 스크립트를 각 CLI에 연결합니다. Codex에서는 관련 MCP 등록과 상태줄 선택을 저장하고, Claude Code에서는 `settings.json`의 `statusLine` 항목을 갱신합니다.

설치 후 두 CLI를 다시 열고 로그인한 뒤 첫 응답까지 확인하세요. Claude Code의 5h·7d 막대는 [계정 한도 데이터](https://code.claude.com/docs/en/statusline#available-data)를 받은 뒤 표시됩니다. Git Bash가 별도 경로에 있으면 `CLAUDE_CODE_GIT_BASH_PATH`에 `bash.exe`의 전체 경로를 지정하세요.

## 스킬 · 플러그인 · MCP

`setup.ps1`은 상태줄 다음에 아래 항목을 설치합니다. 목록은 `setup.py` 위쪽의 `EXTENSIONS`, `CLAUDE_MCP`, `CODEX_MCP`에 있고, 모든 명령은 다시 실행해도 안전합니다.

| 종류 | 항목 | 대상 |
|---|---|---|
| 스킬 | `find-skills`, `unity-cli` ([skills CLI](https://github.com/vercel-labs/skills)) | Claude, Codex |
| 스킬 | `pixelcore` ([xikhar/pixelcore](https://github.com/xikhar/pixelcore)) | Claude |
| 스킬 | `graphify` (`graphifyy` 0.9.52 pip 패키지) | Claude |
| 스킬 + MCP | `reverse-engineer-anything` + `rea` (`rea-agents@6.8.0 setup`) | Claude, Codex |
| 플러그인 | `diagram-design`, `ponytail`, `caveman`, `pixelfx` (+ `openai-codex`, `unity-agent-plugin` 마켓플레이스) | Claude |
| MCP | `unity-editor-mcp` (Unity CLI가 있을 때만, `Capstone_Design` 프로젝트 고정) | Claude |
| MCP | `notion`, `unityMCP` (`http://127.0.0.1:8080/mcp`) | Codex |

스킬이나 MCP를 새로 설치했다면 같은 명령을 목록에 한 줄 추가하고 커밋하세요.

설치하지 않는 것:

- Notion MCP 로그인: PC마다 첫 사용 때 OAuth 로그인이 필요합니다.
- REA 분석 엔진(Ghidra, JDK): `npx -y rea-agents@6.8.0 doctor` 안내를 따라 따로 설치합니다.
- 특정 프로젝트에만 등록한 MCP와 플러그인, Codex 앱에 기본 포함된 스킬과 플러그인

## 다른 PC에 변경 반영

```powershell
git pull
.\setup.ps1
```

CLI는 이 체크아웃의 스크립트를 실행합니다. 폴더를 옮겼다면 새 위치에서 다시 설치하세요.
