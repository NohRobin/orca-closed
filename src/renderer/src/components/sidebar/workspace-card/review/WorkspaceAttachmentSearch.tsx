import { Input } from '@/components/ui/input'
import React, { useId } from 'react'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'

import { useTranslate } from '@/i18n/use-translate'
import { isScreenSubmitShortcut } from '@/lib/keyboard/screen-submit-shortcut'

import {
  parseWorkspaceAttachmentInput,
  type AttachmentInputKind
} from '../metadata/worktree-attachment-editing'
import { isWorkspaceAttachmentLinked } from './workspace-attachment-source-result'

import type { WorkspaceAttachmentComposerProps } from './WorkspaceAttachmentComposer'

export function WorkspaceAttachmentSearch({
  query,
  onQueryChange,
  kind,

  ...props
}: Omit<WorkspaceAttachmentComposerProps, 'onQueryChange'> & {
  query: string
  onQueryChange: (value: string) => void
  kind: AttachmentInputKind
}): React.JSX.Element {
  const t = useTranslate()
  const inputId = useId()
  const direct = parseWorkspaceAttachmentInput(query, kind)
  const linked = direct && isWorkspaceAttachmentLinked(props.items, direct)
  const error = props.error ?? (direct ? props.getScopeError(direct) : null)
  const add = (): void => {
    if (direct && !props.disabled && !linked && !error && props.onAdd(direct)) {
      onQueryChange('')
      props.inputRef.current?.focus()
    }
  }
  return (
    <div className="space-y-2">
      <label htmlFor={inputId} className="text-xs font-medium">
        {t('workspace.links.kind.gitea_pr', 'Gitea PR')}
      </label>
      <div className="flex items-center gap-1">
        <Input
          id={inputId}
          ref={props.inputRef}
          value={query}
          disabled={props.disabled}
          placeholder={t('workspace.links.giteaInput', 'PR number or Gitea URL')}
          aria-invalid={Boolean(error) || undefined}
          onChange={(event) => onQueryChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) {
              return
            }
            if (event.key === 'Escape' && query) {
              event.preventDefault()
              event.stopPropagation()
              onQueryChange('')
            } else if (isScreenSubmitShortcut(event)) {
              event.preventDefault()
              event.stopPropagation()
              props.onSave()
            } else if (event.key === 'Enter') {
              event.preventDefault()
              event.stopPropagation()
              add()
            }
          }}
        />
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!direct || props.disabled || Boolean(linked || error)}
          onClick={add}
        >
          <Plus />
          {linked
            ? t('workspace.links.linkedResult', 'Linked')
            : t('bots.sharedActions.add', 'Add')}
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}
