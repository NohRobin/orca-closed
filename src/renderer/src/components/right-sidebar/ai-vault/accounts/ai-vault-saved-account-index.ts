import type { GlobalSettings } from '../../../../../../shared/settings/global-settings-types'
import { normalizeRuntimePathForComparison } from '../../../../../../shared/file-access/cross-platform-path'
import { structuralValuesEqual } from '../../../../../../shared/collections/structural-value-equality'
import { accountRuntimeScope } from './ai-vault-account-binding'
import type { NativeAccountEvidence } from './ai-vault-native-account-index'

export type SessionAccountSettings = Pick<GlobalSettings, 'claudeManagedAccounts'>
type Saved = {
  id: string
  email: string
  proof: string
}
export const accountAddress = (scope: string, value: string): string =>
  JSON.stringify([scope, value])
export function firstAccount<K, V>(map: Map<K, V>, key: K, value: V): void {
  if (!map.has(key)) {
    map.set(key, value)
  }
}
export function appendAccount<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const entries = map.get(key)
  if (entries) {
    entries.push(value)
  } else {
    map.set(key, [value])
  }
}

export class SavedAccountIndex {
  readonly paths = new Map<string, Saved>()
  readonly topology = new Map<string, string[]>()
  readonly proofs = new Map<string, string[]>()
  readonly orders = new Map<string, number[]>()
  private readonly pairs = new WeakMap<SavedAccountIndex, SavedAccountComparison>()

  constructor(settings: SessionAccountSettings | null) {
    for (const account of settings?.claudeManagedAccounts ?? []) {
      const scope = accountRuntimeScope(account.managedAuthRuntime, account.wslDistro)
      const paths = [account.managedAuthPath, account.wslLinuxAuthPath]
        .filter((path): path is string => !!path)
        .map(normalizeRuntimePathForComparison)
      const saved: Saved = {
        id: account.id,
        email: account.email,
        proof: JSON.stringify([
          account.id,
          scope,
          paths,
          account.email,
          account.lastAuthenticatedAt,
          account.authMethod,
          account.organizationUuid
        ])
      }
      for (const path of paths) {
        firstAccount(this.paths, accountAddress(scope, path), saved)
      }
      appendAccount(this.topology, scope, JSON.stringify([account.id, paths]))
      appendAccount(this.proofs, account.id, saved.proof)
      appendAccount(this.orders, account.id, account.updatedAt)
    }
    for (const entries of this.topology.values()) {
      entries.sort()
    }
  }

  compare(other: SavedAccountIndex): SavedAccountComparison {
    let pair = this.pairs.get(other)
    if (!pair) {
      pair = new SavedAccountComparison(this, other)
      this.pairs.set(other, pair)
    }
    return pair
  }
}

type Slot = 'paths' | 'topology' | 'proofs' | 'orders'
const emptyProofs: readonly string[] = []
export class SavedAccountComparison {
  private readonly slots = new Map<Slot, Map<string, boolean>>()
  private readonly evidence = new WeakMap<NativeAccountEvidence, Map<string, boolean>>()
  constructor(
    private readonly left: SavedAccountIndex,
    private readonly right: SavedAccountIndex
  ) {}

  same(slot: Slot, key: string): boolean {
    let results = this.slots.get(slot)
    if (!results) {
      results = new Map()
      this.slots.set(slot, results)
    }
    let equal = results.get(key)
    if (equal === undefined) {
      equal =
        slot === 'paths'
          ? structuralValuesEqual(this.left.paths.get(key)?.proof, this.right.paths.get(key)?.proof)
          : structuralValuesEqual(
              this.left[slot].get(key) ?? emptyProofs,
              this.right[slot].get(key) ?? emptyProofs
            )
      results.set(key, equal)
    }
    return equal
  }

  sameEdges(evidence: NativeAccountEvidence, key: string, compare: () => boolean): boolean {
    let results = this.evidence.get(evidence)
    if (!results) {
      results = new Map()
      this.evidence.set(evidence, results)
    }
    let equal = results.get(key)
    if (equal === undefined) {
      equal = compare()
      results.set(key, equal)
    }
    return equal
  }
}
