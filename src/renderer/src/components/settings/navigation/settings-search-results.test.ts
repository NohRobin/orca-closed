import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { setRendererUiLanguage } from '@/i18n/i18n'
import { buildSettingsNavigationMetadata } from './useSettingsNavigationMetadata'
import {
  buildSettingsSearchResults,
  getSettingsSearchTitleMatchRanges,
  rankSettingsSearchResults
} from './settings-search-results'
import { scoreSettingsSearch } from '../search/settings-search'

// zh ships translated provider titles, so English queries only match through English keywords.
describe('Settings search with the shipped Chinese catalog', () => {
  beforeAll(async () => {
    await setRendererUiLanguage('zh')
  })

  afterAll(async () => {
    await setRendererUiLanguage('en')
  })
})

describe('getSettingsSearchTitleMatchRanges', () => {
  it('highlights all matched segments in mixed-script titles consistently with ranking', () => {
    // Japanese + Latin (issue #69502): unordered, spaced, prefix, and middle-Latin.
    expect(scoreSettingsSearch('url ペアリング', { title: 'ペアリングURL' })).toBe(780)
    expect(getSettingsSearchTitleMatchRanges('ペアリングURL', 'url ペアリング')).toEqual([
      { start: 0, end: 5 },
      { start: 5, end: 8 }
    ])
    expect(getSettingsSearchTitleMatchRanges('ペアリングURL', 'ペアリング URL')).toEqual([
      { start: 0, end: 5 },
      { start: 5, end: 8 }
    ])
    expect(getSettingsSearchTitleMatchRanges('ペアリングURL', 'u ペアリング')).toEqual([
      { start: 0, end: 5 },
      { start: 5, end: 6 }
    ])
    expect(getSettingsSearchTitleMatchRanges('ペアリングURL設定', 'url 設定')).toEqual([
      { start: 5, end: 8 },
      { start: 8, end: 10 }
    ])

    // Latin-prefix + CJK (including typo and multiple Latin spans separated by Kana).
    expect(getSettingsSearchTitleMatchRanges('URLペアリング', 'ペアリング url')).toEqual([
      { start: 0, end: 3 },
      { start: 3, end: 8 }
    ])
    expect(getSettingsSearchTitleMatchRanges('GitHubアカウント', 'githbu')).toEqual([
      { start: 0, end: 6 }
    ])
    expect(getSettingsSearchTitleMatchRanges('HTTPとHTTPS設定', 'https http')).toEqual([
      { start: 0, end: 4 },
      { start: 5, end: 10 }
    ])

    // Chinese + Latin and Korean + Latin.
    expect(getSettingsSearchTitleMatchRanges('配对URL', 'url 配对')).toEqual([
      { start: 0, end: 2 },
      { start: 2, end: 5 }
    ])
    expect(getSettingsSearchTitleMatchRanges('AI额度', '额度 ai')).toEqual([
      { start: 0, end: 2 },
      { start: 2, end: 4 }
    ])
    expect(getSettingsSearchTitleMatchRanges('페어링URL', 'url 페어링')).toEqual([
      { start: 0, end: 3 },
      { start: 3, end: 6 }
    ])

    // Turkish, NFD diacritics, NFD Kana, variation selectors, Cyrillic, surrogate Han, and separators.
    expect(getSettingsSearchTitleMatchRanges('ペアリングİD', 'id ペアリング')).toEqual([
      { start: 0, end: 5 },
      { start: 5, end: 7 }
    ])
    const nfdMixed = 'ペアリングCafe\u0301'
    expect(getSettingsSearchTitleMatchRanges(nfdMixed, 'cafe ペアリング')).toEqual([
      { start: 0, end: 5 },
      { start: 5, end: 10 }
    ])
    expect(getSettingsSearchTitleMatchRanges('か\u3099URL', 'url が')).toEqual([
      { start: 0, end: 2 },
      { start: 2, end: 5 }
    ])
    expect(getSettingsSearchTitleMatchRanges('漢\uFE00URL', 'url 漢\uFE00')).toEqual([
      { start: 0, end: 2 },
      { start: 2, end: 5 }
    ])
    expect(getSettingsSearchTitleMatchRanges('設定прокси', 'поркси 設定')).toEqual([
      { start: 0, end: 2 },
      { start: 2, end: 8 }
    ])
    expect(getSettingsSearchTitleMatchRanges('𠮷URL', 'url 𠮷')).toEqual([
      { start: 0, end: 2 },
      { start: 2, end: 5 }
    ])
    expect(getSettingsSearchTitleMatchRanges('UTF-8設定_URL', 'url 8')).toEqual([
      { start: 4, end: 5 },
      { start: 8, end: 11 }
    ])
  })
})

describe('Settings search ranking in English', () => {
  it('ranks AI Provider Accounts first for incremental, multi-word, and typo queries', () => {
    const sections = buildSettingsNavigationMetadata({
      isMac: true,
      isWindows: false,
      isWebClient: false,
      repos: []
    })
    const results = buildSettingsSearchResults(sections, () => undefined)
    for (const query of ['AI A', 'AI Ac', 'AI Accounts', 'accounts', 'ai acounts', 'aiprovider']) {
      const top = rankSettingsSearchResults(query, results)[0]
      expect(top?.section.id, query).toBe('accounts')
      expect(top?.isPane, query).toBe(true)
    }
  })
})
