import type { InjectionKey } from 'vue'

/**
 * What the content editor tells the shared form components (plan/33 §1.5), through
 * provide/inject so the homebrew pages never load the editor: effects without a form are
 * editable as YAML, and an effect can be copied from any record.
 */
export interface EditorContext {
  /** Every record's fields (the editor bundle), collection → id → record. */
  records: Map<string, Map<string, Record<string, unknown>>>
  /** A record's display name. */
  nameOf: (collection: string, id: string) => string
}

export const EDITOR_CONTEXT: InjectionKey<EditorContext> = Symbol('omnibrew-editor')
