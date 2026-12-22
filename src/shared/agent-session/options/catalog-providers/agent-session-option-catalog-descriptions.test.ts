import { describe, expect, it } from 'vitest'
import type { CopyTranslate } from '../../../i18n/english-translate'
import {
  CLAUDE_SESSION_OPTION_CATALOG,
  translateClaudeBuiltinModelDescription
} from './agent-session-option-catalog-claude-codex'

const zhHant: Record<string, string> = {
  'agentOptions.modelDescription.claudeFable': '能力最強，適合最艱難、耗時最長的任務',
  'agentOptions.modelDescription.claudeOpus': '最適合日常複雜任務',
  'agentOptions.modelDescription.claudeSonnet': '適合日常例行任務，效率高',
  'agentOptions.modelDescription.claudeHaiku': '速度最快，適合快速解答',
  'agentOptions.modelDescription.grok47': 'xAI 最新的尖端模型',
  'agentOptions.modelDescription.grok46': 'xAI 上一代尖端模型',
  'agentOptions.modelDescription.grok45': '較早期的 xAI 尖端模型'
}

const t: CopyTranslate = (key, fallback) => zhHant[key] ?? fallback

describe('builtin model description translation', () => {
  it('translates built-in Claude model descriptions by id and preserves custom host descriptions', () => {
    const opus = CLAUDE_SESSION_OPTION_CATALOG.models.find((m) => m.id === 'opus')!
    expect(translateClaudeBuiltinModelDescription(opus.id, opus.description)).toBe(
      'Best for everyday, complex tasks'
    )
    expect(translateClaudeBuiltinModelDescription(opus.id, opus.description, t)).toBe(
      '最適合日常複雜任務'
    )
    expect(translateClaudeBuiltinModelDescription('opus', 'Opus 5 with 1M context', t)).toBe(
      'Opus 5 with 1M context'
    )
    expect(translateClaudeBuiltinModelDescription('opus', undefined, t)).toBeUndefined()
  })
})
