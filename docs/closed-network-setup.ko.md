# Orca 폐쇄망 설치 및 초기 설정 안내

이 문서는 인터넷이 차단된 사내 PC에서 Orca를 처음 설치하고 Claude Code, OpenCode, 사내 Gitea를 연결하는 방법을 정리한 안내입니다. 설치본의 `resources/docs` 폴더에 함께 들어 있어 인터넷 없이 바로 볼 수 있습니다.

> 모든 주소와 토큰은 예시입니다. 실제 사내 주소와 API 키는 사내 담당자 안내를 따르세요.

---

## 1. 에이전트 설치 (Claude Code · OpenCode)

폐쇄망판 Orca는 인터넷 설치 스크립트(`claude.ai`, `opencode.ai`, `winget`, `brew` 등)를 실행하지 않습니다.

1. 사내에서 배포한 **Claude Code** 또는 **OpenCode** 설치 파일을 받습니다.
   - 관리자가 설치 파일 위치를 미리 지정해 둔 경우, 채팅 화면의 **설치 파일 위치 열기** 버튼을 누르면 사내 공유 폴더나 사내 다운로드 페이지가 열립니다.
   - 지정된 위치가 없다면 사내 담당자에게 설치 파일을 받으세요.
   - Orca는 설치 파일을 자동으로 실행하지 않습니다. 폴더가 열리면 설치 파일을 직접 확인한 뒤 실행하세요.
2. 설치를 마친 뒤 Orca로 돌아와 **다시 확인** 버튼을 누릅니다.
3. 기본 경로가 아닌 곳에 설치했다면 **설정 → 에이전트**에서 프로그램 전체 경로를 입력할 수 있습니다.
4. 이후 업데이트도 외부 업데이트 명령 대신 사내에서 배포한 새 설치 파일로 진행합니다.

### 관리자용: 설치 파일 위치 미리 지정하기

관리자는 환경 변수 또는 관리자 설정 파일(`managed-settings.json`)로 사내 설치 파일 위치(공유 폴더 또는 사내 HTTP/HTTPS 주소)를 지정할 수 있습니다. 외부 인터넷 주소는 열지 않고 차단합니다.

- **환경 변수 방식** (PC 시스템/사용자 환경 변수)
  - 공통 위치: `ORCA_AGENT_INSTALLER_LOCATION`
  - Claude Code 전용: `ORCA_CLAUDE_INSTALLER_LOCATION`
  - OpenCode 전용: `ORCA_OPENCODE_INSTALLER_LOCATION`
  - 예시 (Windows 공유 폴더): `\\fileserver.internal\software\orca-agents`
  - 예시 (사내 웹 페이지): `http://software.internal/agents`
- **관리자 설정 파일 방식**
  - Windows: `C:\ProgramData\Orca\managed-settings.json`
  - macOS: `/Library/Application Support/Orca/managed-settings.json`
  - Linux: `/etc/orca/managed-settings.json`
  - 경로를 바꾸려면 `ORCA_MANAGED_SETTINGS_PATH` 환경 변수에 파일 경로를 지정합니다.
  - 키 없는 예제 파일: `closed-network-examples/orca-managed-settings.example.json`
  - 같은 파일의 `gitSources`로 사내 저장소도 미리 등록할 수 있습니다. `closed-network-git-sources.ko.md`의 **관리자용: 기본 저장소 미리 등록하기**를 보세요.

사내 도메인이나 공인 IP 대역이 사내 주소로 인식되지 않으면 `ORCA_INTERNAL_MODEL_HOSTS` 환경 변수에 호스트 이름(포트 제외, 쉼표 구분, `*.example.com` 가능)을 추가한 뒤 Orca를 다시 시작하세요. 공유 폴더에 둔 관리자 설정 파일(`ORCA_MANAGED_SETTINGS_PATH`, `CLAUDE_CODE_MANAGED_SETTINGS_PATH`)도 같은 규칙을 따릅니다. 서버가 사내인지 확인되지 않으면 파일을 열지 않습니다. 네트워크 드라이브나 폴더 링크를 거쳐도 마찬가지이며, 드라이브가 지금 어느 서버에 연결되어 있는지 열 때마다 다시 확인합니다. 단, Claude Code가 이 파일을 직접 다시 읽을 때는 Orca가 막을 수 없으므로, 관리자 설정 파일은 드라이브 문자 대신 `\\서버\공유폴더` 주소로 지정하는 것이 안전합니다. `ORCA_INTERNAL_MODEL_HOSTS`는 설정 파일이 아니라 PC의 환경 변수로 지정해야 합니다.

---

## 2. 사내 AI 모델 연결 (외부 계정 로그인 대신)

폐쇄망에서는 외부 계정에 로그인하지 않고 사내 모델 서버(LiteLLM → vLLM 등)에 연결합니다. 같은 키를 쓰더라도 두 프로그램이 읽는 이름과 주소 끝이 다릅니다. 둘 다 쓰면 두 곳에 모두 넣으세요.

| 프로그램    | 키를 넣는 환경 변수    | 주소를 넣는 곳                                    |
| ----------- | ---------------------- | ------------------------------------------------- |
| Claude Code | `ANTHROPIC_AUTH_TOKEN` | `ANTHROPIC_BASE_URL` (끝에 `/v1` **없음**)        |
| OpenCode    | `LITELLM_API_KEY`      | `opencode.json`의 `baseURL` (끝에 `/v1` **있음**) |

### Claude Code 설정

1. `closed-network-examples/claude-settings.example.json`을 참고해 `%USERPROFILE%\.claude\settings.json`(macOS/Linux는 `~/.claude/settings.json`)에 사내 모델 주소를 넣습니다.
2. API 키는 설정 파일에 직접 쓰지 말고 환경 변수 `ANTHROPIC_AUTH_TOKEN`으로 넣는 것을 권장합니다.

```powershell
# Windows (현재 사용자 환경 변수 예시)
[Environment]::SetEnvironmentVariable("ANTHROPIC_BASE_URL", "http://litellm.example.internal:4000", "User")
[Environment]::SetEnvironmentVariable("ANTHROPIC_AUTH_TOKEN", "<사내에서 받은 키>", "User")
[Environment]::SetEnvironmentVariable("ANTHROPIC_MODEL", "<사내 모델 이름>", "User")
[Environment]::SetEnvironmentVariable("CLAUDE_CODE_MAX_CONTEXT_TOKENS", "65536", "User")
```

`CLAUDE_CODE_MAX_CONTEXT_TOKENS`에는 모델 서버(vLLM)의 문맥 길이(`--max-model-len`)와 같은 값을 넣습니다. `65536`은 예시입니다. 넣지 않으면 Claude Code가 한도를 100만 토큰으로 어림해, 남은 용량이 실제보다 크게 표시됩니다.

모델 서버의 문맥 길이는 65,536 이상을 권합니다. Claude Code는 첫 메시지에도 기본 안내와 도구 설명을 함께 보내므로, 이 값이 너무 작으면 답은 오더라도 메시지마다 `압축에 실패했습니다`라는 안내가 뜹니다. Claude Code 2.1.357에서는 36,000까지 떴고 40,000에서는 뜨지 않았습니다.

자세한 제한 규칙은 같은 폴더의 `closed-network-claude.ko.md`를 참고하세요.

### OpenCode 설정

1. `closed-network-examples/opencode.example.json`을 참고해 `%USERPROFILE%\.config\opencode\opencode.json`(macOS/Linux는 `~/.config/opencode/opencode.json`)에 사내 공급자와 모델을 적습니다.
2. 키는 `{env:LITELLM_API_KEY}`처럼 환경 변수 참조로 적고, 실제 키는 `LITELLM_API_KEY` 환경 변수에 넣습니다.

```powershell
# Windows (현재 사용자 환경 변수 예시)
[Environment]::SetEnvironmentVariable("LITELLM_API_KEY", "<사내에서 받은 키>", "User")
```

자세한 제한 규칙은 같은 폴더의 `closed-network-opencode.ko.md`를 참고하세요.

### 연결 확인

환경 변수를 바꿨다면 Orca를 완전히 종료했다가 다시 시작합니다. **설정 → 에이전트 → 사내 모델 연결 확인**에서 **연결 확인**을 누르면 주소 연결, 한국어 답변, 예제 파일 읽기를 차례로 시험하고 고칠 곳을 알려 줍니다. 누를 때만 실행됩니다.

---

## 3. 사내 Gitea 연결

Gitea 서버 주소와 개인 액세스 토큰은 **별도로** 설정합니다. 서버 주소만 입력하면 공개 저장소 조회만 가능하며, 비공개 저장소 조회나 변경 요청(PR) 생성에는 토큰 환경 변수가 필요합니다.

1. **서버 주소 등록:** Orca의 **설정 → 연동 → Gitea**에 서버 주소(예: `http://gitea.example.internal:3000`)를 입력해 저장하거나, OS 환경 변수 `ORCA_GITEA_API_BASE_URL`을 설정합니다.
2. **토큰 등록:** OS 환경 변수 `ORCA_GITEA_TOKEN`에 사내 Gitea 개인 액세스 토큰을 등록합니다.
3. **Orca 재시작:** 환경 변수를 바꾼 뒤에는 Orca를 완전히 종료했다가 다시 시작해야 적용됩니다.

### 오류별 확인 방법

- **401 (토큰 문제):** `ORCA_GITEA_TOKEN` 값이 비어 있거나 만료·오타가 있을 수 있습니다. 토큰과 서버 주소를 확인한 뒤 Orca를 다시 시작하세요.
- **403 (권한 부족):** 토큰은 유효하지만 해당 저장소에 변경 요청을 만들 권한(또는 토큰 범위 `write:repository` / `write:issue` 등)이 부족합니다. 저장소 권한과 토큰 범위를 확인하세요.
- **404 (토큰 미설정 상태):** 비공개 저장소는 토큰이 없으면 404로 응답합니다. `ORCA_GITEA_TOKEN`과 서버 주소를 설정한 뒤 Orca를 다시 시작하세요.

---

## 4. 사내 Linux 서버에 SSH로 연결

Windows PC의 Orca에서 사내 Linux 서버(RHEL 8 등, 64비트 Intel·AMD)의 프로젝트를 열 수 있습니다. 서버에 필요한 Orca 프로그램과 Node.js는 설치본에 들어 있어 서버와 PC 모두 인터넷이 필요 없습니다. 준비할 것, 누를 순서, 자주 나는 오류는 `closed-network-ssh.ko.md`에 있습니다.

---

## 5. API 키 보관 정책

- Orca는 위키 뜻 검색 모델 키 등 앱 안에 입력하는 API 키를 운영체제 암호화(Windows DPAPI, macOS Keychain, Linux 키링)로 암호화해서만 파일에 저장합니다.
- 운영체제 암호화를 사용할 수 없는 PC에서는 API 키를 평문 파일로 저장하지 않습니다. 이 경우 새로 입력한 값은 앱이 켜져 있는 동안만 메모리에서 사용합니다.
  - 전에 암호화해 저장한 파일이 있으면 지우지 않습니다. Orca를 다시 시작하면 이전에 저장한 설정으로 돌아갑니다.
  - 저장한 파일이 없었거나 예전 평문 파일만 있었다면 Orca를 다시 시작한 뒤 다시 입력해야 합니다. 평문 파일은 새 값을 저장할 때 지우며, 위키 모델과 음성 서버는 주소와 모델도 함께 다시 입력해야 합니다.
  - 설정 화면에서 직접 지우면 저장된 파일도 함께 지웁니다. 권한이나 네트워크 문제로 지우지 못하면 삭제하지 못했다고 알리고 키를 그대로 둡니다.
- 이전 버전에서 평문으로 저장된 키 파일이 남아 있다면 계속 읽을 수 있으며, 운영체제 암호화가 가능해지면 읽는 시점에 암호화해 다시 저장하고 평문을 남기지 않습니다.
- `ANTHROPIC_AUTH_TOKEN`, `LITELLM_API_KEY`, `OPENCODE_API_KEY`, `ORCA_GITEA_TOKEN` 같은 환경 변수 방식의 키는 계속 그대로 지원합니다.

---

## 6. 함께 들어 있는 문서와 예제

- `closed-network-claude.ko.md`: Claude Code 사내 모델 제한 규칙
- `closed-network-opencode.ko.md`: OpenCode 사내 모델 제한 규칙
- `closed-network-ssh.ko.md`: 사내 Linux 서버에 SSH로 연결하는 순서와 자주 나는 오류
- `closed-network-git-sources.ko.md`: 사내 Git 저장소(스킬 · MCP · 위키 · 위키 뜻 검색 · 플러그인) 안내
- `closed-network-examples/claude-settings.example.json`: 키 없는 Claude Code 설정 예제
- `closed-network-examples/opencode.example.json`: 키 없는 OpenCode 설정 예제
- `closed-network-examples/orca-managed-settings.example.json`: 관리자용 설치 파일 위치와 기본 저장소 설정 예제
- `closed-network-examples/mcp.example.json`: 키 없는 `.mcp.json` 설정 예제
