# 폐쇄망 Windows 설치 파일 구성요소 목록

closed.13부터 Windows 검증 실행이 NSIS 설치 파일을 새 임시 경로에 풀어 `orca-windows-sbom.cdx.json`(CycloneDX 1.6), `orca-windows-sbom.csv`(UTF-8 BOM), 릴리스 노트의 **구성요소** 절을 만듭니다. 게시 작업은 검증된 파일의 SHA-256을 확인하고, 릴리스 초안에 첨부한 파일을 전부 다시 받아 바이트 단위로 비교합니다.

- 데스크톱의 Electron, Chromium, Node.js, V8은 설치 파일에서 꺼낸 실행 파일을 Node 모드로 실행해 확인합니다. 빌드에 사용한 Electron의 값과 하나라도 다르면 Windows 검증이 실패합니다.
- 설치 파일 안의 ASAR, unpacked 파일, resources, NSIS 플러그인과 제거 프로그램, SSH·WSL 서버 템플릿, Linux Node.js 압축 파일을 읽습니다. Linux Node 버전은 압축 파일 이름, 버전 헤더, 실행 파일에 들어 있는 문자열을 대조합니다. Node 아카이브에 들어 있는 npm, Corepack과 npm 자체 의존성도 집계합니다.
- Vite/Rolldown 출력의 모듈 그래프와 esbuild의 metafile에서 실제 출력을 만든 npm 패키지를 수집합니다. 최종 설치 파일에서 찾은 출력과 SHA-256이 같은 기록만 사용합니다. 패키징 전에 내보낸 경로나 그래프 원본은 게시하지 않습니다.
- Orca의 Rust 실행 파일은 해당 파일이 설치본에 있을 때만 각 대상의 Cargo 그래프를 잠금 파일과 대조해 기록합니다. Cargo 빌드 의존성과 프로시저 매크로는 런타임 목록에서 제외합니다.
- 패키지 매니페스트와 PE, ELF, Mach-O, WebAssembly 및 스크립트를 조사합니다. SHA-256은 파일 바이트에 대응합니다. npm 패키지 매니페스트의 해시는 `orca:manifest-sha256` 속성이며 패키지 전체 해시가 아닙니다. 버전이나 라이선스가 확인되지 않으면 해당 필드를 비워 둡니다.

## 목록의 한계

컴파일러와 에셋 플러그인이 생성한 코드, 복사되거나 인라인된 에셋, 출처 정보가 제거된 사전 컴파일 라이브러리, 런타임에 선택되는 코드, Rust 표준 라이브러리와 링크 최적화 뒤의 심볼 단위 구성은 모두 식별할 수 없습니다. Electron·Chromium 및 Linux Node 내부의 C/C++ 라이브러리, 브라우저 드라이버와 ripgrep 내부의 Rust 의존성, PDF.js의 코덱·폰트, 음성 전사 바이너리가 내부에 링크한 라이브러리도 이 범위에 해당합니다. 별도 라이선스 고지가 있다면 설치본의 `LICENSES.chromium.html`, Linux Node 아카이브의 `LICENSE`, `resources/ripgrep/licenses`와 함께 확인하세요. NSIS 플러그인별 버전은 해당 DLL에 파일 버전이 있을 때 기록합니다.

동적 경로나 사용자 설정은 SBOM 수집 대상이 아닙니다. 앱 실행 중 사용자가 설치한 프로그램, 모델과 플러그인, 운영체제 패키지, 릴리스 페이지의 별도 React 한국어 문서 묶음은 포함 범위 밖입니다. 위키 뜻 검색은 Orca의 벡터 비교 코드와 관리자가 설정한 외부 임베딩 서비스를 사용합니다.
