import { describe, expect, it } from 'vitest'

import { scoreSettingsSearch, type SettingsSearchEntry } from './settings-search'

function scoreEntry(query: string, entry: SettingsSearchEntry): number {
  return scoreSettingsSearch(query, entry, { firstEntryIsPane: false })
}

describe('settings search all-words fallback', () => {
  it('tolerates single-edit typos in Latin and Cyrillic words without crossing scripts', () => {
    expect(scoreSettingsSearch('acounts', { title: 'AI Provider Accounts' })).toBe(80)
    expect(scoreSettingsSearch('acocunts', { title: 'AI Provider Accounts' })).toBe(80)
    expect(scoreSettingsSearch('ai acounts', { title: 'AI Provider Accounts' })).toBe(80)
    expect(scoreEntry('termianl', { title: 'Terminal' })).toBe(60)
    expect(scoreEntry('termianl', { title: 'Shell', keywords: ['terminal'] })).toBe(40)
    expect(scoreEntry('проксі', { title: 'Прокси' })).toBe(0)
    expect(scoreEntry('поркси', { title: 'Прокси' })).toBe(60)
    expect(scoreEntry('acc', { title: 'AI Provider Accounts' })).toBe(600)
    expect(scoreEntry('zzz', { title: 'AI Provider Accounts' })).toBe(0)
  })

  it('splits words on punctuation, any whitespace, and unspaced-script boundaries', () => {
    expect(scoreEntry('ai-credits', { title: 'AI credits' })).toBe(580)
    expect(scoreEntry("don't", { title: 'Don T settings' })).toBe(580)
    expect(scoreEntry('Claude　使用量', { title: 'Claude 使用量' })).toBe(580)
    expect(scoreEntry('Claude\t使用量', { title: 'Claude 使用量' })).toBe(580)
    expect(scoreEntry('İD lookup', { title: 'Lookup', keywords: ['id'] })).toBe(100)
    expect(scoreEntry('ai额度', { title: 'AI', keywords: ['额度'] })).toBe(100)
    expect(scoreEntry('アカウント残高 x', { title: 'アカウント残高', keywords: ['x'] })).toBe(100)
    expect(scoreEntry('lımit x', { title: 'Limit', keywords: ['x'] })).toBe(100)
    expect(scoreEntry('café x', { title: 'Cafe', keywords: ['x'] })).toBe(100)
    expect(scoreEntry('αlpha x', { title: 'Alpha', keywords: ['x'] })).toBe(0)
  })

  it('invalidates cached folded fields when an entry is mutated in place', () => {
    const entry: SettingsSearchEntry = { title: 'Yapay zekâ', keywords: ['kredileri'] }
    expect(scoreEntry('yapay zeka', entry)).toBe(700)
    expect(scoreEntry('kredileri zeka', entry)).toBe(100)
    entry.title = 'Güncellemeler'
    entry.keywords = ['destek']
    expect(scoreEntry('yapay zeka', entry)).toBe(0)
    expect(scoreEntry('guncellemeler destek', entry)).toBe(100)
  })

  it('keeps combining marks and variation selectors attached across script boundaries', () => {
    expect(scoreSettingsSearch('漢\uFE00', { title: '漢', keywords: ['仮\uFE00'] })).toBe(0)
    expect(scoreEntry('漢\uFE00ai', { title: '漢', keywords: ['仮\uFE00', 'ai'] })).toBe(0)
    expect(scoreEntry('漢\uFE00ai', { title: '漢\uFE00', keywords: ['ai'] })).toBe(100)
    expect(scoreEntry('e\u0301额度', { title: 'e\u0301', keywords: ['额度'] })).toBe(100)
  })

  it('caps the fallback at eight distinct words without capping whole-query matches', () => {
    const entry = {
      title: 't',
      keywords: ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot', 'golf', 'hotel', 'india']
    }
    const eightWords = 'alpha bravo charlie delta echo foxtrot golf hotel'
    expect(scoreEntry(eightWords, entry)).toBe(100)
    expect(scoreEntry(`${eightWords} india`, entry)).toBe(0)
    expect(scoreEntry('usage usage', { title: 'x', keywords: ['usage'] })).toBe(100)
    const sentence = 'one two three four five six seven eight nine ten eleven twelve'
    expect(scoreEntry(sentence, { title: 'x', description: sentence })).toBe(500)
  })
})
