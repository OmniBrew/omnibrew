<script setup lang="ts">
/**
 * Editing one content record (plan/33 §1.2): `?path=content/<type>/<id>.md`, and `&pr=<n>`
 * to add to an open editor pull request. The file comes fresh from GitHub (`data.editor.file`);
 * the form is the game's homebrew form where one exists (with its sample-character preview),
 * and every record has "Fields (YAML)" and its text. `validateRecord` (content mode) checks it
 * against the editor bundle as the mod types. Unsubmitted changes stay in this browser.
 * Submitting writes the file with the engine's writer and opens (or adds to) a pull request;
 * a file changed since it was opened is merged field by field, or the mod picks.
 */
import type { FileResult, SubmitResult } from '@omnibrew/engine/editor/server'
import { addToNavigation, deleteBlockers, fileRecord, mergeRecords, navigationChapters, navigationIds, navigationPath, parseRecordPath, readRecordFile, recordFile, removeFromNavigation, resolveConflicts, writeRecordFile, type MergeResult, type NavChapter } from '@omnibrew/engine/editor'
import { validateRecord } from '@omnibrew/engine/validator/record'
import { EDITOR_CONTEXT } from '../../utils/editor-context'
import { browserStorage, createDraftStore } from '../../utils/editor-drafts'
import { cloneData } from '../../utils/homebrew'

type Rec = Record<string, unknown>
const { t, te } = useI18n()
const route = useRoute()
const router = useRouter()
const session = useSession()
const editor = useContentEditor()
const hb = useHomebrewRules()
const toast = useToast()

useSeoMeta({ title: () => t('editor.edit_title'), robots: 'noindex' })

// The shared form components edit effects without a form as YAML, and copy effects, in the editor.
provide(EDITOR_CONTEXT, {
  get records() {
    return editor.records ?? new Map()
  },
  nameOf: (collection: string, id: string) => {
    const r = editor.records?.get(collection)?.get(id)
    return String(r?.name ?? r?.title ?? id)
  },
})

const path = computed(() => (typeof route.query.path === 'string' ? route.query.path : ''))
const pr = computed(() => (typeof route.query.pr === 'string' && /^\d+$/.test(route.query.pr) ? Number(route.query.pr) : null))
const target = computed(() => (editor.game ? parseRecordPath(editor.game.def.sources, path.value) : undefined))
/** A new record (`/editor/new`): `new=1`, its `name`, and optionally the record it copies (`from`, a path). */
const isNew = computed(() => route.query.new === '1' && !pr.value)

const state = ref<'loading' | 'ready' | 'error' | 'not-record' | 'unreadable' | 'missing'>('loading')
const loadError = ref('')
const file = ref<FileResult | null>(null)
const crlf = ref(false)
/** The record as GitHub has it (the merge's base) and as the mod is editing it. */
const base = ref<Rec>({})
const draft = ref<Rec>({})
const myName = ref<string | null>(null)
const drafts = computed(() => (editor.game ? createDraftStore(browserStorage(), editor.game.def.id) : null))
const restorable = ref<string | null>(null)

const text = computed(() => (state.value === 'ready' ? writeRecordFile(recordFile(draft.value, crlf.value)) : ''))
const dirty = computed(() => state.value === 'ready' && text.value !== file.value?.text)
const name = computed(() => String(draft.value.name ?? draft.value.title ?? target.value?.id ?? ''))

/** The field a collection names its records with: `title` where its records have one and no `name` (manual, changelog). */
function nameKey(collection: string) {
  const recs = [...(editor.records?.get(collection)?.values() ?? [])]
  return recs.some(r => typeof r.title === 'string') && !recs.some(r => typeof r.name === 'string') ? 'title' : 'name'
}

/** The record a new one starts as: a copy of `from`, the form's defaults, or just its name. */
async function newRecord(collection: string, id: string): Promise<Rec> {
  const newName = typeof route.query.name === 'string' ? route.query.name.trim() : id
  const key = nameKey(collection)
  const fromPath = typeof route.query.from === 'string' ? route.query.from : null
  if (fromPath && editor.game) {
    const source = parseRecordPath(editor.game.def.sources, fromPath)
    const f = source?.collection === collection ? await (await useUserData())!.editor.file(fromPath) : null
    if (f?.text) {
      const { id: _id, ...copy } = fileRecord(readRecordFile(f.text), source!.id)
      return { ...copy, [key]: newName, id }
    }
  }
  const form = editor.formFor(collection)
  return { ...form?.defaults(), [key]: newName, id }
}

async function load() {
  state.value = 'loading'
  try {
    await Promise.all([editor.load(), hb.load()])
    const t0 = target.value
    if (!t0) {
      state.value = 'not-record'
      return
    }
    const data = (await useUserData())!
    const [f, profile] = await Promise.all([data.editor.file(path.value, pr.value ?? undefined), myName.value === null ? data.profile.mine().catch(() => null) : null])
    if (profile) myName.value = profile.username?.trim() || ''
    if (f.text === null) {
      if (!isNew.value) {
        state.value = 'missing'
        return
      }
      // A new file: written with LF, as git stores the content.
      file.value = f
      crlf.value = false
      base.value = {}
      draft.value = cloneData(await newRecord(t0.collection, t0.id))
      await loadNavigation(t0.collection)
      const saved = drafts.value?.get(path.value, null)
      restorable.value = saved?.text ?? null
      state.value = 'ready'
      return
    }
    if (isNew.value) {
      // The id was free when the mod picked it; someone has added it since.
      toast.add({ title: t('editor.new.exists'), color: 'warning', icon: 'i-lucide-circle-alert' })
      await router.replace({ query: { path: path.value } })
      return
    }
    const read = readRecordFile(f.text)
    if (read.errors.length || read.unterminated) {
      loadError.value = read.errors[0] ?? t('editor.unterminated')
      state.value = 'unreadable'
      return
    }
    file.value = f
    crlf.value = read.crlf
    base.value = cloneData(fileRecord(read, t0.id))
    draft.value = cloneData(base.value)
    const saved = drafts.value?.get(path.value, pr.value)
    restorable.value = saved && saved.text !== f.text ? saved.text : null
    state.value = 'ready'
  }
  catch (e) {
    loadError.value = (e as Error).message
    state.value = 'error'
  }
}
watch(() => [session.signedIn && editor.allowed, path.value, pr.value] as const, ([ok]) => {
  if (ok) void load()
}, { immediate: true })

// --- a new page's place in its table of contents (manual, guide) ---
const nav = ref<{ path: string, sha: string, text: string, chapters: NavChapter[] } | null>(null)
const navChapter = ref<string | null>(null)
const navAfter = ref<string>('')
async function loadNavigation(collection: string) {
  nav.value = null
  try {
    const f = await (await useUserData())!.editor.file(navigationPath(collection))
    if (!f.text || !f.sha) return
    const chapters = navigationChapters(f.text)
    nav.value = { path: navigationPath(collection), sha: f.sha, text: f.text, chapters }
    navChapter.value ??= chapters[0]?.id ?? null
  }
  catch { /* no table of contents for this collection */ }
}
const navSections = computed(() => nav.value?.chapters.find(c => c.id === navChapter.value)?.sections ?? [])
watch(navSections, (list) => {
  if (!list.includes(navAfter.value)) navAfter.value = list[list.length - 1] ?? ''
}, { immediate: true })
const recordName = (collection: string, id: string) => {
  const r = editor.records?.get(collection)?.get(id)
  return String(r?.name ?? r?.title ?? id)
}
const NAV_START = '__start__'

// --- drafts in this browser ---
let draftTimer: ReturnType<typeof setTimeout> | undefined
watch(text, (value) => {
  clearTimeout(draftTimer)
  draftTimer = setTimeout(() => {
    if (!drafts.value || state.value !== 'ready' || restorable.value) return
    if (dirty.value) drafts.value.save({ path: path.value, pr: pr.value, baseSha: file.value?.sha ?? null, text: value })
    else drafts.value.drop(path.value, pr.value)
  }, 800)
})
function restore() {
  const saved = restorable.value
  restorable.value = null
  if (!saved || !target.value) return
  const read = readRecordFile(saved)
  if (!read.errors.length && !read.unterminated) draft.value = cloneData(fileRecord(read, target.value.id))
}
function discard() {
  restorable.value = null
  drafts.value?.drop(path.value, pr.value)
}

// --- the form, YAML and text ---
const kind = computed(() => (target.value ? editor.formFor(target.value.collection) : null))
const formHasBody = computed(() => kind.value?.groups.some(g => g.fields.some(f => f.path === 'body')) ?? false)
const tab = ref('form')
const tabs = computed(() => [
  ...(kind.value ? [{ label: t('editor.tabs.form'), value: 'form', icon: 'i-lucide-list' }] : []),
  { label: t('editor.tabs.yaml'), value: 'yaml', icon: 'i-lucide-braces' },
  ...(!formHasBody.value ? [{ label: t('editor.tabs.text'), value: 'text', icon: 'i-lucide-text' }] : []),
  ...(!kind.value && target.value && SHEET_PREVIEW.includes(target.value.collection) ? [{ label: t('editor.tabs.sheet'), value: 'sheet', icon: 'i-lucide-user-round' }] : []),
  { label: t('editor.tabs.page'), value: 'page', icon: 'i-lucide-eye' },
])
/** Collections without a form whose effect the sample-character preview can show (plan/33 §1.6). */
const SHEET_PREVIEW = ['class-features', 'species', 'subspecies', 'traits', 'backgrounds']
/** The record the previews replace: none for a new one. */
const replaces = computed(() => (isNew.value ? undefined : target.value?.id))
watch(kind, k => (tab.value = k ? 'form' : 'yaml'), { immediate: true })
const update = (record: Rec) => (draft.value = record)
const updateFields = (fields: Rec) => (draft.value = { ...fields, id: draft.value.id, ...(draft.value.body ? { body: draft.value.body } : {}) })
function updateBody(body: string) {
  const { body: _b, ...rest } = draft.value
  draft.value = body.trim() ? { ...rest, body } : rest
}

// --- validation, as the mod types ---
const issues = ref<Array<{ severity: string, path: string, message: string }>>([])
let checkTimer: ReturnType<typeof setTimeout> | undefined
watch(draft, (value) => {
  clearTimeout(checkTimer)
  checkTimer = setTimeout(() => {
    if (!editor.game || !editor.records || !target.value) return
    issues.value = validateRecord(editor.game, target.value.collection, value, editor.records, { content: true })
      .filter(i => i.severity !== 'info')
      .map(i => ({ severity: i.severity, path: (i.path ?? '').replaceAll(/\[(\d+)\]/g, '.$1').replace(/^\./, ''), message: i.message }))
  }, 300)
}, { deep: true, immediate: true })
// Warnings block too: content stays at 0 errors and 0 warnings (today's content has none in this mode).
const errors = computed(() => issues.value.filter(i => i.severity === 'error' || i.severity === 'warning'))
const errorsByPath = computed(() => {
  const out: Record<string, string[]> = {}
  for (const i of errors.value) (out[i.path] ??= []).push(i.message)
  return out
})

// --- submitting ---
const GITHUB_KEY = 'omnibrew:editor-github'
const title = ref('')
const summary = ref('')
const github = ref('')
const ready = ref(true)
const submitting = ref(false)
const result = ref<{ number: number, url: string } | null>(null)
onMounted(() => {
  try {
    github.value = localStorage.getItem(GITHUB_KEY) ?? ''
  }
  catch { /* blocked */ }
})
const titleFor = (n: string) => t(isNew.value ? 'editor.new.default_title' : 'editor.submit.default_title', { name: n })
watch(name, (n, old) => {
  if (!title.value || title.value === titleFor(old ?? '')) title.value = titleFor(n)
}, { immediate: true })
const canSubmit = computed(() => dirty.value && !errors.value.length && Boolean(myName.value) && Boolean(title.value.trim()) && !submitting.value)

async function submit(asDraft: boolean) {
  if (!file.value || !canSubmit.value) return
  submitting.value = true
  try {
    try {
      localStorage.setItem(GITHUB_KEY, github.value.trim())
    }
    catch { /* blocked */ }
    const data = (await useUserData())!
    const files = [{ path: path.value, text: text.value, baseSha: file.value.sha }]
    if (isNew.value && nav.value && navChapter.value && target.value) {
      const after = navAfter.value && navAfter.value !== NAV_START ? navAfter.value : null
      files.push({ path: nav.value.path, text: addToNavigation(nav.value.text, { chapter: navChapter.value, after, id: target.value.id }), baseSha: nav.value.sha })
    }
    const out: SubmitResult = await data.editor.submit({
      files,
      title: title.value,
      summary: summary.value,
      github: github.value.trim() || undefined,
      ...(pr.value ? { pr: pr.value, ...(ready.value ? { draft: false } : {}) } : { draft: asDraft }),
    })
    if (out.status === 'conflict') {
      if (nav.value && out.files.some(f => f.path === nav.value!.path) && target.value) {
        await loadNavigation(target.value.collection)
        toast.add({ title: t('editor.nav.changed'), color: 'warning', icon: 'i-lucide-list-tree' })
      }
      const mine = out.files.find(f => f.path === path.value)
      if (mine) startMerge(mine)
      return
    }
    drafts.value?.drop(path.value, pr.value)
    result.value = { number: out.number, url: out.url }
    summary.value = ''
    toast.add({ title: t(pr.value ? 'editor.submit.added' : 'editor.submit.opened', { n: out.number }), color: 'success', icon: 'i-lucide-git-pull-request' })
    // Further changes add to the same pull request.
    await router.replace({ query: { path: path.value, pr: String(out.number) } })
  }
  catch (e) {
    toast.add({ title: t('editor.submit.failed'), description: (e as Error).message, color: 'error', icon: 'i-lucide-circle-alert' })
  }
  finally {
    submitting.value = false
  }
}

// --- a file that changed since it was opened (plan/33 §1.7) ---
const merge = ref<{ result: MergeResult, sha: string, text: string, picks: boolean[] } | null>(null)
function startMerge(current: { sha: string | null, text: string | null } | null) {
  if (!current?.text || !current.sha || !target.value) {
    toast.add({ title: t('editor.conflict.gone'), color: 'error', icon: 'i-lucide-circle-alert' })
    return
  }
  const read = readRecordFile(current.text)
  const theirs = cloneData(fileRecord(read, target.value.id))
  const result = mergeRecords(base.value, draft.value, theirs)
  if (!result.conflicts.length) {
    applyMerge(result.merged, current.sha, current.text)
    toast.add({ title: t('editor.conflict.merged'), color: 'warning', icon: 'i-lucide-git-merge' })
    return
  }
  merge.value = { result, sha: current.sha, text: current.text, picks: result.conflicts.map(() => true) }
}
function applyMerge(record: Rec, sha: string, newText: string) {
  file.value = { ...file.value!, sha, text: newText }
  base.value = cloneData(fileRecord(readRecordFile(newText), target.value!.id))
  draft.value = cloneData(record)
  merge.value = null
}
const show = (v: unknown) => (v === undefined ? t('editor.conflict.none') : typeof v === 'string' ? v : JSON.stringify(v))

// --- deleting the record (plan/33 §1.8) ---
const deleting = ref(false)
const deleteReason = ref('')
const deleteBusy = ref(false)
/** Records that would point at nothing (the reference errors the validator would add). */
const blockers = computed(() => {
  if (!deleting.value || !editor.game || !editor.records || !target.value) return []
  const seen = new Set<string>()
  return deleteBlockers(editor.game, editor.records, target.value.collection, target.value.id)
    .filter(i => !seen.has(`${i.collection}/${i.id}`) && seen.add(`${i.collection}/${i.id}`))
    .map(i => ({ collection: i.collection, id: i.id ?? '', name: recordName(i.collection, i.id ?? '') }))
})
async function remove() {
  if (!file.value?.sha || !target.value || blockers.value.length || !deleteReason.value.trim()) return
  deleteBusy.value = true
  try {
    const data = (await useUserData())!
    const files: Array<{ path: string, text: string | null, baseSha: string | null }> = [{ path: path.value, text: null, baseSha: file.value.sha }]
    // A chaptered page leaves its table of contents too.
    const navFile = await data.editor.file(navigationPath(target.value.collection)).catch(() => null)
    if (navFile?.text && navFile.sha && navigationIds(navFile.text).has(target.value.id)) {
      files.push({ path: navFile.path, text: removeFromNavigation(navFile.text, target.value.id), baseSha: navFile.sha })
    }
    const out = await data.editor.submit({ files, title: t('editor.delete.default_title', { name: name.value }), summary: deleteReason.value })
    if (out.status === 'conflict') {
      toast.add({ title: t('editor.delete.changed'), color: 'warning', icon: 'i-lucide-circle-alert' })
      deleting.value = false
      await load()
      return
    }
    drafts.value?.drop(path.value, null)
    toast.add({ title: t('editor.submit.opened', { n: out.number }), color: 'success', icon: 'i-lucide-git-pull-request' })
    await router.push('/editor/edits')
  }
  catch (e) {
    toast.add({ title: t('editor.submit.failed'), description: (e as Error).message, color: 'error', icon: 'i-lucide-circle-alert' })
  }
  finally {
    deleteBusy.value = false
  }
}

const collectionLabel = (c: string) => (te(`editor.collections.${c}`) ? t(`editor.collections.${c}`) : c)
</script>

<template>
  <UPage>
    <AuthRequired>
      <UEmpty v-if="!editor.allowed" class="py-16" icon="i-lucide-lock" :title="t('editor.not_allowed_title')" :description="t('editor.not_allowed_text')" />
      <div v-else-if="state === 'loading'" class="flex justify-center py-16">
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-dimmed" />
      </div>
      <UAlert v-else-if="state === 'error'" class="mt-8" color="error" variant="subtle" icon="i-lucide-circle-alert" :title="t('editor.load_failed')" :description="loadError" :actions="[{ label: t('homebrew.retry'), onClick: () => load(), variant: 'outline' }]" />
      <UEmpty v-else-if="state === 'not-record' || state === 'missing'" class="py-16" icon="i-lucide-file-question" :title="t('editor.not_found')" :actions="[{ label: t('editor.title'), to: '/editor', variant: 'outline' }]" />
      <UAlert v-else-if="state === 'unreadable'" class="mt-8" color="error" variant="subtle" icon="i-lucide-circle-alert" :title="t('editor.unreadable')" :description="loadError" />

      <template v-else-if="target && file">
        <RecordHeader :title="name" :headline="collectionLabel(target.collection)" :links="[{ label: t('editor.title'), icon: 'i-lucide-arrow-left', to: '/editor', variant: 'ghost' }]">
          <div class="mt-3 flex flex-wrap items-center gap-2 text-sm">
            <UBadge v-if="isNew" color="success" variant="subtle" icon="i-lucide-file-plus">
              {{ t('editor.new.badge') }}
            </UBadge>
            <UBadge v-if="pr" color="info" variant="subtle" icon="i-lucide-git-pull-request">
              {{ t('editor.on_pr', { n: pr }) }}
            </UBadge>
            <span class="text-muted" aria-live="polite">{{ dirty ? t('editor.changed') : t('editor.unchanged') }}</span>
            <span v-if="errors.length" class="text-error">{{ t('editor.n_errors', { n: errors.length }, errors.length) }}</span>
          </div>
        </RecordHeader>
        <UPageBody>
          <div class="flex flex-col gap-4">
            <UAlert v-if="restorable" color="warning" variant="subtle" icon="i-lucide-history" :title="t('editor.draft.title')" :description="t('editor.draft.text')" :actions="[{ label: t('editor.draft.restore'), onClick: restore }, { label: t('editor.draft.discard'), onClick: discard, variant: 'ghost', color: 'neutral' }]" />
            <UAlert v-for="e in file.openEdits" :key="e.number" color="info" variant="subtle" icon="i-lucide-users-round" :title="e.mine ? t('editor.open_edit_mine', { n: e.number }) : t('editor.open_edit', { name: e.editor ?? t('editor.someone'), n: e.number })" :actions="[{ label: t('editor.view_pr'), to: e.url, target: '_blank', variant: 'outline' }, ...(e.mine ? [{ label: t('editor.add_to_it'), to: { path: '/editor/edit', query: { path, pr: String(e.number) } }, variant: 'ghost' as const }] : [])]" />
            <UAlert v-if="myName === ''" color="warning" variant="subtle" icon="i-lucide-user-round" :title="t('editor.no_name')" :description="t('editor.no_name_text')" :actions="[{ label: t('auth.profile_title'), to: '/profile', variant: 'outline' }]" />

            <UTabs v-model="tab" :items="tabs" :content="false" />
            <HomebrewForm v-if="tab === 'form' && kind" :kind="kind" :record="draft" :errors="errorsByPath" :replaces="replaces" @update="update" />
            <EditorYaml v-else-if="tab === 'yaml'" :record="draft" @update="updateFields" />
            <HomebrewMarkdown v-else-if="tab === 'text'" :model-value="String(draft.body ?? '')" @update:model-value="updateBody" />
            <HomebrewPreview v-else-if="tab === 'sheet'" :collection="target.collection" :record="draft" :replaces="replaces" />
            <EditorPagePreview v-else-if="tab === 'page'" :collection="target.collection" :record="draft" />

            <section v-if="issues.length" :aria-label="t('editor.problems')" class="rounded-md border border-default p-4">
              <h2 class="mb-2 font-label font-semibold text-highlighted">
                {{ t('editor.problems') }}
              </h2>
              <ul class="flex flex-col gap-1 text-sm">
                <li v-for="(i, n) in issues" :key="n" :class="i.severity === 'error' ? 'text-error' : 'text-warning'">
                  <UIcon :name="i.severity === 'error' ? 'i-lucide-circle-x' : 'i-lucide-triangle-alert'" class="me-1 align-[-2px]" />
                  <span class="font-mono">{{ i.path || t('editor.record') }}</span>: {{ i.message }}
                </li>
              </ul>
            </section>

            <details class="text-sm text-muted">
              <summary class="cursor-pointer">
                {{ t('editor.advanced') }}
              </summary>
              <dl class="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
                <dt>{{ t('editor.file_path') }}</dt>
                <dd class="font-mono break-all">
                  {{ path }}
                </dd>
                <dt>{{ t('editor.record_id') }}</dt>
                <dd class="font-mono">
                  {{ target.id }}
                </dd>
              </dl>
              <UButton v-if="!isNew && !pr" class="mt-3" size="sm" color="error" variant="outline" icon="i-lucide-trash-2" :label="t('editor.delete.button')" @click="deleting = true" />
            </details>

            <section :aria-label="t('editor.submit.title')" class="flex flex-col gap-3 rounded-md border border-default p-4">
              <h2 class="font-label font-semibold text-highlighted">
                {{ pr ? t('editor.submit.title_pr', { n: pr }) : t('editor.submit.title') }}
              </h2>
              <UAlert v-if="result" color="success" variant="subtle" icon="i-lucide-check" :title="t('editor.submit.done', { n: result.number })" :actions="[{ label: t('editor.view_pr'), to: result.url, target: '_blank', variant: 'outline' }, { label: t('editor.my_edits'), to: '/editor/edits', variant: 'ghost' }]" />
              <UFormField v-if="!pr" :label="t('editor.submit.pr_title')" required>
                <UInput v-model="title" maxlength="120" class="w-full" />
              </UFormField>
              <UFormField :label="t('editor.submit.summary')" :help="t('editor.submit.summary_help')">
                <UTextarea v-model="summary" :rows="3" autoresize class="w-full" />
              </UFormField>
              <div v-if="isNew && nav" class="grid gap-3 sm:grid-cols-2">
                <UFormField :label="t('editor.nav.chapter')" :help="t('editor.nav.help')">
                  <USelectMenu :model-value="navChapter ?? undefined" :items="nav.chapters.map(c => ({ value: c.id, label: te(c.title) ? t(c.title) : c.id }))" value-key="value" class="w-full" @update:model-value="v => (navChapter = (v as string) ?? null)" />
                </UFormField>
                <UFormField :label="t('editor.nav.position')">
                  <USelectMenu :model-value="navAfter || NAV_START" :items="[{ value: NAV_START, label: t('editor.nav.first') }, ...navSections.map(id => ({ value: id, label: t('editor.nav.after', { name: recordName(target!.collection, id) }) }))]" value-key="value" class="w-full" @update:model-value="v => (navAfter = (v as string) ?? NAV_START)" />
                </UFormField>
              </div>
              <UFormField v-if="!pr" :label="t('editor.submit.github')" :help="t('editor.submit.github_help')">
                <UInput v-model="github" maxlength="39" autocomplete="off" spellcheck="false" class="w-full sm:w-72" />
              </UFormField>
              <UCheckbox v-if="pr" v-model="ready" :label="t('editor.submit.ready')" />
              <div class="flex flex-wrap gap-2">
                <template v-if="pr">
                  <UButton icon="i-lucide-git-commit-horizontal" :label="t('editor.submit.add', { n: pr })" :loading="submitting" :disabled="!canSubmit" @click="submit(false)" />
                </template>
                <template v-else>
                  <UButton icon="i-lucide-git-pull-request" :label="t('editor.submit.open')" :loading="submitting" :disabled="!canSubmit" @click="submit(false)" />
                  <UButton variant="outline" icon="i-lucide-git-pull-request-draft" :label="t('editor.submit.open_draft')" :disabled="!canSubmit" @click="submit(true)" />
                </template>
              </div>
              <p class="text-sm text-muted">
                {{ !dirty ? t('editor.submit.nothing') : errors.length ? t('editor.submit.fix_first') : t('editor.submit.help') }}
              </p>
            </section>
          </div>
        </UPageBody>

        <UModal v-model:open="deleting" :title="t('editor.delete.title', { name })">
          <template #body>
            <div class="flex flex-col gap-3 text-sm">
              <template v-if="blockers.length">
                <p>{{ t('editor.delete.blocked') }}</p>
                <ul class="list-disc ps-4">
                  <li v-for="b in blockers" :key="`${b.collection}/${b.id}`">
                    <ULink :to="{ path: '/editor/edit', query: { path: editor.pathOf(b.collection, b.id) } }" class="text-primary underline">
                      {{ b.name }}
                    </ULink>
                    <span class="text-muted"> · {{ collectionLabel(b.collection) }}</span>
                  </li>
                </ul>
              </template>
              <template v-else>
                <p>{{ t('editor.delete.text') }}</p>
                <UFormField :label="t('editor.delete.reason')" required>
                  <UTextarea v-model="deleteReason" :rows="2" autoresize class="w-full" />
                </UFormField>
              </template>
            </div>
          </template>
          <template #footer>
            <div class="flex w-full justify-end gap-2">
              <UButton color="neutral" variant="ghost" :label="t('buttons.close')" @click="deleting = false" />
              <UButton v-if="!blockers.length" color="error" icon="i-lucide-trash-2" :label="t('editor.delete.send')" :loading="deleteBusy" :disabled="!deleteReason.trim() || !myName" @click="remove" />
            </div>
          </template>
        </UModal>

        <UModal :open="Boolean(merge)" :title="t('editor.conflict.title')" @update:open="o => { if (!o) merge = null }">
          <template #body>
            <div v-if="merge" class="flex flex-col gap-4 text-sm">
              <p>{{ t('editor.conflict.text') }}</p>
              <fieldset v-for="(c, i) in merge.result.conflicts" :key="c.path.join('.')" class="rounded-md border border-default p-3">
                <legend class="px-1 font-mono">
                  {{ c.path.join('.') }}
                </legend>
                <URadioGroup v-model="merge.picks[i]" :items="[{ value: true, label: t('editor.conflict.mine'), description: show(c.mine) }, { value: false, label: t('editor.conflict.theirs'), description: show(c.theirs) }]" :ui="{ description: 'font-mono break-all whitespace-pre-wrap' }" />
              </fieldset>
            </div>
          </template>
          <template #footer>
            <div class="flex w-full justify-end gap-2">
              <UButton color="neutral" variant="ghost" :label="t('buttons.close')" @click="merge = null" />
              <UButton icon="i-lucide-git-merge" :label="t('editor.conflict.apply')" @click="merge && applyMerge(resolveConflicts(merge.result, merge.picks), merge.sha, merge.text)" />
            </div>
          </template>
        </UModal>
      </template>
    </AuthRequired>
  </UPage>
</template>
