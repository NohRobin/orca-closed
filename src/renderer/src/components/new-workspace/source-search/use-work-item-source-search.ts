import { useEffect, useMemo, useState } from 'react'
import { CaseSensitive, LoaderCircle, Search } from 'lucide-react'
import { getRepoExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { branchRefLabel, branchRefLabels } from '../../../../../shared/git/refs/branch-ref-label'
import {
  getBranchSearchRequest,
  getVisibleBranchResults,
  type SmartNameMode
} from '@/lib/work-items/smart-workspace-source-results'
import { resolveSmartWorkspaceCommandValue } from '../../../../../shared/new-workspace/smart-workspace-command-value'
import type { BaseRefSearchResult } from '../../../../../shared/repository/repo-types'
import { searchRuntimeRepoBaseRefDetails } from '@/runtime/source-control/references/runtime-repo-client'
import { useTranslate } from '@/i18n/use-translate'
import { getSmartWorkspaceNameModes } from './smart-workspace-localized-options'
import {
  SEARCH_DEBOUNCE_MS,
  RESULT_LIMIT,
  type RowEntry,
  type SmartWorkspaceNameFieldProps
} from '../name-field/smart-workspace-name-field-model'

export function useWorkItemSourceSearch(props: SmartWorkspaceNameFieldProps) {
  const {
    disabled = false,
    textOnly = false,
    branchesEnabled = true,
    repoBackedSourcesDisabled = false,
    value,
    repos,
    repoId
  } = props
  const selectedRepo =
    props.selectedRepo === undefined ? repos.find((repo) => repo.id === repoId) : props.selectedRepo
  const [storedMode, setMode] = useState<SmartNameMode>(textOnly ? 'text' : 'smart')
  const t = useTranslate()
  const availableModes = getSmartWorkspaceNameModes(t).filter(({ id }) =>
    textOnly ? id === 'text' : id !== 'branches' || (branchesEnabled && !repoBackedSourcesDisabled)
  )
  const mode =
    availableModes.find(({ id }) => id === storedMode)?.id ?? availableModes[0]?.id ?? 'text'
  const [debouncedQuery, setDebouncedQuery] = useState(value)
  const [commandValue, setCommandValue] = useState('')
  const [branches, setBranches] = useState<BaseRefSearchResult[]>([])
  const [branchesLoading, setBranchesLoading] = useState(false)
  const [branchResultsSource, setBranchResultsSource] = useState<{
    repoId: string
    query: string
  } | null>(null)
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(value), SEARCH_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [value])
  const branchSearchRequest = useMemo(
    () =>
      getBranchSearchRequest({
        disabled: disabled,
        branchesEnabled: branchesEnabled && !repoBackedSourcesDisabled,
        textOnly,
        mode,
        selectedRepoId: selectedRepo?.id ?? null,
        query: debouncedQuery,
        limit: RESULT_LIMIT
      }),
    [
      branchesEnabled,
      debouncedQuery,
      disabled,
      mode,
      repoBackedSourcesDisabled,
      selectedRepo?.id,
      textOnly
    ]
  )

  const selectedRepoHostId = selectedRepo ? getRepoExecutionHostId(selectedRepo) : null
  useEffect(() => {
    if (!branchSearchRequest || !selectedRepoHostId) {
      setBranches([])
      setBranchResultsSource(null)
      setBranchesLoading(false)
      return
    }
    let stale = false
    const { repoId, query, limit } = branchSearchRequest
    setBranchesLoading(true)
    void searchRuntimeRepoBaseRefDetails(selectedRepoHostId, repoId, query, limit)
      .then((results) => {
        if (!stale) {
          setBranches(results)
          setBranchResultsSource({ repoId, query })
        }
      })
      .catch(() => {
        if (!stale) {
          setBranches([])
          setBranchResultsSource(null)
        }
      })
      .finally(() => {
        if (!stale) {
          setBranchesLoading(false)
        }
      })
    return () => {
      stale = true
    }
  }, [
    branchSearchRequest,
    selectedRepoHostId,
    setBranches,
    setBranchResultsSource,
    setBranchesLoading
  ])

  const rows = useMemo(() => {
    const visible = getVisibleBranchResults({
      branches,
      mode,
      resultRepoId: branchResultsSource?.repoId ?? null,
      resultQuery: branchResultsSource?.query ?? null,
      selectedRepoId: selectedRepo?.id ?? null,
      value
    })
    const trimmed = value.trim()
    const result: RowEntry[] = []
    if (mode === 'smart' && trimmed) {
      result.push({ kind: 'use-name', value: 'use-name', name: trimmed })
    }
    if (mode === 'branches' || (mode === 'smart' && trimmed)) {
      if (
        mode === 'branches' &&
        trimmed &&
        !visible.some(
          (branch) =>
            branchRefLabel(branch.refName) === trimmed || branch.localBranchName === trimmed
        )
      ) {
        result.push({ kind: 'create-branch', value: 'create-branch', name: trimmed })
      }
      const labels = branchRefLabels(visible.map((branch) => branch.refName))
      for (const branch of visible) {
        result.push({
          kind: 'branch',
          value: `branch-${branch.refName}`,
          refName: branch.refName,
          localBranchName: branch.localBranchName,
          label: labels.get(branch.refName)
        })
      }
    }
    return result.slice(0, RESULT_LIMIT + 1)
  }, [branches, branchResultsSource, mode, selectedRepo?.id, value])
  const isQueryStale = value.trim().length > 0 && debouncedQuery.trim() !== value.trim()
  const resolvedCommandValue = resolveSmartWorkspaceCommandValue({
    currentValue: commandValue,
    rows,
    isQueryStale,
    sourceIntent: null
  })
  useEffect(() => {
    if (commandValue !== resolvedCommandValue) {
      setCommandValue(resolvedCommandValue)
    }
  }, [commandValue, resolvedCommandValue])
  const showSearchSpinner = branchesLoading && !rows.some((row) => row.kind === 'branch')
  return {
    disabled,
    textOnly,
    mode,
    setMode,
    availableModes,
    rows,
    isQueryStale,
    resolvedCommandValue,
    setCommandValue,
    showSearchSpinner,
    ActiveInputIcon: mode === 'text' ? CaseSensitive : showSearchSpinner ? LoaderCircle : Search
  }
}
export type WorkItemSourceSearch = ReturnType<typeof useWorkItemSourceSearch>
