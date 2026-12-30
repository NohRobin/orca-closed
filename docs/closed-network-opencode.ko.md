# 폐쇄망 OpenCode 모델 제한

OpenCode는 설정된 모델이 없으면 외부 호스팅 모델을 스스로 고릅니다. Orca가 여는 OpenCode 채팅, 터미널, AI 문구 생성은 사내나 이 컴퓨터의 주소로 설정된 공급자만 쓰게 합니다.

## 허용되는 공급자

`opencode.json`에 모델 서버 주소(`baseURL`)를 직접 적은 공급자 중, 적힌 주소가 모두 다음 중 하나인 공급자만 허용합니다.

- `localhost` 같은 이 컴퓨터 주소, 사설 IP
- 점이 없는 호스트 이름, 또는 `.internal`, `.intranet`, `.lan`, `.corp`, `.local` 등으로 끝나는 이름
- DNS 조회 결과가 모두 사설 IP인 이름
- `ORCA_INTERNAL_MODEL_HOSTS` 환경 변수에 적은 호스트. 쉼표로 구분하고 `*.example.com` 형식도 됩니다. 사내에서 공인 IP 대역을 쓴다면 여기에 적습니다.

사용자 설정, `OPENCODE_CONFIG`, `OPENCODE_CONFIG_CONTENT`, 프로젝트 설정, 관리자 설정을 합친 결과로 판단합니다. 어느 설정이 외부 공급자를 켜 두었더라도 막습니다. 허용할 공급자가 하나도 없으면 OpenCode를 시작하지 않고 안내를 표시합니다.

`anthropic`, `openai`처럼 OpenCode에 내장된 이름에 사내 주소를 붙여 쓸 때는 사용할 모델을 `models`에 함께 적으세요.

## 알아 둘 점

- 설정을 바꾼 뒤에는 새 터미널이나 새 채팅에서 적용됩니다.
- OpenCode 2.x를 Orca 밖에서 먼저 실행해 백그라운드 서비스가 떠 있으면, 터미널에 직접 입력한 `opencode`는 그 서비스의 설정을 씁니다. Orca의 실행 버튼은 전용 서버를 쓰므로 영향이 없습니다.
- 일반 WSL 터미널에 직접 입력한 `opencode`에는 무료 외부 모델을 끄는 설정만 적용됩니다.
- SSH로 연결한 서버에서는 PC가 아니라 그 서버의 OpenCode 설정과 환경 변수로 같은 규칙을 적용합니다. `ORCA_INTERNAL_MODEL_HOSTS`도 그 서버에 지정합니다.
