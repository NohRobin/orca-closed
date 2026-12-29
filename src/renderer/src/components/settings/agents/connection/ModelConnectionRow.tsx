import type React from 'react'
import { Circle, CircleCheck, CircleX } from 'lucide-react'
import {
  MODEL_CONNECTION_STEPS,
  type ModelConnectionAgent,
  type ModelConnectionStep
} from '../../../../../../shared/model-connection/model-connection-check'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { useTranslate } from '@/i18n/use-translate'
import type { Translate } from '@/i18n/use-translate'
import { SettingsRow } from '../../form-controls/SettingsFormControls'
import { modelConnectionProblemText, modelConnectionStepLabel } from './model-connection-copy'
import type { ModelConnectionCheckState } from './use-model-connection-check'

type StepStatus = 'passed' | 'running' | 'failed' | 'waiting'

function stepStatus(step: ModelConnectionStep, state: ModelConnectionCheckState): StepStatus {
  if (state.phase === 'idle') {
    return 'waiting'
  }
  const at = state.phase === 'running' ? state : state.result
  if ('status' in at && at.status !== 'failed') {
    return at.status === 'passed' ? 'passed' : 'waiting'
  }
  const current = at.step
  const distance = MODEL_CONNECTION_STEPS.indexOf(step) - MODEL_CONNECTION_STEPS.indexOf(current)
  if (distance !== 0) {
    return distance < 0 ? 'passed' : 'waiting'
  }
  return state.phase === 'running' ? 'running' : 'failed'
}

function StepIcon({ status }: { status: StepStatus }): React.JSX.Element {
  switch (status) {
    case 'passed':
      return <CircleCheck aria-hidden className="size-3.5 shrink-0 text-status-success" />
    case 'failed':
      return <CircleX aria-hidden className="size-3.5 shrink-0 text-destructive" />
    case 'running':
      return <LoadingSpinner className="size-3.5" />
    case 'waiting':
      return <Circle aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
  }
}

function statusLabel(status: StepStatus, t: Translate): string {
  switch (status) {
    case 'passed':
      return t('settings.agents.modelConnection.statusPassed', 'OK')
    case 'failed':
      return t('settings.agents.modelConnection.statusFailed', 'Failed')
    case 'running':
      return t('settings.agents.modelConnection.statusRunning', 'Checking…')
    case 'waiting':
      return t('settings.agents.modelConnection.statusWaiting', 'Not checked')
  }
}

export function ModelConnectionRow({
  agent,
  label,
  state,
  onCheck,
  onCancel
}: {
  agent: ModelConnectionAgent
  label: string
  state: ModelConnectionCheckState
  onCheck: () => void
  onCancel: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const running = state.phase === 'running'
  const result = state.phase === 'done' ? state.result : null
  return (
    <SettingsRow
      label={label}
      alignTop
      control={
        running ? (
          <Button size="sm" variant="outline" onClick={onCancel}>
            {t('settings.agents.modelConnection.cancel', 'Cancel')}
          </Button>
        ) : (
          <Button
            size="sm"
            variant="outline"
            onClick={onCheck}
            aria-label={t(
              'settings.agents.modelConnection.checkAgent',
              'Check the {{agent}} connection',
              { agent: label }
            )}
          >
            {t('settings.agents.modelConnection.check', 'Check connection')}
          </Button>
        )
      }
      note={
        state.phase === 'idle' ? null : (
          <div role="status" className="space-y-2 pt-1 text-xs">
            {result?.status === 'canceled' ? (
              <p className="text-muted-foreground">
                {t('settings.agents.modelConnection.canceled', 'The check was canceled.')}
              </p>
            ) : (
              <ol className="space-y-1.5">
                {MODEL_CONNECTION_STEPS.map((step) => {
                  const status = stepStatus(step, state)
                  return (
                    <li key={step} className="flex items-start gap-2">
                      <span className="mt-px">
                        <StepIcon status={status} />
                      </span>
                      <div className="min-w-0 space-y-0.5">
                        <p>
                          {modelConnectionStepLabel(step, t)}{' '}
                          <span className="text-muted-foreground">{statusLabel(status, t)}</span>
                        </p>
                        {result?.status === 'failed' && result.step === step ? (
                          <p className="select-text text-muted-foreground">
                            {modelConnectionProblemText(agent, result.problem, t)}
                          </p>
                        ) : null}
                      </div>
                    </li>
                  )
                })}
              </ol>
            )}
          </div>
        )
      }
    />
  )
}
