import { afterEach, describe, expect, it } from 'vitest'
import { setRendererUiLanguage } from '@/i18n/i18n'
import { HOST_COPY } from '../../../../shared/host-copy/host-copy'
import { hostCopyMessageText, hostCopyStatusRowText } from './host-copy-text'

const PROVIDER_FRAME = { kind: 'unknown_content', payload: { head: '{}' } }

describe('fixed journal and command sentences', () => {
  afterEach(async () => {
    await setRendererUiLanguage('en')
  })

  it('keeps the English hosts stored and sent before', () => {
    expect(HOST_COPY.claudeUnrenderableContent).toBe('Claude sent content Orca cannot display yet')
    expect(HOST_COPY.commandNotStarted).toBe('The command has not started yet.')
  })

  it('reads the fallback row in the UI language', async () => {
    const fallbackRow = { text: HOST_COPY.claudeUnrenderableContent, providerFrame: PROVIDER_FRAME }
    expect(hostCopyStatusRowText(fallbackRow)).toBe(HOST_COPY.claudeUnrenderableContent)
    await setRendererUiLanguage('zh-Hant')
    expect(hostCopyStatusRowText(fallbackRow)).toBe('Claude 傳送了 Orca 目前還無法顯示的內容')
  })

  it('leaves every other status row as the host wrote it', async () => {
    await setRendererUiLanguage('zh-Hant')
    // The same words outside their row: an agent's own text, or another tone.
    expect(hostCopyStatusRowText({ text: HOST_COPY.claudeUnrenderableContent })).toBeNull()
    expect(hostCopyStatusRowText({ text: 'Claude is thinking', tone: 'warning' })).toBeNull()
  })

  it('reads the not-started command reply and passes other replies through', async () => {
    await setRendererUiLanguage('zh-Hant')
    expect(hostCopyMessageText(HOST_COPY.commandNotStarted)).toBe('命令尚未開始執行。')
    expect(hostCopyMessageText('Compaction failed: context too small')).toBe(
      'Compaction failed: context too small'
    )
  })
})
