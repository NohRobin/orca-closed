import { getActiveOrcaProfileAccount } from '../orca-profiles/cloud-auth/active-team-capabilities'
import type { Store } from '../persistence/loading-store/store'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import {
  loadBotSubsystems,
  loadedBotSubsystems,
  whenBotSubsystemsLoaded,
  type BotSubsystemsModule
} from '../runtime/construction/bot-subsystems-slot'
import {
  DeferredAutomationService,
  type AutomationServiceHandle
} from './deferred-automation-service'

type ProfileStore = Pick<
  Store,
  | 'getBots'
  | 'listAutomations'
  | 'listAutomationRuns'
  | 'getRepos'
  | 'getFolderWorkspaces'
  | 'getAllWorktreeMeta'
  | 'getAllWorktreeMetaForHost'
>

function signedInToOrcaCloud(): boolean {
  return getActiveOrcaProfileAccount() !== null
}

/** Anything the bot subsystems would act on at startup; with none, they load on first demand. */
export async function profileUsesBotSubsystems(store: ProfileStore): Promise<boolean> {
  return (
    store.getBots().length > 0 ||
    store.listAutomations().length > 0 ||
    store.listAutomationRuns().length > 0 ||
    signedInToOrcaCloud()
  )
}

/** Before the runtime is built, so a profile that uses them installs them in startup order. */
export async function loadBotSubsystemsForProfile(
  store: ProfileStore,
  always: boolean
): Promise<void> {
  if (always || (await profileUsesBotSubsystems(store))) {
    await loadBotSubsystems()
  }
}

function demandBotSubsystems(): void {
  loadBotSubsystems().catch((error: unknown) => {
    console.warn('[bots] could not load the bot subsystems', error)
  })
}

export function demandBotSubsystemsIfSignedIn(): void {
  if (!loadedBotSubsystems() && signedInToOrcaCloud()) {
    demandBotSubsystems()
  }
}

/** The first bot or automation loads what a deferred profile left out. */
function loadBotSubsystemsOnDemand(store: ProfileStore, runtime: OrcaRuntimeService): void {
  const stops = [
    runtime.onBotsWritten(demandBotSubsystems),
    runtime.onClientEvent(
      (event) => {
        if (event.type === 'automationsChanged' && store.listAutomations().length > 0) {
          demandBotSubsystems()
        }
      },
      { consumesTerminalSideEffects: false }
    )
  ]
  whenBotSubsystemsLoaded(() => {
    stops.forEach((stop) => stop())
  })
}

/** The scheduler now for a profile that uses the bot subsystems, else made when they load on demand. */
export function desktopAutomationService(
  runtime: OrcaRuntimeService,
  options: Parameters<BotSubsystemsModule['createRuntimeAutomationService']>[0]
): AutomationServiceHandle {
  const loaded = loadedBotSubsystems()
  if (loaded) {
    return loaded.createRuntimeAutomationService(options)
  }
  const deferred = new DeferredAutomationService()
  runtime.deferAutomationService(deferred)
  whenBotSubsystemsLoaded(({ createRuntimeAutomationService }) => {
    if (!deferred.isStopped) {
      deferred.attach(createRuntimeAutomationService(options))
    }
  })
  loadBotSubsystemsOnDemand(options.store, runtime)
  return deferred
}
