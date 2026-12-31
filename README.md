<p align="center">
  <img src="resources/build/icon.png" alt="Orca" width="64" />
</p>

<h1 align="center">Orca Closed-Network</h1>

<p align="center">
  오픈소스 <a href="https://github.com/stablyai/orca">Orca</a>(MIT License)를 기반으로, 사내 폐쇄망 환경에서 외부 인터넷 호출 없이 사용할 수 있도록 정리한 배포판입니다.
</p>

---

## 개요

**Orca Closed-Network**는 멀티 에이전트 개발 환경인 [Orca (`stablyai/orca`)](https://github.com/stablyai/orca)에서 클라우드 의존성·외부 커넥터·텔레메트리·자동업데이트를 제거하고, 사내 AI 게이트웨이(LiteLLM Proxy → vLLM / 로컬 oMLX)와 사내 Gitea 중심으로 동작하도록 경량화한 빌드입니다.

- **기반 프로젝트:** `stablyai/orca` (MIT License, Copyright (c) 2026 Lovecast Inc.)
- **지원 플랫폼:** Windows (NSIS 설치 파일 배포), macOS, Linux
- **지원 에이전트:** Claude Code, OpenCode

---

## 원본 대비 주요 변경 사항

1. **에이전트 정리**
   - **Claude Code**, **OpenCode**만 유지하고, 그 외 30여 종의 외부 에이전트 및 관련 UI·설정·사용량 조회 기능을 제거했습니다.
2. **외부 커넥터 제거 & 사내 Gitea 통합**
   - Slack, Linear, Google, Composio, GitHub, Jira, Telegram, Lark/Feishu, Discord, iMessage, GitLab, Bitbucket, Azure DevOps, Orca Cloud 커넥터 브리지를 제거했습니다.
   - 사내 **Gitea** 연동은 유지하고, 에이전트와 봇이 직접 사용할 수 있는 `orca gitea` CLI 명령 9종을 추가하여 봇 프롬프트([`bot-preamble.ts`](src/main/bots/bot-preamble.ts), [`bot-look-around-prompt.ts`](src/main/bots/bot-look-around-prompt.ts))에 반영했습니다.
3. **모바일 앱 삭제**
   - `mobile/` 앱과 모바일 전용 CI·푸시 알림·데스크톱 페어링 UI를 제거했습니다.
   - 모바일 에뮬레이터(설정·탭·`orca emulator`·내장 스킬)와 휴대폰 페어링(`orca pair --mobile`, `orca serve --mobile-pairing`)을 제거했습니다. 전에 등록된 휴대폰은 새 버전을 처음 켤 때 목록에서 지워집니다.
   - 로컬/사내 LAN 원격 서버(`orcad`) 직접 연결 및 페어링 기능은 그대로 유지됩니다.
4. **외부 호출 전수 차단**
   - PostHog 텔레메트리, 자동업데이트(`electron-updater`), Orca Cloud 로그인·중계·CDN, 공개 공유(`artifacts share`), 외부 링크 미리보기, star-nag, 내장 브라우저의 외부 기본 검색 엔진을 제거했습니다.
5. **CLI 외부 트래픽 차단 가드 내장**
   - `claude`·`opencode` 실행 경로 전반에 비필수 트래픽·텔레메트리·자동업데이트 차단 환경변수 6종을 기본 주입합니다([`agent-outbound-guard-env.ts`](src/shared/agent-launch/environment/agent-outbound-guard-env.ts)).
     - Claude Code: `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`, `DISABLE_TELEMETRY=1`, `DISABLE_ERROR_REPORTING=1`, `DISABLE_AUTOUPDATER=1`
     - OpenCode: `OPENCODE_DISABLE_AUTOUPDATE=1`, `OPENCODE_DISABLE_MODELS_FETCH=1`
   - `ANTHROPIC_BASE_URL`이 OS 환경변수와 Claude `settings.json`(`CLAUDE_CONFIG_DIR/settings.json`, `~/.claude/settings.json`, Windows `%USERPROFILE%\.claude\settings.json`) 및 `managed-settings.json` 모두에 미설정된 상태에서는 유휴 Claude CLI 워밍업·모델/커맨드 카탈로그 조회를 건너뜁니다.
   - 번들 스킬(`orca-cli`, `orchestration`, `orca-chat-visuals` 등), 정적 MCP 서버 카탈로그, 봇 프롬프트/템플릿에서도 외부 CDN·외부 SaaS 프리셋·제거된 커넥터 및 에이전트 안내를 정리했습니다. 인라인 차트/시각화(`orca-chat-visuals`)는 순수 인라인 HTML·CSS·SVG·JS만 사용하도록 제한합니다.
   - 에어갭 프록시 스니퍼, Chromium NetLog, `lsof` 3중 실측 기준 외부 인터넷 호출 **0건**을 검증했습니다.

---

## 설치 및 사내 설정 가이드

### 1. Windows 설치

1. 사내 배포 위치(공유 폴더 또는 사내 배포 페이지)에서 `orca-windows-setup.exe`와 `SHA256SUMS.txt`를 받습니다. 사내 배포 담당자는 저장소의 [GitHub Releases](https://github.com/shwhdgns/orca-closed/releases)에서 최신 릴리스를 받아 올립니다.
2. 설치 전에 아래 명령으로 SHA-256을 계산하고 `SHA256SUMS.txt`의 `orca-windows-setup.exe` 항목과 대조합니다. 값이 일치할 때만 설치 파일을 실행합니다. 체크섬 파일이 없거나 값이 다르면 설치를 중단하고 배포 담당자에게 확인합니다.
   ```powershell
   Get-FileHash .\orca-windows-setup.exe -Algorithm SHA256
   ```
3. 미서명 빌드라서 Windows Defender SmartScreen 경고가 표시될 수 있습니다. 사내에서 승인한 릴리스인지 배포 담당자에게 확인한 뒤 사내 설치 정책을 따릅니다.

설치가 끝나면 앱 설치 폴더의 `resources/docs/`에서 오프라인 한국어 안내([`docs/closed-network-setup.ko.md`](docs/closed-network-setup.ko.md))와 키 없는 설정 예제(`docs/closed-network-examples/`)를 볼 수 있습니다.

이전 버전으로 돌아가기 전에는 [플러그인과 저장소 문서 확인 절차](docs/closed-network-git-sources.ko.md#이전-버전으로-돌아가기)를 따릅니다.

---

### 2. 사내 AI 모델 연결 (LiteLLM Proxy → vLLM / 로컬 oMLX)

폐쇄망에서는 외부 모델 API 대신 사내 LiteLLM Proxy(백엔드: vLLM 또는 로컬 oMLX)로 트래픽을 라우팅합니다.

#### Claude Code 환경변수 설정

아래 환경변수를 셸 프로파일(`~/.zshrc`, `~/.bashrc`) 또는 Windows 사용자 환경변수에 설정합니다.

```bash
# macOS / Linux
export ANTHROPIC_BASE_URL="https://litellm.internal.corp"
export ANTHROPIC_AUTH_TOKEN="<API_KEY>"
export ANTHROPIC_MODEL="<MODEL_ID>"
# 필요 시 기본 소형/빠른 모델도 사내 모델 ID로 지정
export ANTHROPIC_SMALL_FAST_MODEL="<FAST_MODEL_ID>"
```

```powershell
# Windows (PowerShell - 현재 사용자 영구 설정)
[Environment]::SetEnvironmentVariable("ANTHROPIC_BASE_URL", "https://litellm.internal.corp", "User")
[Environment]::SetEnvironmentVariable("ANTHROPIC_AUTH_TOKEN", "<API_KEY>", "User")
[Environment]::SetEnvironmentVariable("ANTHROPIC_MODEL", "<MODEL_ID>", "User")
[Environment]::SetEnvironmentVariable("ANTHROPIC_SMALL_FAST_MODEL", "<FAST_MODEL_ID>", "User")
```

> OS 환경변수 대신 Claude Code 설정 파일(`~/.claude/settings.json`, Windows `%USERPROFILE%\.claude\settings.json`, `CLAUDE_CONFIG_DIR/settings.json`) 또는 `managed-settings.json`의 `"env": { "ANTHROPIC_BASE_URL": "https://litellm.internal.corp" }`에 지정한 경우도 Orca가 자동으로 인식합니다.
>
> Orca가 `claude`를 실행할 때 비필수 외부 트래픽 차단 변수 4종을 자동 주입하지만, 별도 터미널에서 단독 실행하는 경우에도 동일한 변수를 함께 설정해 두는 것을 권장합니다.

#### OpenCode 설정 (`~/.config/opencode/opencode.json`)

자동 업데이트를 비활성화하고 사내 공급자만 활성화하도록 `~/.config/opencode/opencode.json`을 구성합니다.

```json
{
  "autoupdate": false,
  "enabled_providers": ["internal-litellm"],
  "model": "internal-litellm/<MODEL_ID>",
  "provider": {
    "internal-litellm": {
      "npm": "@ai-sdk/openai-compatible",
      "name": "Internal LiteLLM",
      "options": {
        "baseURL": "https://litellm.internal.corp/v1",
        "apiKey": "{env:LITELLM_API_KEY}"
      },
      "models": {
        "<MODEL_ID>": {
          "name": "<MODEL_DISPLAY_NAME>"
        }
      }
    }
  }
}
```

#### 키 이름과 주소 끝이 서로 다릅니다

같은 LiteLLM에서 받은 **같은 키**를 쓰더라도 두 프로그램이 읽는 이름이 다릅니다. 둘 다 쓰면 두 곳에 모두 넣으세요.

| 프로그램    | 키를 넣는 곳                                                | 주소를 넣는 곳                                    |
| ----------- | ----------------------------------------------------------- | ------------------------------------------------- |
| Claude Code | `ANTHROPIC_AUTH_TOKEN`                                      | `ANTHROPIC_BASE_URL` (끝에 `/v1` **없음**)        |
| OpenCode    | `LITELLM_API_KEY` (위 예제의 `apiKey`가 이 환경변수를 읽음) | `opencode.json`의 `baseURL` (끝에 `/v1` **있음**) |

#### 연결 확인과 느린 응답

- **설정 → 에이전트 → 사내 모델 연결 확인**에서 **연결 확인**을 누르면 주소 연결, 한국어 답변, 예제 파일 읽기를 차례로 시험하고 고칠 곳을 알려 줍니다. 누를 때만 실행됩니다.
- Claude Code는 처음 보는 모델의 대화 한도를 100만 토큰으로 어림합니다. `CLAUDE_CODE_MAX_CONTEXT_TOKENS`에 vLLM의 문맥 길이(`--max-model-len`, 예: `65536`)와 같은 값을 넣어야 남은 용량이 바르게 표시됩니다.
- 커밋·변경 요청 문구를 만들 때 60초 안에 답이 오지 않으면 멈춥니다. **설정 → Git 및 리뷰 → 소스 제어 AI**에서 최대 10분까지 늘릴 수 있습니다.

#### 사설 CA 인증서 사용 시 (`NODE_EXTRA_CA_CERTS`)

사내 LiteLLM Proxy나 Gitea가 사설 루트 CA 인증서를 사용하는 경우, Node.js/Electron 런타임이 해당 CA를 신뢰하도록 `NODE_EXTRA_CA_CERTS`에 PEM 번들 경로를 지정합니다.

```bash
# macOS / Linux
export NODE_EXTRA_CA_CERTS="/path/to/corp-root-ca.pem"
```

```powershell
# Windows (PowerShell)
[Environment]::SetEnvironmentVariable("NODE_EXTRA_CA_CERTS", "C:\certs\corp-root-ca.pem", "User")
```

---

### 3. 사내 Gitea 연동 및 `orca gitea` CLI

#### 인증 및 서버 설정

Orca 런타임 호스트에 아래 환경변수를 설정합니다. (`ORCA_GITEA_API_BASE_URL` 대신 Orca 앱의 **Settings > Integrations**에 Gitea 서버 URL을 등록해도 됩니다.)

```bash
export ORCA_GITEA_API_BASE_URL="https://gitea.internal.corp"
export ORCA_GITEA_TOKEN="<GITEA_TOKEN>"
```

```powershell
[Environment]::SetEnvironmentVariable("ORCA_GITEA_API_BASE_URL", "https://gitea.internal.corp", "User")
[Environment]::SetEnvironmentVariable("ORCA_GITEA_TOKEN", "<GITEA_TOKEN>", "User")
```

> `ORCA_GITEA_TOKEN`은 요청 대상 오리진이 설정된 Gitea 서버 URL과 일치할 때만 전송됩니다.

#### 봇 및 CLI용 `orca gitea` 명령 9종

모든 명령은 `--repo <owner/repo>`를 필수로 받으며, 스크립트·에이전트 파싱용 `--json` 옵션을 지원합니다.

| 명령                                | 용도                          | 주요 옵션                                                                                                            |
| ----------------------------------- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `orca gitea pr list`                | PR 목록 조회                  | `--repo OWNER/REPO [--state open\|closed\|all] [--page N] [--limit N] [--json]`                                      |
| `orca gitea pr view <number>`       | PR 상세 조회                  | `--repo OWNER/REPO [--json]`                                                                                         |
| `orca gitea pr create`              | PR 생성                       | `--repo OWNER/REPO --head <branch> --base <branch> --title <text> [--body <text> \| --body-file <path\|->] [--json]` |
| `orca gitea pr comment <number>`    | PR 코멘트 작성                | `--repo OWNER/REPO (--body <text> \| --body-file <path\|->) [--json]`                                                |
| `orca gitea pr checks <number>`     | PR 헤드 커밋 CI 상태 조회     | `--repo OWNER/REPO [--json]`                                                                                         |
| `orca gitea issue list`             | 이슈 목록 조회                | `--repo OWNER/REPO [--state open\|closed\|all] [--page N] [--limit N] [--json]`                                      |
| `orca gitea issue view <number>`    | 이슈 상세 조회                | `--repo OWNER/REPO [--json]`                                                                                         |
| `orca gitea issue comment <number>` | 이슈 코멘트 작성              | `--repo OWNER/REPO (--body <text> \| --body-file <path\|->) [--json]`                                                |
| `orca gitea status <sha>`           | 특정 커밋의 통합 CI 상태 조회 | `--repo OWNER/REPO [--json]`                                                                                         |

사용 예시:

```bash
orca gitea pr list --repo team/service-api --state open --json
orca gitea pr checks 42 --repo team/service-api --json
orca gitea issue comment 17 --repo team/service-api --body "수정 PR을 생성했습니다." --json
```

---

## 빌드 및 릴리스

### 로컬 빌드 개요

- **필수 도구:** Node.js 24, `pnpm` 12, Rust toolchain (`cargo` / `rustc`)
- **의존성 설치:**
  ```bash
  pnpm install --frozen-lockfile
  ```
- **플랫폼별 패키징:**
  - **macOS:** `pnpm run build:mac`
  - **Linux:** `pnpm run build:linux`
  - **Windows (x64):** `pnpm run build:win`
  - **Windows (ARM64):** `pnpm run build:win:arm64`
  - **릴리스 자산만 빌드:** `pnpm run build:release`

### GitHub Actions로 Windows 설치 파일 게시

[`Verify Windows Build`](.github/workflows/verify-windows-build.yml)는 `closed-network`와 이름이 `closed*-integration` 형식인 통합 브랜치에 커밋을 올리면 실행됩니다. Actions에서 수동으로 실행할 수도 있습니다. 단위 시험, React 문서 묶음 확인, Linux 서버 파일 만들기, Windows에 설치한 앱 시험이 게시할 커밋에서 모두 통과해야 합니다. SSH로 연결할 서버에 넣을 파일과 Node.js가 빠지면 설치 파일을 만들지 않습니다.

[`Build Windows Release`](.github/workflows/build-windows-release.yml)는 그 커밋의 검증 실행이 보관한 설치 파일, 체크섬과 구성요소 목록(SBOM)을 게시합니다. closed.13부터 릴리스 노트의 **구성요소** 절과 CycloneDX JSON, Excel용 CSV에서 설치 파일에 들어 있는 구성요소를 확인할 수 있습니다. [목록의 범위와 근거](docs/closed-network-sbom.ko.md)를 참고하세요. 아티팩트 보관 기간인 14일이 지났다면 동일 커밋으로 검증을 다시 실행합니다. 게시 전 같은 태그의 초안은 다시 준비할 수 있습니다. 이미 게시한 버전의 파일은 바꿀 수 없으므로 새 버전 번호를 사용합니다. 태그가 다른 커밋을 가리키면 게시가 중단됩니다.

사내 코드 서명 인증서를 받으면 `Verify Windows Build`의 패키징 단계에서 서명하고, 서명한 설치 파일을 시험한 뒤 체크섬을 생성합니다.

- **GitHub 웹 UI 실행:**
  1. 저장소의 **Actions** 탭 → **Build Windows Release** 선택
  2. **Run workflow** 클릭 → 대상 브랜치(`closed-network`) 선택
  3. 선택 입력 `release_tag` 지정 (비워 두면 `v<package.json releaseVersion>` 자동 사용, 다르면 빌드 실패)
- **GitHub CLI 실행:**
  ```bash
  # 기본 태그(v<releaseVersion>)로 실행
  gh workflow run build-windows-release.yml --ref closed-network

  # 태그를 입력하려면 새 releaseVersion과 같은 값을 지정
  gh workflow run build-windows-release.yml --ref closed-network -f release_tag=v1.4.214-closed.13
  ```
- **버전 올리기:** 새 릴리스 전에 `package.json`의 `releaseVersion`만 올립니다(예: `1.4.214-closed.13`). 설정 → 일반, Orca 정보 창, `orca --version`, Windows '설치된 앱'에 이 값이 나옵니다. `version`은 호환성 비교에 쓰므로 원본 Orca 버전을 유지합니다.

---

## 보안 주의사항

- 이 저장소 및 설정 예시에 **실제 사내 도메인, 내부 IP, API 키, 인증 토큰, 사설 인증서 원문**을 커밋하지 마세요.
- 문서와 공유 설정에는 반드시 플레이스홀더(`https://litellm.internal.corp`, `https://gitea.internal.corp`, `<API_KEY>`, `<GITEA_TOKEN>`)만 사용하고, 실제 비밀 값은 로컬 환경변수나 사내 시크릿 관리 체계로만 주입하세요.

---

## 라이선스

이 저장소는 원본 [stablyai/orca](https://github.com/stablyai/orca)의 **MIT 라이선스**를 그대로 따릅니다. 자세한 내용은 [LICENSE](LICENSE)를 참고하세요.
