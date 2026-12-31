import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const outputs = {
  json: 'orca-windows-sbom.cdx.json',
  csv: 'orca-windows-sbom.csv',
  notes: 'orca-windows-components.md'
}

const purposes = [
  ['Orca', '기반 Orca', '데스크톱 앱과 CLI'],
  ['Electron', 'Electron', 'Windows 데스크톱 런타임'],
  ['Chromium', 'Chromium', 'Electron 화면과 내장 브라우저'],
  ['Node.js (Electron)', 'Node.js (Electron)', '데스크톱 메인 프로세스와 CLI 런타임'],
  ['V8', 'V8', 'Electron의 JavaScript 엔진'],
  ['Node.js (Linux)', 'Node.js (Linux)', 'SSH·WSL에 배치하는 Linux 서버 런타임'],
  ['agent-browser', 'agent-browser', '내장 Chromium 자동화 드라이버'],
  ['node-pty', 'node-pty', 'Windows·Linux 터미널의 가상 터미널 연결'],
  ['orca-terminal-host', 'orca-terminal-host', '터미널 호스트 네이티브 프로세스'],
  ['@xterm/xterm', 'xterm.js', '터미널 화면과 입력 처리'],
  ['@parcel/watcher', '@parcel/watcher', '파일 변경 감시'],
  ['koffi', 'Koffi', 'Windows 네이티브 API 연결'],
  ['pdfjs-dist', 'PDF.js', 'PDF 미리보기와 렌더링'],
  ['ripgrep', 'ripgrep', '로컬·원격 파일 내용 검색'],
  ['@anthropic-ai/claude-agent-sdk', 'Claude Agent SDK', '별도로 설치한 Claude Code와 채팅 연결'],
  ['transcribe-cpp', 'transcribe-cpp', '음성 입력의 네이티브 전사 엔진'],
  ['NSIS', 'NSIS', 'Windows 설치와 제거']
]

function versions(components, name) {
  return [
    ...new Set(
      components.filter((item) => item.name === name && item.version).map((item) => item.version)
    )
  ]
    .sort()
    .join(', ')
}

export function renderNotes(components, historical) {
  const rows = purposes.flatMap(([name, label, purpose]) => {
    const matching = components.some((item) => item.name === name)
    return matching
      ? [`| ${label} | ${versions(components, name) || '확인 불가'} | ${purpose} |`]
      : []
  })
  return [
    '## 구성요소',
    '',
    '| 구성요소 | 버전 | 쓰임새 |',
    '| --- | --- | --- |',
    ...rows,
    '',
    '위키 뜻 검색은 Orca에 들어 있는 벡터 비교 코드로 순위를 계산하고, 임베딩은 관리자가 설정한 모델 서버에 요청합니다.',
    '',
    '**포함되지 않음** · Claude Code, OpenCode, Git, Python 런타임, Microsoft Office, 임베딩 모델 및 모델 서버는 별도로 준비합니다.',
    '',
    historical
      ? 'CycloneDX JSON과 CSV는 게시된 설치 파일에서 사후 추출한 목록입니다. 빌드 그래프가 남아 있지 않아 일부 번들 라이브러리의 버전을 확인할 수 없습니다.'
      : '전체 목록은 첨부된 CycloneDX JSON(`orca-windows-sbom.cdx.json`)과 Excel용 CSV(`orca-windows-sbom.csv`)에 있습니다. 파일의 SHA-256은 `SHA256SUMS.txt`에서 확인하세요.',
    ''
  ].join('\n')
}

function csvCell(value) {
  const text = String(value ?? '')
  const escaped = /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text
  return `"${escaped.replaceAll('"', '""')}"`
}

const VERSION_TOKEN = '\\d+(?:\\.\\d+){1,3}(?:(?:[-+]|%2B)[a-z0-9.]+)?'
const JSON_VERSION_RE = new RegExp(`("version"\\s*:\\s*")${VERSION_TOKEN}(")`, 'gi')
const PACKAGE_REF_VERSION_RE = new RegExp(
  `((?:^|["'\\s(])(?:pkg:[a-z0-9.+-]+/|(?:npm|cargo|generic|file):)[a-z0-9._/%@+-]*@)${VERSION_TOKEN}(?=[?#"',\\s)]|$)`,
  'gi'
)
const CSV_VERSION_CELL_RE = new RegExp(
  `^("(?:[^"]|"")*","(?:[^"]|"")*",")${VERSION_TOKEN}(",)`,
  'gim'
)
const VERSION_TOKEN_GLOBAL_RE = new RegExp(`\\b${VERSION_TOKEN}\\b`, 'gi')

function withoutVersionSlots(value) {
  return value
    .replace(JSON_VERSION_RE, '$1<version>$2')
    .replace(PACKAGE_REF_VERSION_RE, '$1<version>')
    .replace(CSV_VERSION_CELL_RE, '$1<version>$2')
    .replace(/^(\|[^|\n]+\|)([^|\n]+)(\|)/gm, (_match, col1, col2, bar) => {
      return `${col1}${col2.replace(VERSION_TOKEN_GLOBAL_RE, '<version>')}${bar}`
    })
}

export function assertPublicText(value) {
  const username = process.env.USERNAME ?? process.env.USER
  const nonVersionText = withoutVersionSlots(value)
  const secretChecks = [
    [/(?:^|["\s])(?:[A-Z]:[/\\]|\/(?:Users|home|private|tmp|var\/folders)\/)/i, value],
    [/\b(?:[\w-]+\.)+(?:internal|corp|local|lan|localhost)(?![\w.-])/i, value],
    [
      /(?:(?<![a-z0-9_-])localhost(?![a-z0-9_-])|\b(?:127\.0\.0\.1|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})\b)/i,
      nonVersionText
    ],
    [/[\w.%+-]+@[\w.-]+\.[a-z]{2,}(?=[\s"']|$)/i, nonVersionText],
    [
      /(?:-----BEGIN [A-Z ]*PRIVATE KEY|(?<![a-z0-9_-])(?:gh[pousr]_|github_pat_|sk-|AKIA)[a-z0-9_-]{12,})/i,
      value
    ]
  ]
  const pattern = secretChecks.findIndex(([candidate, target]) => candidate.test(target))
  if (pattern !== -1) {
    throw new Error(`SBOM export failed privacy check ${pattern + 1}`)
  }
  if (
    username?.length >= 3 &&
    value
      .toLowerCase()
      .split(/[^a-z0-9_.-]+/)
      .includes(username.toLowerCase())
  ) {
    throw new Error('SBOM export contains the build account name in a path')
  }
}

export function writeOutputs(out, bom, notes) {
  const fields = (component) => component.properties ?? []
  const header = ['유형', '이름', '버전', '라이선스', 'purl', 'SHA-256', '포함 위치', '버전 근거']
  const rows = bom.components.map((component) => [
    component.type,
    component.name,
    component.version,
    component.licenses?.[0]?.license?.name ?? '',
    component.purl,
    component.hashes?.[0]?.content,
    fields(component)
      .filter(({ name }) => name === 'orca:location')
      .map(({ value }) => value)
      .join(' | '),
    fields(component)
      .filter(({ name }) => name === 'orca:evidence')
      .map(({ value }) => value)
      .join(' | ')
  ])
  const csvRows = [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')
  const files = [
    [outputs.json, `${JSON.stringify(bom, null, 2)}\n`],
    [outputs.csv, `\uFEFF${csvRows}\r\n`],
    [outputs.notes, notes]
  ]
  for (const [, value] of files) {
    assertPublicText(value)
  }
  mkdirSync(out, { recursive: true })
  for (const [file, value] of files) {
    writeFileSync(join(out, file), value)
  }
}
