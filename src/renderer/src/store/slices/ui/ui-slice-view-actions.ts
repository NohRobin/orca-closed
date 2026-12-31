import {
  currentWindowKey,
  focusWindowByKey,
  isMainWindow
} from '@/lib/workspace/ownership/window-ownership-client'
import { routeAppViewToMainWindow } from '@/lib/workspace/ownership/route-app-view-to-main-window'
import type { UISlice, UISliceGet, UISliceSet } from './ui-slice-contract'
import { rewindHistoryIndexPastView } from './workspace-navigation-history'
import { isAutomationsHistoryEntry } from './automations-page-location'
import { appendAutomationsPageEntry } from './automations-page-history'
import { canShowRightSidebarForView } from '@/components/right-sidebar/visibility/right-sidebar-visibility'
import { selectRightSidebarOwnerWorktreeId } from '@/lib/workspace/creation/worktree-creation-surface'
import { omitRecordKeys } from '../worktrees/teardown/record-key-omission'

let lastWikiPanelRequest = 0

export function createUiViewActions(set: UISliceSet, get: UISliceGet): Partial<UISlice> {
  return {
    openActivityPage: () => {
      if (!isMainWindow()) {
        routeAppViewToMainWindow({ view: 'activity' })
        return
      }
      set((state) => ({
        activeView: 'activity',
        previousViewBeforeActivity:
          state.activeView === 'activity' ? state.previousViewBeforeActivity : state.activeView
      }))
    },
    closeActivityPage: () =>
      set((state) => ({
        activeView: state.previousViewBeforeActivity
      })),
    selectedAutomationId: null,
    setSelectedAutomationId: (id) => set({ selectedAutomationId: id }),
    pendingAutomationRunNavigation: null,
    setPendingAutomationRunNavigation: (navigation) =>
      set({ pendingAutomationRunNavigation: navigation }),
    automationsPageLocationRequest: null,
    setAutomationsPageLocationRequest: (location) =>
      set({ automationsPageLocationRequest: location }),
    recordAutomationsPageVisit: (location) => {
      // Why: replaying an entry must not record it again and truncate the forward stack.
      if (get().isNavigatingHistory) {
        set({ automationsPageNextVisitMode: 'push' })
        return
      }
      set((state) => ({
        ...appendAutomationsPageEntry(state, location, state.automationsPageNextVisitMode),
        automationsPageNextVisitMode: 'push'
      }))
    },
    automationsPageNextVisitMode: 'push',
    setAutomationsPageNextVisitMode: (mode) => set({ automationsPageNextVisitMode: mode }),
    automationsPageFocusTitleOnOpen: false,
    setAutomationsPageFocusTitleOnOpen: (value) => set({ automationsPageFocusTitleOnOpen: value }),
    openAutomationsPage: () => {
      if (!isMainWindow()) {
        routeAppViewToMainWindow({ view: 'automations' })
        return
      }
      const state = get()
      // Why: an open page already recorded its sub-page; a second sentinel would be a dead Back step.
      if (
        state.activeView !== 'automations' ||
        !isAutomationsHistoryEntry(state.worktreeNavHistory[state.worktreeNavHistoryIndex])
      ) {
        state.recordViewVisit('automations')
      }
      // Why: a bot's filter request is for the visit that set it, never a later ordinary open.
      set({
        automationsPageNextVisitMode: 'push',
        automationsPageFocusTitleOnOpen: true,
        automationsPageBotFilterRequest: null
      })
      set((state) => ({
        activeView: 'automations',
        previousViewBeforeAutomations:
          state.activeView === 'automations'
            ? state.previousViewBeforeAutomations
            : state.activeView
      }))
    },
    automationsPageBotFilterRequest: null,
    setAutomationsPageBotFilterRequest: (bot) => set({ automationsPageBotFilterRequest: bot }),
    closeAutomationsPage: () =>
      set((state) => ({
        activeView: state.previousViewBeforeAutomations,
        automationsPageBotFilterRequest: null,
        worktreeNavHistoryIndex: rewindHistoryIndexPastView(state, 'automations'),
        automationsPageNextVisitMode: 'push'
      })),
    openSpacePage: () => {
      get().recordFeatureInteraction?.('workspace-cleanup')
      if (typeof window !== 'undefined' && window.api?.workspaceSpace?.openWindow) {
        void window.api.workspaceSpace.openWindow()
        return
      }
      set((state) => ({
        activeView: 'space',
        previousViewBeforeSpace:
          state.activeView === 'space' ? state.previousViewBeforeSpace : state.activeView
      }))
      void get().hydrateWorkspaceSpaceFromCache?.()
    },
    closeSpacePage: () =>
      set((state) => ({
        activeView: state.previousViewBeforeSpace
      })),
    openSkillsPage: () => {
      if (!isMainWindow()) {
        routeAppViewToMainWindow({ view: 'skills' })
        return
      }
      get().recordViewVisit('skills')
      set((state) => ({
        activeView: 'skills',
        previousViewBeforeSkills:
          state.activeView === 'skills' ? state.previousViewBeforeSkills : state.activeView
      }))
    },
    closeSkillsPage: () =>
      set((state) => ({
        activeView: state.previousViewBeforeSkills,
        worktreeNavHistoryIndex: rewindHistoryIndexPastView(state, 'skills')
      })),
    wikiCitationNavigation: null,
    openWikiPage: (citation) => {
      if (!isMainWindow()) {
        routeAppViewToMainWindow({
          view: 'wiki',
          ...(citation && {
            wikiCitationNavigation: { ...citation, sourceWindowKey: currentWindowKey() }
          })
        })
        return
      }
      get().recordViewVisit('wiki')
      set((state) => ({
        activeView: 'wiki',
        wikiCitationNavigation: citation ?? null,
        previousViewBeforeWiki:
          state.activeView === 'wiki' ? state.previousViewBeforeWiki : state.activeView
      }))
    },
    closeWikiPage: () => {
      const sourceWindowKey = get().wikiCitationNavigation?.sourceWindowKey
      set((state) => ({
        activeView: state.previousViewBeforeWiki,
        wikiCitationNavigation: null,
        worktreeNavHistoryIndex: rewindHistoryIndexPastView(state, 'wiki')
      }))
      if (sourceWindowKey) {
        void focusWindowByKey(sourceWindowKey).catch(() => {})
      }
    },
    wikiPanelLinkByWorkspace: {},
    openWikiPanel: (citation) => {
      const state = get()
      const workspaceId = selectRightSidebarOwnerWorktreeId(state)
      if (
        !workspaceId ||
        state.settings?.showWikiButton === false ||
        !canShowRightSidebarForView(state.activeView)
      ) {
        state.openWikiPage(citation)
        return
      }
      const link = { ...citation, request: ++lastWikiPanelRequest }
      set((s) => ({
        wikiPanelLinkByWorkspace: { ...s.wikiPanelLinkByWorkspace, [workspaceId]: link }
      }))
      state.setRightSidebarTab('wiki')
      state.setRightSidebarOpen(true)
    },
    leaveWikiPanelLink: (workspaceId) =>
      set((s) => ({
        wikiPanelLinkByWorkspace: omitRecordKeys(s.wikiPanelLinkByWorkspace, new Set([workspaceId]))
      })),
    botTemplateSelected: null,
    selectBotTemplate: (templateId) => set({ botTemplateSelected: templateId }),
    openSkillShare: (shareId) => {
      get().recordViewVisit('skills')
      set((state) => ({
        activeView: 'skills',
        previousViewBeforeSkills:
          state.activeView === 'skills' ? state.previousViewBeforeSkills : state.activeView,
        pendingSkillShareId: shareId
      }))
    },
    clearPendingSkillShare: () => set({ pendingSkillShareId: null }),
    openSkillsSharedLinks: () => {
      get().recordViewVisit('skills')
      set((state) => ({
        activeView: 'skills',
        previousViewBeforeSkills:
          state.activeView === 'skills' ? state.previousViewBeforeSkills : state.activeView,
        pendingSkillsSharedView: true
      }))
    },
    clearPendingSkillsSharedView: () => set({ pendingSkillsSharedView: false }),
    closeArtifactsPage: () =>
      set((state) => ({
        activeView: state.previousViewBeforeArtifacts,
        worktreeNavHistoryIndex: rewindHistoryIndexPastView(state, 'artifacts')
      })),
    openPluginsPage: () => {
      if (!isMainWindow()) {
        routeAppViewToMainWindow({ view: 'plugins' })
        return
      }
      set((state) => ({
        activeView: 'plugins',
        previousViewBeforePlugins:
          state.activeView === 'plugins' ? state.previousViewBeforePlugins : state.activeView
      }))
    },
    closePluginsPage: () =>
      set((state) => ({
        activeView: state.previousViewBeforePlugins
      })),
    setNewWorkspaceDraft: (draft) => set({ newWorkspaceDraft: draft }),
    clearNewWorkspaceDraft: () => set({ newWorkspaceDraft: null })
  }
}
