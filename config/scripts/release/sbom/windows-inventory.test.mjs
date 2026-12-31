import { describe, expect, it } from 'vitest'
import { archiveFiles } from './windows-inventory.mjs'

describe('archiveFiles', () => {
  it('passes host-separator internal paths to statFile and extractFile while normalizing public locations', () => {
    const entries = new Map([
      ['out', { stat: { files: {} } }],
      ['out\\main\\main-runtime.js', { stat: { size: 12 }, bytes: Buffer.from('main-runtime') }],
      [
        'out\\main\\native.node',
        { stat: { size: 8, unpacked: true }, bytes: Buffer.from('native') }
      ],
      ['out\\main\\link.js', { stat: { link: 'target.js' } }],
      ['out/preload/index.js', { stat: { size: 7 }, bytes: Buffer.from('preload') }]
    ])
    const statPaths = []
    const extractPaths = []
    const asar = {
      listPackage() {
        return [
          '\\out',
          '\\out\\main\\main-runtime.js',
          '\\out\\main\\native.node',
          '\\out\\main\\link.js',
          '/out/preload/index.js'
        ]
      },
      statFile(_archivePath, internalPath) {
        statPaths.push(internalPath)
        const record = entries.get(internalPath)
        if (!record) {
          throw new Error(`Missing asar entry: ${internalPath}`)
        }
        return record.stat
      },
      extractFile(_archivePath, internalPath) {
        extractPaths.push(internalPath)
        const record = entries.get(internalPath)
        if (!record?.bytes) {
          throw new Error(`Cannot extract asar entry: ${internalPath}`)
        }
        return record.bytes
      }
    }

    const found = [...archiveFiles(asar, 'C:\\orca\\resources\\app.asar')].map((item) => ({
      location: item.location,
      content: item.read().toString('utf8')
    }))

    expect(statPaths).toEqual([
      'out',
      'out\\main\\main-runtime.js',
      'out\\main\\native.node',
      'out\\main\\link.js',
      'out/preload/index.js'
    ])
    expect(extractPaths).toEqual(['out\\main\\main-runtime.js', 'out/preload/index.js'])
    expect(found).toEqual([
      { location: 'resources/app.asar/out/main/main-runtime.js', content: 'main-runtime' },
      { location: 'resources/app.asar/out/preload/index.js', content: 'preload' }
    ])
  })
})
