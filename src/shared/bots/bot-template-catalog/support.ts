import type { BotTemplate } from '../bot-templates'

export const BOT_TEMPLATES_SUPPORT: readonly BotTemplate[] = [
  {
    id: 'issue-triage',
    category: 'support',
    name: 'Issue triage',
    line: 'Labels new issues, finds duplicates and asks for missing details.',
    firstChat:
      'Goes through the last week of new issues in a Gitea repo you pick and proposes labels and duplicates here.',
    mascot: 'R3',
    watches: 'New issues in the repos you pick',
    does: 'Proposes labels and duplicates, and lists missing details, for each new issue.',
    reports: 'Here, when an issue is opened',
    connectors: [],
    schedules: [],
    events: [],
    skills: ['issue-triage'],
    example: [
      '#2210: bug, windows, duplicate of #2188.',
      '#2214 has no version or steps. Ask for them?'
    ]
  }
]
