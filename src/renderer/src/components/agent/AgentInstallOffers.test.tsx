// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { TooltipProvider } from '@/components/ui/tooltip'

import type { ManagedRuntimeInstallObservation } from '@/runtime/hosts/installation/use-managed-runtime-install'
import type { ManagedRuntimeInstallState } from '../../../../shared/agent-launch/installation/managed-runtime-install'
import type { Bot } from '../../../../shared/bot-types'

import { AgentLaunchPicker } from './AgentLaunchPicker'

import { createAgentPickerInventorySource } from './agent-picker-inventory-source'
import { ProjectedAgentMenuItems } from './launch-menu/AgentMenuItems'
import { BotNewChatMenuItems } from '../bots/BotNewChatMenuItems'

const mockUseManagedRuntimeInstall =
  vi.fn<(target: unknown, agent: string, shown: boolean) => ManagedRuntimeInstallObservation>()
const mockInstallManagedRuntime = vi.fn<(...args: unknown[]) => Promise<void>>(async () => {})

vi.mock('@/runtime/hosts/installation/use-managed-runtime-install', () => ({
  useManagedRuntimeInstall: (target: unknown, agent: string, shown: boolean) =>
    mockUseManagedRuntimeInstall(target, agent, shown)
}))

vi.mock('@/runtime/hosts/installation/managed-runtime-install-status', () => ({
  installManagedRuntime: (...args: unknown[]) => mockInstallManagedRuntime(...args),
  cancelManagedRuntimeInstall: vi.fn(async () => {}),
  removeManagedRuntime: vi.fn(async () => {})
}))

vi.mock('../bots/use-bot-new-chat-launch', () => ({
  useBotNewChatLaunch: () => ({
    startSideChat: vi.fn()
  })
}))

const activeObservation = (agent: string): ManagedRuntimeInstallObservation => {
  const state: ManagedRuntimeInstallState = {
    agent,
    revision: 1,
    available: true,
    version: '1.0.0',
    downloadBytes: 12_000_000,
    installedVersion: null,
    installedCurrent: false,
    canRemove: false,
    source: null,
    operation: null
  }
  return {
    kind: 'active',
    subject: { target: { kind: 'local' }, runtimeId: null, agent },
    snapshot: { kind: 'known', state },
    removable: false
  }
}

beforeEach(() => {
  mockUseManagedRuntimeInstall.mockReset()
  mockInstallManagedRuntime.mockReset()
  mockInstallManagedRuntime.mockResolvedValue(undefined)
  mockUseManagedRuntimeInstall.mockReturnValue({ kind: 'inactive' })
})

afterEach(cleanup)

it('does not render install offers or empty search copy beneath a detection error in the + menu', () => {
  mockUseManagedRuntimeInstall.mockImplementation((_target, agent, shown) =>
    shown ? activeObservation(agent) : { kind: 'inactive' }
  )
  const inventory = createAgentPickerInventorySource([])
  render(
    <DropdownMenu open modal={false}>
      <DropdownMenuTrigger>Open</DropdownMenuTrigger>
      <DropdownMenuContent>
        <ProjectedAgentMenuItems
          model={{
            state: 'settled',
            rows: [],
            detection: {
              detectedIds: null,
              isLoading: false,
              detectionFailed: true,
              isRefreshing: false,
              needsServerUpdate: false,
              refresh: async () => []
            }
          }}
          pickerInventory={inventory}
          runLaunch={vi.fn()}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  )

  expect(screen.getByText('Couldn’t list terminal agents for this workspace')).toBeTruthy()
  expect(screen.queryByText('No agents detected')).toBeNull()
  expect(screen.queryByText('No agents match your search.')).toBeNull()
  expect(screen.queryByText('Claude')).toBeNull()
})

it('says why a relayed WSL host cannot list its agents instead of the generic failure', () => {
  render(
    <DropdownMenu open modal={false}>
      <DropdownMenuTrigger>Open</DropdownMenuTrigger>
      <DropdownMenuContent>
        <ProjectedAgentMenuItems
          model={{
            state: 'settled',
            rows: [],
            detection: {
              detectedIds: null,
              isLoading: false,
              detectionFailed: true,
              isRefreshing: false,
              needsServerUpdate: false,
              hostUnavailableReason: 'This WSL host is stopped. Start it in Orca on hostbox.',
              refresh: async () => []
            }
          }}
          pickerInventory={createAgentPickerInventorySource([])}
          runLaunch={vi.fn()}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  )

  expect(screen.getByText('This WSL host is stopped. Start it in Orca on hostbox.')).toBeTruthy()
  expect(screen.queryByText('Couldn’t list terminal agents for this workspace')).toBeNull()
})

it('reads as checking, not failed, while a relayed WSL host’s machine is still being reached', () => {
  render(
    <DropdownMenu open modal={false}>
      <DropdownMenuTrigger>Open</DropdownMenuTrigger>
      <DropdownMenuContent>
        <ProjectedAgentMenuItems
          model={{
            state: 'settled',
            rows: [],
            detection: {
              detectedIds: null,
              isLoading: false,
              detectionFailed: true,
              isRefreshing: false,
              needsServerUpdate: false,
              hostChecking: true,
              refresh: async () => []
            }
          }}
          pickerInventory={createAgentPickerInventorySource([])}
          runLaunch={vi.fn()}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  )

  expect(screen.getByText('Checking this host…')).toBeTruthy()
  expect(screen.queryByText('Couldn’t list terminal agents for this workspace')).toBeNull()
})

it('omits misleading chat setup Install rows in AgentLaunchPicker when managed runtime is inactive', async () => {
  const onPick = vi.fn()
  render(
    <TooltipProvider>
      <AgentLaunchPicker
        model={{
          state: 'settled',
          rows: [{ kind: 'chat', agent: 'claude', setup: true }],
          detection: {
            detectedIds: [],
            isLoading: false,
            detectionFailed: false,
            isRefreshing: false,
            needsServerUpdate: false,
            refresh: async () => []
          }
        }}
        entries={[]}
        agent={null}
        onPick={onPick}
      />
    </TooltipProvider>
  )

  const trigger = screen.getByRole('button', { name: 'Select agent' })
  await act(async () => {
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false })
  })

  // The open menu's body loads apart from the trigger.
  expect(await screen.findByText('No agents detected')).toBeTruthy()
  expect(screen.queryByText('Claude')).toBeNull()
  expect(screen.queryByText('Install')).toBeNull()
  expect(screen.queryByText('Agent settings…')).toBeNull()
})

it('omits install offers for teammate shared bots even when model has a chat setup row', () => {
  const bot: Bot = {
    id: 'shared',
    name: 'Shared',
    hostId: 'local',
    folder: 'shared',
    folderWorkspaceId: 'fw-shared',
    agent: 'claude',
    avatar: null,
    paused: false,
    notifications: { needsPermission: true, taskComplete: true, couldNotFinish: true },
    members: [],
    chatSessionId: 'shared-chat',
    createdAt: 0,
    updatedAt: 0
  }
  render(
    <DropdownMenu open modal={false}>
      <DropdownMenuTrigger>Open</DropdownMenuTrigger>
      <DropdownMenuContent>
        <BotNewChatMenuItems
          bot={bot}
          offers={{
            agents: [],
            searchAgents: [],
            workspaceTabs: 'teammate'
          }}
          model={{
            state: 'settled',
            rows: [{ kind: 'chat', agent: 'claude', setup: true }],
            detection: {
              detectedIds: [],
              isLoading: false,
              detectionFailed: false,
              isRefreshing: false,
              needsServerUpdate: false,
              refresh: async () => []
            }
          }}
          runLaunch={vi.fn()}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  )

  expect(screen.queryByText('New Home Chat')).toBeNull()
  expect(screen.getByText('No agents detected')).toBeTruthy()
  expect(screen.queryByText('Claude')).toBeNull()
})
