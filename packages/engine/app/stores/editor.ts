import type { EditorBundle } from '@omnibrew/engine/editor'
import type { Game } from '@omnibrew/engine/schemas'
import { canEdit, DEFAULT_EDITOR_ACCESS, editorRecords } from '@omnibrew/engine/editor'
import { definition } from '#game-client'

type Rec = Record<string, unknown>

/** One record in the editor's lists and search. */
export interface EditorEntry {
  collection: string
  id: string
  name: string
  path: string
}

/**
 * The content editor's state (plan/33 §1.2): who may edit (the session's Cognito groups),
 * the editor bundle (every record's fields, `/_rules/<game>.<hash>.editor.json`), the game,
 * and the records as lists and search entries. Only the editor pages load it.
 */
export const useContentEditor = defineStore('contentEditor', () => {
  const session = useSession()
  const access = DEFAULT_EDITOR_ACCESS
  const groups = computed(() => session.user?.groups ?? [])
  const allowed = computed(() => canEdit(access, groups.value))
  const isAdmin = computed(() => groups.value.includes('admins'))

  const game = shallowRef<Game | null>(null)
  const records = shallowRef<Map<string, Map<string, Rec>> | null>(null)
  const derived = shallowRef<Set<string>>(new Set())
  const error = ref<unknown>(null)
  let loading: Promise<void> | null = null

  function load() {
    loading ??= (async () => {
      const config = useRuntimeConfig().public.editor as { game: string, hash: string } | undefined
      if (!definition || !config?.hash) throw new Error('this site has no editor bundle')
      const [{ createGame }, bundle] = await Promise.all([
        import('@omnibrew/engine/schemas'),
        $fetch<EditorBundle>(`${useRuntimeConfig().app.baseURL}_rules/${config.game}.${config.hash}.editor.json`),
      ])
      game.value = createGame(definition)
      records.value = editorRecords(bundle)
      derived.value = new Set(Object.entries(bundle.derived).flatMap(([c, ids]) => ids.map(id => `${c}/${id}`)))
    })()
    loading.catch((e) => {
      error.value = e
      loading = null
    })
    return loading
  }

  const sources = computed(() => game.value?.def.sources ?? {})
  const pathOf = (collection: string, id: string) => `${sources.value[collection]?.dir ?? `content/${collection}`}/${id}.md`
  const nameOf = (rec: Rec, id: string) => String(rec.name ?? rec.title ?? id)

  /** Every record a mod can open (derived ones left out), by collection. */
  const entries = computed<EditorEntry[]>(() => {
    if (!records.value) return []
    const out: EditorEntry[] = []
    for (const [collection, recs] of records.value) {
      if (!sources.value[collection]) continue
      for (const [id, rec] of recs) if (!derived.value.has(`${collection}/${id}`)) out.push({ collection, id, name: nameOf(rec, id), path: pathOf(collection, id) })
    }
    return out.sort((a, b) => a.name.localeCompare(b.name))
  })

  /** The homebrew form for a collection, when the game has one (plan/33 §1.5). */
  const formFor = (collection: string) => {
    const hb = game.value?.def.homebrew
    return hb?.kinds.find(k => k.collection === collection) ?? hb?.contentKinds?.find(k => k.collection === collection) ?? null
  }

  return { access, groups, allowed, isAdmin, game, records, derived, error, load, sources, pathOf, entries, formFor }
})
