export type GithubReleaseAsset = { version: string; url: string; sha256: string; bytes: number }

export async function githubLatestReleaseAsset(_input: {
  label: string
  repo: string
  version: (tag: string) => string | null
  asset: string
  checksums: string
  signal?: AbortSignal
}): Promise<GithubReleaseAsset | null> {
  return null
}
