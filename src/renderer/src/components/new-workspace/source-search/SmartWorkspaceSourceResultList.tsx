import React from 'react'

import { CommandGroup, CommandItem, CommandList } from '@/components/ui/command'
import { useTranslate } from '@/i18n/use-translate'

import { RowIcon, RowLabel } from './smart-workspace-source-row-content'
import type { RowEntry } from '../name-field/smart-workspace-name-field-model'
import type { WorkItemSourceSearch } from './use-work-item-source-search'
export function SmartWorkspaceSourceResultList({
  model,
  onSelect
}: {
  model: WorkItemSourceSearch
  onSelect: (row: RowEntry) => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <CommandList className="!max-h-none min-h-0 flex-1">
      {model.showSearchSpinner && !model.rows.length ? (
        <div className="h-8 animate-pulse rounded bg-muted/40" />
      ) : !model.rows.length ? (
        <div className="px-3 py-6 text-center text-xs text-muted-foreground">
          {model.mode === 'branches'
            ? t(
                'auto.components.new.workspace.smart.workspace.empty.hint.80e7791c93',
                'No matching branches.'
              )
            : t(
                'auto.components.new.workspace.smart.workspace.empty.hint.42997fb707',
                'Start typing to create a name or find a source.'
              )}
        </div>
      ) : (
        <CommandGroup>
          {model.rows.map((row) => (
            <CommandItem
              selection="palette"
              key={row.value}
              value={row.value}
              onSelect={() => onSelect(row)}
              density="workspace"
              emphasis={row.kind === 'branch' ? 'default' : 'pinned'}
            >
              <RowIcon row={row} />
              <RowLabel row={row} />
            </CommandItem>
          ))}
        </CommandGroup>
      )}
    </CommandList>
  )
}
