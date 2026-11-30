/**
 * Content editor drafts in this browser (plan/33 §1.7): what a mod changed but hasn't
 * submitted, per file and per pull request it adds to, with the blob sha it started from.
 * Plain localStorage (one entry per game); a draft is dropped once submitted or discarded.
 */
export interface EditorDraft {
  path: string
  /** The PR the edit adds to, or null for a new one. */
  pr: number | null
  /** The blob sha the edit started from (null: a new file). */
  baseSha: string | null
  /** The file's whole text as the mod left it. */
  text: string
  savedAt: string
}

export interface DraftStorage {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
}

const keyOf = (game: string) => `omnibrew:${game}:editor-drafts`
const slot = (path: string, pr: number | null) => `${pr ?? ''}|${path}`

function readAll(storage: DraftStorage | null, game: string): Record<string, EditorDraft> {
  if (!storage) return {}
  try {
    const raw = JSON.parse(storage.getItem(keyOf(game)) ?? '{}') as unknown
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, EditorDraft> : {}
  }
  catch {
    return {}
  }
}

function writeAll(storage: DraftStorage | null, game: string, drafts: Record<string, EditorDraft>) {
  try {
    storage?.setItem(keyOf(game), JSON.stringify(drafts))
  }
  catch { /* full or blocked: drafts are a convenience */ }
}

export function createDraftStore(storage: DraftStorage | null, game: string) {
  return {
    get(path: string, pr: number | null): EditorDraft | null {
      return readAll(storage, game)[slot(path, pr)] ?? null
    },
    save(draft: Omit<EditorDraft, 'savedAt'>, now = new Date()) {
      const all = readAll(storage, game)
      all[slot(draft.path, draft.pr)] = { ...draft, savedAt: now.toISOString() }
      writeAll(storage, game, all)
    },
    drop(path: string, pr: number | null) {
      const all = readAll(storage, game)
      if (!(slot(path, pr) in all)) return
      Reflect.deleteProperty(all, slot(path, pr))
      writeAll(storage, game, all)
    },
    list(): EditorDraft[] {
      return Object.values(readAll(storage, game)).sort((a, b) => b.savedAt.localeCompare(a.savedAt))
    },
  }
}

/** localStorage, or null where it's blocked (private windows, previews). */
export function browserStorage(): DraftStorage | null {
  try {
    return (globalThis as { localStorage?: DraftStorage }).localStorage ?? null
  }
  catch {
    return null
  }
}
