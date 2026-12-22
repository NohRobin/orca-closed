/** External cloud skill package downloads are disabled; only explicitly configured local/internal origins apply in dev. */
export function skillPackageDownloadOrigins(allowConfiguredOrigins: boolean): string[] {
  const origins: string[] = []
  if (allowConfiguredOrigins && process.env.ORCA_SKILL_PACKAGE_DOWNLOAD_ORIGINS) {
    origins.push(
      ...process.env.ORCA_SKILL_PACKAGE_DOWNLOAD_ORIGINS.split(',')
        .map((origin) => origin.trim())
        .filter(Boolean)
    )
  }
  return [...new Set(origins)]
}
