const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')

const PACKAGE_JSON_PATH = resolve(__dirname, '../../../package.json')

/** `version` stays plain semver for comparisons; `releaseVersion` is the closed-network build people see. */
function parseReleaseVersion({ version, releaseVersion }) {
  const suffix =
    typeof releaseVersion === 'string' && releaseVersion.startsWith(version)
      ? releaseVersion.slice(version.length)
      : ''
  if (!/^-closed\.[1-9]\d*$/.test(suffix)) {
    throw new Error(
      `package.json releaseVersion must be "${version}-closed.<number>", got "${releaseVersion}"`
    )
  }
  return releaseVersion
}

function resolveReleaseVersion() {
  return parseReleaseVersion(JSON.parse(readFileSync(PACKAGE_JSON_PATH, 'utf8')))
}

function assertReleaseTag(tag, releaseVersion = resolveReleaseVersion()) {
  if (tag !== `v${releaseVersion}`) {
    throw new Error(
      `Release tag "${tag}" does not match package.json releaseVersion "${releaseVersion}" (expected "v${releaseVersion}")`
    )
  }
}

module.exports = { assertReleaseTag, parseReleaseVersion, resolveReleaseVersion }

if (require.main === module) {
  try {
    const releaseVersion = resolveReleaseVersion()
    const tag = process.argv[2] || `v${releaseVersion}`
    assertReleaseTag(tag, releaseVersion)
    process.stdout.write(`version=${releaseVersion}\ntag=${tag}\n`)
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exit(1)
  }
}
