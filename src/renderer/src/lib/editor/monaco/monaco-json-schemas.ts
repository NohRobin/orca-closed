import type * as Monaco from 'monaco-editor'

import { createJsonSchemaCache } from './json-schema-cache'

import { readJsonSchemaFile } from './json-schema-file-reader'

export {
  matchCatalogSchemaUrl,
  matchesSchemaStorePattern,
  parseJsonSchemaCatalog,
  toJsonSchemaFileMatch
} from './json-schema-catalog'

const LOCAL_SCHEMA_RESET_DEBOUNCE_MS = 400

const schemaCache = createJsonSchemaCache(readJsonSchemaFile, () => false)

export function connectJsonSchemaWorker(worker: Worker): Worker {
  worker.addEventListener('message', (event: MessageEvent) => {
    if (event.data?.orcaJsonSchema !== 'request') {
      return
    }
    event.stopImmediatePropagation()
    const { id, uri } = event.data
    if (typeof id !== 'number' || typeof uri !== 'string') {
      return
    }
    void schemaCache.read(uri).then(
      (content) => worker.postMessage({ orcaJsonSchema: 'response', id, content }),
      (error: unknown) =>
        worker.postMessage({
          orcaJsonSchema: 'response',
          id,
          error: error instanceof Error ? error.message : 'Unable to load JSON schema'
        })
    )
  })
  return worker
}

function isWorkspaceJsonModel(model: Monaco.editor.ITextModel): boolean {
  if (model.getLanguageId() !== 'json') {
    return false
  }
  const scheme = model.uri.scheme.toLowerCase()
  return scheme === 'file' || scheme === 'vscode-remote'
}

export function installMonacoJsonSchemas(monaco: typeof Monaco): () => void {
  let disposed = false
  let lastConfiguration = ''
  let lastOptions: Monaco.json.DiagnosticsOptions | undefined
  const contentSubs = new Map<
    string,
    { dispose: () => void; timer: ReturnType<typeof setTimeout> | null }
  >()

  const configure = (): void => {
    if (disposed) {
      return
    }
    // Keep strict JSON defaults here; JsoncAwareJSONWorker relaxes comments/trailing commas for JSONC config files.
    const options: Monaco.json.DiagnosticsOptions = {
      validate: true,
      allowComments: false,
      trailingCommas: 'error',
      enableSchemaRequest: true,
      schemaValidation: 'error',
      schemas: []
    }
    const configuration = JSON.stringify(options)
    if (configuration !== lastConfiguration) {
      lastConfiguration = configuration
      lastOptions = options
      monaco.json.jsonDefaults.setDiagnosticsOptions(options)
    }
  }

  const watchSchemaModelEdits = (model: Monaco.editor.ITextModel): void => {
    const key = model.uri.toString()
    if (contentSubs.has(key) || !isWorkspaceJsonModel(model)) {
      return
    }
    const entry: { dispose: () => void; timer: ReturnType<typeof setTimeout> | null } = {
      timer: null,
      dispose: () => {}
    }
    const sub = model.onDidChangeContent(() => {
      if (entry.timer) {
        clearTimeout(entry.timer)
      }
      entry.timer = setTimeout(() => {
        entry.timer = null
        if (disposed || model.isDisposed()) {
          return
        }
        void monaco.json
          .getWorker()
          .then((getWorker) => getWorker(model.uri))
          .then((worker) => {
            // Monaco's worker proxy implements `get` without `has`, so avoid `in` checks.
            const resetSchema: unknown = Reflect.get(worker, 'resetSchema')
            if (typeof resetSchema !== 'function') {
              return false
            }
            return resetSchema.call(worker, model.uri.toString())
          })
          .then((invalidated) => {
            if (invalidated && !disposed && lastOptions) {
              // Trigger DiagnosticsAdapter to revalidate dependent open JSON models against the updated schema.
              monaco.json.jsonDefaults.setDiagnosticsOptions({ ...lastOptions })
            }
          })
          .catch(() => {})
      }, LOCAL_SCHEMA_RESET_DEBOUNCE_MS)
    })
    entry.dispose = () => {
      if (entry.timer) {
        clearTimeout(entry.timer)
      }
      sub.dispose()
    }
    contentSubs.set(key, entry)
  }

  const unwatchSchemaModelEdits = (model: Monaco.editor.ITextModel): void => {
    const key = model.uri.toString()
    const entry = contentSubs.get(key)
    if (entry) {
      entry.dispose()
      contentSubs.delete(key)
    }
  }

  for (const model of monaco.editor.getModels()) {
    watchSchemaModelEdits(model)
  }

  const created = monaco.editor.onDidCreateModel((model) => {
    if (model.getLanguageId() === 'json') {
      watchSchemaModelEdits(model)
      configure()
    }
  })
  const changedLanguage = monaco.editor.onDidChangeModelLanguage((event) => {
    if (event.model.getLanguageId() === 'json') {
      watchSchemaModelEdits(event.model)
      configure()
    } else if (event.oldLanguage === 'json') {
      unwatchSchemaModelEdits(event.model)
    }
  })
  const willDispose = monaco.editor.onWillDisposeModel(unwatchSchemaModelEdits)
  configure()
  return () => {
    disposed = true
    created.dispose()
    changedLanguage.dispose()
    willDispose.dispose()
    for (const entry of contentSubs.values()) {
      entry.dispose()
    }
    contentSubs.clear()
    schemaCache.clear()
  }
}
