import { preserveAgentAuthBeforeRestart } from '../providers/accounts/agent-auth-restart-preservation'
import type { Store } from '../persistence/loading-store/store'

// Save agent auth before checkpointing the store on desktop and headless restarts.
export async function preserveStateBeforeUpdateRestart({
  store
}: {
  store: Pick<Store, 'flushPendingOrThrowAsync'>
}): Promise<void> {
  await preserveAgentAuthBeforeRestart({ store })
  await store.flushPendingOrThrowAsync({ fullCheckpoint: true })
}
