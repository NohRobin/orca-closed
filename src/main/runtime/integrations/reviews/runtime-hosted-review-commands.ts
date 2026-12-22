import type { Repo } from '../../../../shared/repository/repo-types'
import {
  type CreateHostedReviewInput,
  type CreateHostedReviewResult,
  type CreateStackedHostedReviewInput,
  type CreateStackedHostedReviewResult,
  type HostedReviewCreationEligibility,
  type HostedReviewCreationEligibilityArgs,
  type HostedReviewForBranchReply,
  type HostedReviewProvider,
  hostedReviewForBranchReply
} from '../../../../shared/source-control/hosted-review/hosted-review-contracts'
import type { GitAdmissionTier } from '../../../../shared/rpc-contract/source-control/git-admission-tier-params'

import { detectHostedReviewProvider } from '../../../source-control/forge-provider-detection'
import { readHostedReviewForBranch } from '../../../source-control/hosted-review'
import { getStoredRepoExecutionHostId } from '../../../workspaces/execution-host/repo-execution-host'
import {
  createHostedReview,
  getHostedReviewCreationEligibility
} from '../../../source-control/hosted-review-creation'
import type { HostedReviewExecutionOptions } from '../../../source-control/hosted-review-git-options'
import { createStackedHostedReview } from '../../../source-control/stacked-hosted-review-creation'
import { guardWslUncPathAccess } from '../../../wsl/filesystem/wsl-unc-access-gate'

type HostedReviewTargetArgs = { repoSelector: string; worktreeSelector?: string }

type RuntimeHostedReviewCommandsDeps = {
  resolveRepo: (selector: string) => Promise<Repo>
  resolveTarget: (args: HostedReviewTargetArgs) => Promise<{ repo: Repo; repoPath: string }>
  getExecutionOptions: (
    repo: Repo,
    admissionTier?: GitAdmissionTier
  ) => HostedReviewExecutionOptions | undefined
  recordCreated: (repoId: string, number: number, url: string) => void
}

export class RuntimeHostedReviewCommands {
  constructor(private readonly deps: RuntimeHostedReviewCommandsDeps) {}

  async detectHostedReviewProvider(repoSelector: string): Promise<HostedReviewProvider> {
    const repo = await this.deps.resolveRepo(repoSelector)
    const executionOptions = this.deps.getExecutionOptions(repo)
    // Mobile probes on mount; do not wake a stopped WSL distro just to detect the forge.
    return guardWslUncPathAccess(
      repo.path,
      () =>
        detectHostedReviewProvider({
          repoPath: repo.path,
          executionHostId: getStoredRepoExecutionHostId(repo),
          ...executionOptions
        }),
      { wslDistro: executionOptions?.localGitExecOptions?.wslDistro }
    )
  }

  async getHostedReviewForBranch(args: {
    repoSelector: string
    branch: string
    admissionTier?: GitAdmissionTier
    currentHeadOid?: string | null
    active?: boolean
    force?: boolean
    userRefresh?: boolean
    reportReadOutcome?: boolean
    linkedGiteaPR?: number | null
  }): Promise<HostedReviewForBranchReply> {
    const repo = await this.deps.resolveRepo(args.repoSelector)
    const executionOptions = this.deps.getExecutionOptions(repo, args.admissionTier ?? 'background')
    const read = await readHostedReviewForBranch({
      repoPath: repo.path,
      executionHostId: getStoredRepoExecutionHostId(repo),
      branch: args.branch,
      currentHeadOid: args.currentHeadOid ?? null,
      ...(args.active === true ? { active: true } : {}),
      ...(args.force === true ? { force: true } : {}),
      ...(args.userRefresh === true ? { userRefresh: true } : {}),
      linkedGiteaPR: args.linkedGiteaPR ?? null,
      ...executionOptions
    })
    const review = read.review
    if (review) {
      this.deps.recordCreated(repo.id, review.number, review.url)
    }
    return hostedReviewForBranchReply(read, args.reportReadOutcome)
  }

  async getHostedReviewCreationEligibility(
    args: Omit<HostedReviewCreationEligibilityArgs, 'repoPath'> & HostedReviewTargetArgs
  ): Promise<HostedReviewCreationEligibility> {
    const { repo, repoPath } = await this.deps.resolveTarget(args)
    const executionOptions = this.deps.getExecutionOptions(repo, 'interactive')
    // A paired client's Source Control asks on mount; it must not start a stopped distro (E9).
    return guardWslUncPathAccess(
      repo.path,
      () =>
        getHostedReviewCreationEligibility({
          repoPath,
          executionHostId: getStoredRepoExecutionHostId(repo),
          branch: args.branch,
          base: args.base ?? null,
          hasUncommittedChanges: args.hasUncommittedChanges,
          hasUpstream: args.hasUpstream,
          ahead: args.ahead,
          behind: args.behind,
          linkedGiteaPR: args.linkedGiteaPR ?? null,
          currentHeadOid: args.currentHeadOid ?? null,
          ...executionOptions
        }),
      {
        wake: args.wakeWslDistro === true,
        wslDistro: executionOptions?.localGitExecOptions?.wslDistro
      }
    )
  }

  async createHostedReview(
    args: CreateHostedReviewInput & HostedReviewTargetArgs
  ): Promise<CreateHostedReviewResult> {
    const { repo, repoPath } = await this.deps.resolveTarget(args)
    const executionOptions = this.deps.getExecutionOptions(repo, 'interactive')
    const input = {
      provider: args.provider,
      base: args.base,
      head: args.head,
      title: args.title,
      body: args.body,
      draft: args.draft,
      ...(args.useTemplate !== undefined ? { useTemplate: args.useTemplate } : {})
    }
    const executionHostId = getStoredRepoExecutionHostId(repo)
    const result = executionOptions
      ? await createHostedReview(repoPath, input, executionHostId, executionOptions)
      : await createHostedReview(repoPath, input, executionHostId)
    if (result.ok) {
      this.deps.recordCreated(repo.id, result.number, result.url)
    }
    return result
  }

  async createStackedHostedReview(
    args: CreateStackedHostedReviewInput & HostedReviewTargetArgs
  ): Promise<CreateStackedHostedReviewResult> {
    const { repo, repoPath } = await this.deps.resolveTarget(args)
    const executionOptions = this.deps.getExecutionOptions(repo, 'interactive')
    const result = await createStackedHostedReview(
      repoPath,
      {
        provider: args.provider,
        base: args.base,
        head: args.head,
        title: args.title,
        body: args.body,
        draft: args.draft,
        ...(args.useTemplate !== undefined ? { useTemplate: args.useTemplate } : {})
      },
      getStoredRepoExecutionHostId(repo),
      executionOptions ?? {}
    )
    if (result.ok) {
      this.deps.recordCreated(repo.id, result.number, result.url)
    }
    return result
  }
}
