import { defineFixture } from '../../../component-fixtures/component-fixture'
import { GitSourceWikiLines } from './GitSourceWikiLines'

export const leftOut = defineFixture({
  width: 520,
  render: () => (
    <GitSourceWikiLines
      wiki={{
        pageCount: 2000,
        refreshedAt: '2026-01-02T03:04:05.000Z',
        leftOut: {
          pages: 103,
          oversizedPages: 1,
          images: 0,
          files: [
            { path: 'Huge.md', reason: 'file-size' },
            { path: 'archive/3001.md', reason: 'limit' }
          ]
        }
      }}
      docs={false}
      when={() => '10:00'}
    />
  ),
  interact: (frame) => {
    frame.querySelector('summary')?.click()
  }
})
