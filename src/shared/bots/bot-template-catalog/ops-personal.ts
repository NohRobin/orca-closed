import type { BotTemplate } from '../bot-templates'

export const BOT_TEMPLATES_OPS: readonly BotTemplate[] = [
  {
    id: 'incident-notes',
    category: 'ops',
    name: 'Incident notes',
    line: 'Keeps a timeline of an incident and drafts the write-up.',
    firstChat:
      'Follows the incident notes and updates you share, keeps a timestamped timeline, and drafts a blameless write-up when it’s over.',
    mascot: 'H2',
    watches: 'Incident updates and notes you hand it',
    does: 'Keeps a timestamped timeline, then drafts a blameless write-up.',
    reports: 'Here, during and after an incident',
    connectors: [],
    schedules: [],
    events: [],
    skills: ['incident-timeline'],
    example: [
      '14:02 alert fired; 14:09 rollback started; 14:21 errors back to normal.',
      'Write-up draft ready.'
    ]
  }
]

export const BOT_TEMPLATES_PERSONAL: readonly BotTemplate[] = [
  {
    id: 'standup',
    category: 'personal',
    name: 'Daily standup notes',
    line: 'What you and your agents did yesterday, and what’s next.',
    firstChat:
      'Writes yesterday’s notes from your workspaces, merged pull requests and moved issues. You copy them where your team reads them.',
    mascot: 'O1',
    watches: 'Your workspaces, pull requests and issues',
    does: 'Writes yesterday’s notes and today’s plan.',
    reports: 'Here, weekdays at 9 AM',
    connectors: [],
    schedules: [
      {
        id: 'daily-notes',
        when: 'Weekdays at 9 AM',
        what: 'Standup notes',
        rrule: '0 9 * * 1-5',
        prompt:
          'Write my owner’s standup notes with the status-brief skill: what they and their agents did yesterday (workspaces, merged pull requests, moved issues) and what is next.'
      }
    ],
    events: [],
    skills: ['status-brief'],
    example: [
      'Yesterday: merged #4121, relay retry. Agents finished 2 workspaces.',
      'Today: #702, review #4130.'
    ]
  }
]
