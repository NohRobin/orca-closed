import { describe, expect, it } from 'vitest'
import { createManagedCommandMatcher } from './managed-hook-command-matching'
import { POSIX_HOOK_ASYNC_FLAG } from './posix-hook-command'
import {
  wrapRuntimeHomeHookCommand,
  wrapRuntimeHomePosixHookCommand
} from './runtime-home-hook-command'

describe('createManagedCommandMatcher ownership across Orca hook builders', () => {
  it('matches Claude managed hook commands and rejects composite commands', () => {
    const matchesClaude = createManagedCommandMatcher('claude-hook.sh')
    expect(matchesClaude(wrapRuntimeHomeHookCommand('claude-hook'))).toBe(true)
    expect(
      matchesClaude(wrapRuntimeHomeHookCommand('claude-hook', { neutralJsonWhenMissing: true }))
    ).toBe(true)
    expect(
      matchesClaude(
        wrapRuntimeHomeHookCommand('claude-hook', {
          neutralJsonWhenMissing: true,
          posixExecDrain: false
        })
      )
    ).toBe(true)
    expect(matchesClaude(wrapRuntimeHomePosixHookCommand('claude-hook'))).toBe(true)
    const claudeAsync = `${POSIX_HOOK_ASYNC_FLAG}${wrapRuntimeHomeHookCommand('claude-hook', { neutralJsonWhenMissing: true })}`
    expect(matchesClaude(claudeAsync)).toBe(true)
    expect(matchesClaude(`${claudeAsync}; echo user`)).toBe(false)
    expect(matchesClaude(`${POSIX_HOOK_ASYNC_FLAG}echo user; ${claudeAsync}`)).toBe(false)
  })
})
