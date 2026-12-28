# 폐쇄망 사내 저장소: 스킬, MCP 서버, 위키

사내 Git 저장소를 한 번 등록하고 새로고침하면 스킬, MCP 서버, 위키를 Claude Code와 OpenCode에서 함께 씁니다. 화면은 **설정 › 스킬 및 MCP › 사내 저장소**입니다. 스킬 화면의 **사내 저장소** 버튼으로도 열 수 있습니다.

## 저장소 모양

```text
저장소/
  skills/
    release-note/
      SKILL.md
      references/…
  .mcp.json
```

- 스킬 폴더 이름과 `SKILL.md`의 `name`이 같아야 합니다. 영문 소문자, 숫자, 붙임표만 씁니다. `description`도 필요합니다.
- 위키는 Gitea 저장소의 위키 탭에 쓴 문서입니다. 주소를 따로 적지 않아도 `저장소.wiki.git`에서 받습니다. 위키만 쓰려면 `.wiki.git` 주소를 등록합니다.
- 크기 제한: 스킬 하나에 파일 512개, 파일당 4MB, 모두 32MB. 스킬 200개, MCP 서버 100개. 위키 문서 2,000개, 문서당 1MB, 모두 20MB. Git LFS 파일은 받지 않습니다.

`.mcp.json`은 Claude Code 프로젝트 설정과 같은 형식입니다.

```json
{
  "mcpServers": {
    "office-phone": {
      "command": "node",
      "args": ["C:/tools/office-phone/server.mjs"],
      "env": { "OFFICE_TOKEN": "${OFFICE_TOKEN}" }
    },
    "office-seat": {
      "type": "http",
      "url": "http://mcp.example.internal:8080/mcp",
      "headers": { "Authorization": "Bearer ${OFFICE_TOKEN}" }
    }
  }
}
```

- 비밀번호나 토큰은 적지 않습니다. `env`와 `headers`의 값 전체를 `${환경 변수 이름}`으로 적습니다. 앞에 `Bearer`, `Basic`, `Token`은 붙일 수 있습니다. 값이 그대로 적힌 서버는 설치하지 않습니다.
- 각자 PC에 그 환경 변수를 설정한 뒤 Orca를 다시 시작합니다.
- 실행 파일은 저장소에서 받아 오지 않습니다. PC에 설치된 명령이나 사내 HTTP 서버를 적습니다.

## 등록 주소

- `http://`, `https://`, `ssh://`, `git@서버:팀/저장소.git`을 쓸 수 있습니다. 포트와 하위 경로도 됩니다. 예: `http://git.example.internal:3000/gitea/팀/저장소`
- 사내 주소로 확인된 서버에만 연결합니다. 이 컴퓨터, 사설 IP, 점이 없는 이름, `.internal`·`.intranet`·`.lan`·`.corp`·`.local` 등으로 끝나는 이름, DNS 결과가 모두 사설 IP인 이름입니다.
- 그 밖의 사내 서버는 PC 환경 변수 `ORCA_INTERNAL_MODEL_HOSTS`에 포트를 뺀 이름을 추가합니다. 쉼표로 구분하고 `*.example.com` 형식도 됩니다. 사내 모델 주소에 쓰는 값과 같은 목록이므로, 여기에 적은 서버는 모델 주소로도 허용됩니다.
- 다른 주소로 넘기는 서버(리디렉션)와 주소에 적은 계정·비밀번호는 거부합니다.
- `http://`에서는 로그인 정보가 암호화되지 않고 전송됩니다.

## 로그인

Orca는 로그인 창을 띄우거나 비밀번호를 저장하지 않습니다. PC의 Git 자격 증명이나 SSH 키를 씁니다. 로그인이 필요한 저장소라면 터미널에서 한 번 `git clone 주소`로 로그인해 두고 새로고침합니다.

Git Credential Manager가 http 주소를 경고하거나 막으면 사내 서버에만 다음을 설정합니다.

```shell
git config --global credential.http://git.example.internal:3000.allowUnsafeRemotes true
```

## 새로고침과 승인

- 새로고침은 내려받아 비교만 합니다. 스킬과 MCP 서버는 **변경 검토**에서 바뀐 내용을 보고 승인한 것만 적용합니다. 저장소에서 삭제된 항목도 승인해야 제거합니다.
- 직접 만들거나 고친 스킬·MCP 서버는 건드리지 않습니다. 이름이 겹치면 건너뛰고 이유를 표시합니다.
- 위키는 읽기 전용 자료라 새로고침하면 바로 바뀝니다. 에이전트는 `orca-wiki` 스킬의 짧은 안내에 따라 `orca wiki search`와 `orca wiki read`로 필요한 문서만 읽고, 참고한 문서 이름을 답변에 적습니다.
- 연결이 끊기거나 새로고침이 실패해도 마지막으로 받은 내용을 계속 씁니다.
- 변경 사항은 새 세션부터 적용됩니다.

## 위키 뜻 검색

사내 임베딩 모델을 설정하면 표현이 달라도 뜻이 같은 위키 문서를 찾습니다. **설정 › 스킬 및 MCP › 위키 뜻 검색**에서 모델 서버 주소, 모델, 필요하면 키를 넣고 **연결 확인** 뒤 저장합니다.

- 주소는 OpenAI 호환 `/v1/embeddings`를 여는 서버입니다. 예: `http://llm.example.internal:4000`. 끝에 `/v1`을 붙여도 됩니다.
- 위키 내용과 질문은 이 주소로만 보냅니다. 위의 사내 주소 규칙을 그대로 쓰고, 리디렉션을 거부하며, PC의 프록시 설정을 쓰지 않습니다. 설정과 키는 Orca가 실행되는 컴퓨터에 암호화해 저장합니다. 키체인을 쓸 수 없는 컴퓨터에서는 암호화하지 않고, 본인만 읽을 수 있는 파일에 저장합니다.
- 기본 모델은 `nlpai-lab/KURE-v3`(2,048차원)입니다. 목록에서 `dragonkue/snowflake-arctic-embed-l-v2.0-ko`(1,024차원)나 다른 모델을 고를 수 있습니다. **서버에 등록한 모델 이름**은 LiteLLM이나 vLLM에 등록한 이름과 같아야 합니다.
- `query: `, `passage: ` 같은 접두사는 Orca가 붙입니다. 서버에서 또 붙이면 결과가 나빠지므로 서버에는 접두사를 설정하지 않습니다.
- 저장소를 추가하거나 새로고침하면 바뀐 절만 뒤에서 색인합니다. 진행 상황은 같은 화면에 나옵니다. Orca를 껐다 켜면 이어서 하고, 서버 주소, 모델, 접두사를 바꾸면 처음부터 다시 만듭니다. 저장소를 제거하면 색인도 지웁니다.
- 서버에서 같은 이름으로 모델만 바꾸면 Orca가 알 수 없습니다. **사용 안 함**을 누른 뒤 다시 저장해 색인을 새로 만듭니다.
- 모델을 설정하지 않았거나, 색인이 끝나지 않았거나, 서버가 응답하지 않으면 키워드로 찾습니다. 서버가 멈추면 처음 한 번만 최대 3초 기다리고, 다시 답할 때까지는 바로 키워드로 찾습니다. `orca wiki search` 결과 첫 줄에 검색 방식과 이유가 나옵니다.

### 모델 서버 준비

vLLM 0.30.0과 LiteLLM 1.115.1에서 KURE-v3로 색인과 검색까지 확인한 설정입니다. CPU에서만 확인했으므로 GPU 서버에서는 먼저 **연결 확인**으로 동작을 확인하세요.

```shell
vllm serve /models/KURE-v3 --served-model-name KURE-v3 \
  --runner pooling --convert embed --max-model-len 8192 \
  --host 0.0.0.0 --port 8000 --api-key "$VLLM_KEY"
```

Docker로 띄울 때는 `--shm-size 1g`를 줍니다. 기본값으로는 공유 메모리가 모자라 바로 종료됩니다.

```yaml
model_list:
  - model_name: nlpai-lab/KURE-v3
    litellm_params:
      model: hosted_vllm/KURE-v3
      api_base: http://vllm.example.internal:8000/v1
      api_key: os.environ/VLLM_KEY
    model_info:
      mode: embedding
```

- `api_base` 끝에 `/v1`이 꼭 있어야 합니다. 없으면 404 오류가 납니다.
- `dimensions`는 설정하지 않습니다. vLLM이 요청을 거부합니다.
- 접두사는 두 서버 어디에도 설정하지 않습니다.
- 모델 이름이 틀리면 vLLM은 404, LiteLLM은 400 오류를 보냅니다. 둘 다 등록한 이름을 확인하세요.

## 플러그인

**설정 › 플러그인 › 플러그인 추가 › Git URL에서…** 와 카탈로그 소스에도 같은 주소 규칙을 씁니다. 예: `http://gitea.example.internal:3000/team/plugin`

- 웹 화면에서 복사한 브랜치·태그·릴리스 주소도 됩니다. 버전이 없으면 최신 버전 태그를 설치합니다.
- `팀/저장소`만 적으면 어느 서버인지 알 수 없어 거부합니다. 전체 주소를 적습니다.
- 카탈로그에 적은 플러그인 주소도 `http://`를 쓸 수 있고, 연결할 때마다 사내 주소인지 확인합니다.
- `http://`는 로그인 정보와 플러그인 파일을 암호화하지 않습니다. 코드를 실행하는 플러그인은 지금처럼 승인해야 켜집니다.
- closed.6 이하는 `http://` 주소의 플러그인 기록을 읽지 못합니다. 이전 버전으로 돌아가기 전에 이런 플러그인을 제거하세요.
