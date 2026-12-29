import { defineFixture } from '../../component-fixtures/component-fixture'
import { WikiLeftOutNote } from './WikiLeftOutNote'

export const searching = defineFixture({
  width: 288,
  render: () => <WikiLeftOutNote wikis={[{ leftOutPages: 103, leftOutOversized: 1 }]} searching />
})

export const olderDownload = defineFixture({
  width: 288,
  render: () => <WikiLeftOutNote wikis={[{ leftOutPages: 12 }]} searching={false} />
})
