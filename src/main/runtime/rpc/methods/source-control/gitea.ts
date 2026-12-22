import { GiteaParams } from '../../../../../shared/rpc-contract/source-control/gitea-params'
import { runGiteaRequest } from '../../../../gitea/commands'
import { defineMethod, notShared } from '../../core'

export const GITEA_METHODS = [
  defineMethod({
    name: 'gitea.request',
    ...notShared('workspace'),
    params: GiteaParams,
    handler: (params) => runGiteaRequest(params)
  })
]
