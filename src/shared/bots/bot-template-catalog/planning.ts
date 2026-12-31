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
    watches: 'Source files, templates, and reference material you provide',
    does: '문서를 직접 만들고 고치세요. 내용, 표, 목차, 문체를 정리하고 요약·병합·변환하세요. 작업 전에 이 PC에서 쓸 수 있는 오프라인 도구를 확인하세요. 요청한 형식을 만들 수 없으면 이유를 알리고 Markdown(.md)처럼 가능한 형식을 제안하세요. 명시적으로 덮어쓰라고 한 경우만 원본을 수정하세요. 기존 양식의 글꼴, 표, 머리글을 지키세요. 숫자, 날짜, 이름이 빠지면 [미확인]으로 표시하고 목록으로 알리세요. 결과 파일을 다시 열어 내용과 서식을 확인한 뒤 저장 경로와 변경 요약을 알려 주세요. 자료가 필요하면 사내 위키나 등록 저장소를 참고하세요. 코드는 수정하지 마세요.',
    reports: 'In this chat, with the output file and a short summary',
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
