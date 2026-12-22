import { describe, expect, it } from 'vitest'
import type { Translate } from '@/i18n/use-translate'
import { skillSourceLabel } from '../../../../shared/host-copy/host-copy'
import type { SkillDiscoverySource } from '../../../../shared/skills/discovery/skills'
import {
  hostCopyCodeText,
  hostCopyMessageText,
  skillSourceLabelText,
  skillSourceLabelsByEnglish
} from './host-copy-text'

const zhHant: Record<string, string> = {
  'hostCopy.transcriptUnavailable': '無法取得對話紀錄',
  'hostCopy.skillSourceClaudePlugin': 'Claude 外掛 {{plugin}}',
  'hostCopy.skillSourceClaudePlugins': 'Claude 外掛',
  'hostCopy.orcaAccountOrgPolicyInvalid': '此裝置的組織原則無效（{{error}}）。',
  'hostCopy.orcaAccountOrgNotApproved': '此裝置由你的組織管理。'
}
const t: Translate = (key, fallback, options) =>
  (zhHant[key] ?? fallback).replace(/\{\{(\w+)\}\}/g, (_slot, name: string) =>
    String(options?.[name])
  )

function source(fields: Partial<SkillDiscoverySource>): SkillDiscoverySource {
  return {
    id: 's',
    label: 'Claude plugin docs',
    path: '/p',
    sourceKind: 'plugin',
    providers: ['claude'],
    owner: 'claude',
    exists: true,
    ...fields
  }
}

describe('host copy readers', () => {
  it('translates a known host sentence and passes any other text through', () => {
    expect(hostCopyMessageText('Transcript unavailable', t)).toBe('無法取得對話紀錄')
    expect(hostCopyMessageText('WSL distro is stopped', t)).toBe('WSL distro is stopped')
  })

  it('translates coded source labels and keeps the English otherwise', () => {
    const coded = source(skillSourceLabel('skillSourceClaudePlugin', { plugin: 'docs' }))
    expect(coded.label).toBe('Claude plugin docs')
    expect(skillSourceLabelText(coded, t)).toBe('Claude 外掛 docs')
    expect(skillSourceLabelText(source(skillSourceLabel('skillSourceClaudePlugins')), t)).toBe(
      'Claude 外掛'
    )
    // Missing params, an unknown code from a newer host, or no code: the host's English.
    expect(skillSourceLabelText(source({ labelCode: 'skillSourceClaudePlugin' }), t)).toBe(
      'Claude plugin docs'
    )
    const newer = Object.assign(source({}), { labelCode: 'skillSourceLater' })
    expect(skillSourceLabelText(newer, t)).toBe('Claude plugin docs')
    expect(skillSourceLabelText(source({}), t)).toBe('Claude plugin docs')
    expect(skillSourceLabelsByEnglish([coded, source({ label: 'OpenCode home' })], t)).toEqual(
      new Map([['Claude plugin docs', 'Claude 外掛 docs']])
    )
  })
})

describe('Orca account refusals', () => {
  it('translates both refusals by code, carrying the policy error as sent', () => {
    const error = 'Invalid allowedOrgIds value in managed policy.'
    expect(hostCopyCodeText('orcaAccountOrgPolicyInvalid', t, { error })).toBe(
      `此裝置的組織原則無效（${error}）。`
    )
    expect(hostCopyCodeText('orcaAccountOrgNotApproved', t)).toBe('此裝置由你的組織管理。')
  })

  it("keeps the host's English when the policy error is missing", () => {
    expect(hostCopyCodeText('orcaAccountOrgPolicyInvalid', t)).toBeNull()
    expect(hostCopyCodeText('orcaAccountOrgPolicyInvalid', t, { other: 'x' })).toBeNull()
  })
})
