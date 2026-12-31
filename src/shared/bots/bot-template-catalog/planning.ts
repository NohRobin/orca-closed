import type { BotTemplate } from '../bot-templates'

export const BOT_TEMPLATES_PLANNING: readonly BotTemplate[] = [
  {
    id: 'briefing',
    category: 'planning',
    name: 'Project briefing',
    line: 'A weekly brief on the projects you pick.',
    firstChat:
      'Writes what changed, what’s blocked and what needs a decision for the projects you pick.',
    mascot: 'G1',
    watches: 'Gitea repos and Orca workspaces',
    does: 'Writes what changed, what’s blocked and what needs a decision.',
    reports: 'Here, Fridays at 3 PM',
    connectors: [],
    schedules: [
      {
        id: 'weekly-brief',
        when: 'Fridays at 3 PM',
        what: 'The brief',
        rrule: '0 15 * * 5',
        prompt:
          'Write this week’s brief on the projects my owner picked with the status-brief skill: changed, blocked, needs a decision.'
      }
    ],
    events: [],
    skills: ['status-brief'],
    example: [
      'Mobile v2: 6 issues closed, 2 waiting on design.',
      'Needs a decision: ORC-902, push permission copy.'
    ]
  },
  {
    id: 'document-work',
    category: 'planning',
    name: 'Document work',
    line: 'Creates and edits document files, from meeting notes to reports and guides.',
    firstChat: '만들거나 고칠 문서와 참고 자료, 원하는 형식, 저장 위치를 확인하세요.',
    mascot: 'T1',
    watches: '제공한 원본 파일과 양식, 필요한 경우 사내 위키나 등록 저장소의 자료',
    does: [
      '사용할 오프라인 도구를 먼저 확인하세요. 요청한 형식이 안 되면 이유와 Markdown(.md) 등 가능한 형식을 알려 주세요.',
      '요청받은 새 문서 파일은 별도 허락 없이 직접 만드세요. 내용, 표, 목차, 문체를 고치고 요청에 따라 요약·병합·변환하세요.',
      '덮어쓰기 요청이 없으면 수정본은 새 파일로 저장하고, 기존 글꼴, 표, 머리글은 유지하세요. 빠진 숫자, 날짜, 이름은 [미확인]으로 표시하세요.',
      '결과 파일을 다시 열어 내용과 서식을 확인하세요.'
    ].join('\n'),
    reports: '이 채팅에 결과 파일과 저장 경로, 변경 요약, 빠진 항목을 알려 주세요.',
    soul: {
      purpose: '회의록, 보고서, 안내서 같은 문서를 파일로 만들고 고칩니다.',
      never: [
        '명시적으로 요청받지 않은 원본 덮어쓰기.',
        '코드 수정.',
        '변경 내용을 보여 주고 확인받기 전 저장소나 외부에 올리기.'
      ]
    },
    connectors: [],
    schedules: [],
    events: [],
    skills: [],
    example: [
      'Saved a meeting summary as meeting-notes.md.',
      'The updated guide keeps the original file and marks the missing date.'
    ]
  },
  {
    id: 'docs-upkeep',
    category: 'planning',
    name: 'Docs upkeep',
    line: 'Flags docs that no longer match merged code.',
    firstChat:
      'Reads last week’s merged pull requests and lists docs pages that now say something wrong.',
    mascot: 'L2',
    watches: 'Merged pull requests and the docs in the repos you pick',
    does: 'Lists docs pages that no longer match what merged, with the line that is now wrong.',
    reports: 'Here, Wednesdays at 10 AM',
    connectors: [],
    schedules: [
      {
        id: 'weekly-docs',
        when: 'Wednesdays at 10 AM',
        what: 'Docs to update',
        rrule: '0 10 * * 3',
        prompt:
          'Read last week’s merged pull requests in the repos my owner picked and list docs pages that now say something wrong, with the page, the line and what changed.'
      }
    ],
    events: [],
    skills: [],
    example: [
      'docs/remote.md still says SSH needs a restart; #4108 removed that.',
      '1 more page mentions the old setting name.'
    ]
  },
  {
    id: 'spec-drafts',
    category: 'planning',
    name: 'Spec drafting',
    line: 'Turns a discussion into a short spec you can share.',
    firstChat:
      'Give it notes or a doc. It drafts a one-page spec and asks about anything left open.',
    mascot: 'T1',
    watches: 'Notes and docs you hand it',
    does: 'Drafts a one-page spec: problem, decision, scope, open questions.',
    reports: 'Here, when you ask',
    connectors: [],
    schedules: [],
    events: [],
    skills: ['spec-format'],
    example: [
      'Draft: “Bot sharing v2”. 3 decisions, 2 open questions.',
      'Saved to a Markdown file in your workspace.'
    ]
  },
  {
    id: 'backlog-cleanup',
    category: 'planning',
    name: 'Backlog cleanup',
    line: 'Finds stale, duplicate and unowned issues.',
    firstChat:
      'Lists issues untouched for 60 days, likely duplicates and issues with no owner, for a team you pick.',
    mascot: 'P3',
    watches: 'Gitea issues for the repos you pick',
    does: 'Lists stale issues, likely duplicates and issues with no owner.',
    reports: 'Here, on the 1st of each month',
    connectors: [],
    schedules: [
      {
        id: 'monthly-list',
        when: '1st of each month at 9 AM',
        what: 'Cleanup list',
        rrule: '0 9 1 * *',
        prompt:
          'List the repo’s Gitea issues untouched for 60 days, likely duplicates (using the issue-triage skill) and issues with no owner. Change nothing until my owner says so.'
      }
    ],
    events: [],
    skills: ['issue-triage'],
    example: ['14 issues untouched since August.', 'ORC-511 and ORC-688 look like the same bug.']
  }
]
