import { isBrowserCdpLabPartition } from '../../../../shared/browser/runtime/browser-cdp-lab'
import type { BrowserSessionProfile } from '../../../../shared/browser/workspaces/browser-workspace-types'

/** Profiles by id, with lazy partition and session indexes invalidated on mutation. */
export class BrowserSessionProfileMap extends Map<string, BrowserSessionProfile> {
  private idsBySession: WeakMap<Electron.Session, string | null> | null = null
  private idsByPartition: Map<string, string> | null = null

  override set(id: string, profile: BrowserSessionProfile): this {
    this.idsByPartition = null
    this.idsBySession = null
    return super.set(id, profile)
  }

  setDefault(partition: string, source: BrowserSessionProfile['source']): void {
    this.set('default', { id: 'default', scope: 'default', partition, label: 'Default', source })
  }

  /** Routed pages use a session of their own, which has none of the direct connection lab's limits. */
  canRoute(id: string): boolean {
    return this.has(id) && !isBrowserCdpLabPartition(id)
  }

  put(id: string, profile: BrowserSessionProfile | null): void {
    if (profile) {
      this.set(id, profile)
    } else {
      this.delete(id)
    }
  }

  override delete(id: string): boolean {
    this.idsByPartition = null
    this.idsBySession = null
    return super.delete(id)
  }

  override clear(): void {
    this.idsByPartition = null
    this.idsBySession = null
    super.clear()
  }

  invalidateSessionIndex(): void {
    this.idsBySession = null
  }

  idForSession(
    candidate: Electron.Session,
    fromPartition: (partition: string) => Electron.Session,
    isDeferred?: (partition: string) => boolean
  ): string | null {
    const cached = this.idsBySession?.get(candidate)
    if (cached !== undefined) {
      return cached
    }
    let id: string | null = null
    for (const profile of this.values()) {
      if (isDeferred?.(profile.partition)) {
        continue
      }
      if (fromPartition(profile.partition) === candidate) {
        id = profile.id
        break
      }
    }
    this.idsBySession ??= new WeakMap()
    this.idsBySession.set(candidate, id)
    return id
  }

  idForPartition(partition: string): string | null {
    if (!this.idsByPartition) {
      const ids = new Map<string, string>()
      for (const profile of this.values()) {
        // The first profile listed with a partition owns it, as the scan this replaces found.
        if (!ids.has(profile.partition)) {
          ids.set(profile.partition, profile.id)
        }
      }
      this.idsByPartition = ids
    }
    return this.idsByPartition.get(partition) ?? null
  }
}
