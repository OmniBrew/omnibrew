<script setup lang="ts">
/**
 * Site text (plan/33 §1.8, Luke's answer 7): the UI strings in `messages/en.yml`, for admins
 * only (the content-editor function refuses anyone else that file). Search by key or text,
 * change values, and send them as a pull request. The file is edited in place (yaml's
 * Document: one changed string is one changed line), every value is checked against
 * vue-i18n's rules first, and changes stay in this browser until sent.
 */
import type { FileResult } from '@omnibrew/engine/editor/server'
import { editMessages, flattenMessages, messageProblems } from '@omnibrew/engine/editor'
import { browserStorage, createDraftStore } from '../../utils/editor-drafts'

const PATH = 'messages/en.yml'
const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const session = useSession()
const editor = useContentEditor()
const toast = useToast()

useSeoMeta({ title: () => t('editor.strings.title'), robots: 'noindex' })

const pr = computed(() => (typeof route.query.pr === 'string' && /^\d+$/.test(route.query.pr) ? Number(route.query.pr) : null))
const state = ref<'loading' | 'ready' | 'error'>('loading')
const loadError = ref('')
const file = ref<FileResult | null>(null)
const original = shallowRef(new Map<string, string>())
const edits = reactive(new Map<string, string>())
const drafts = computed(() => (editor.game ? createDraftStore(browserStorage(), editor.game.def.id) : null))
const restorable = ref<string | null>(null)

async function load() {
  state.value = 'loading'
  edits.clear()
  try {
    await editor.load()
    const f = await (await useUserData())!.editor.file(PATH, pr.value ?? undefined)
    if (f.text === null) throw new Error(`${PATH} not found`)
    file.value = f
    original.value = flattenMessages(f.text)
    const saved = drafts.value?.get(PATH, pr.value)
    restorable.value = saved && saved.text !== f.text ? saved.text : null
    state.value = 'ready'
  }
  catch (e) {
    loadError.value = (e as Error).message
    state.value = 'error'
  }
}
watch(() => [session.signedIn && editor.isAdmin, pr.value] as const, ([ok]) => {
  if (ok) void load()
}, { immediate: true })

// --- finding strings ---
const query = ref('')
const group = ref<string | null>(null)
const groups = computed(() => {
  const counts = new Map<string, number>()
  for (const k of original.value.keys()) counts.set(k.split('.')[0]!, (counts.get(k.split('.')[0]!) ?? 0) + 1)
  return [...counts].map(([g, n]) => ({ g, n })).sort((a, b) => a.g.localeCompare(b.g))
})
const rows = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q && !group.value) return []
  return [...original.value]
    .filter(([k, v]) => (!group.value || k === group.value || k.startsWith(`${group.value}.`)) && (!q || k.toLowerCase().includes(q) || v.toLowerCase().includes(q)))
    .slice(0, 100)
    .map(([key]) => key)
})
const valueOf = (key: string) => edits.get(key) ?? original.value.get(key) ?? ''
function setValue(key: string, value: string) {
  if (value === original.value.get(key)) edits.delete(key)
  else edits.set(key, value)
}

// --- checking and the new file ---
const problems = computed(() => [...edits].flatMap(([k, v]) => messageProblems(v).map(p => ({ key: k, message: p }))))
const newText = computed(() => {
  if (!file.value?.text || !edits.size) return file.value?.text ?? ''
  try {
    return editMessages(file.value.text, [...edits].map(([k, v]) => ({ path: k.split('.'), value: v })))
  }
  catch {
    return file.value.text
  }
})

let draftTimer: ReturnType<typeof setTimeout> | undefined
watch(newText, (text) => {
  clearTimeout(draftTimer)
  draftTimer = setTimeout(() => {
    if (!drafts.value || state.value !== 'ready' || restorable.value) return
    if (edits.size) drafts.value.save({ path: PATH, pr: pr.value, baseSha: file.value?.sha ?? null, text })
    else drafts.value.drop(PATH, pr.value)
  }, 800)
})
function restore() {
  const saved = restorable.value
  restorable.value = null
  if (!saved) return
  for (const [k, v] of flattenMessages(saved)) if (original.value.has(k) && original.value.get(k) !== v) edits.set(k, v)
}
function discard() {
  restorable.value = null
  drafts.value?.drop(PATH, pr.value)
}

// --- sending ---
const title = ref(t('editor.strings.default_title'))
const summary = ref('')
const submitting = ref(false)
const result = ref<{ number: number, url: string } | null>(null)
/** Strings someone else changed too since the file was opened (mine were kept). */
const overlapped = ref<Array<{ key: string, theirs: string }>>([])
const canSubmit = computed(() => edits.size > 0 && !problems.value.length && Boolean(title.value.trim()) && !submitting.value)

async function submit(asDraft: boolean) {
  if (!file.value || !canSubmit.value) return
  submitting.value = true
  try {
    const out = await (await useUserData())!.editor.submit({
      files: [{ path: PATH, text: newText.value, baseSha: file.value.sha }],
      title: title.value,
      summary: summary.value,
      ...(pr.value ? { pr: pr.value } : { draft: asDraft }),
    })
    if (out.status === 'conflict') {
      // Strings are separate keys: put mine onto the newer file and name the ones changed on both sides.
      const current = out.files.find(f => f.path === PATH)
      if (!current?.text || !current.sha) throw new Error(t('editor.conflict.gone'))
      const theirs = flattenMessages(current.text)
      overlapped.value = [...edits.keys()].filter(k => theirs.get(k) !== original.value.get(k)).map(k => ({ key: k, theirs: theirs.get(k) ?? '' }))
      file.value = { ...file.value, sha: current.sha, text: current.text }
      original.value = theirs
      for (const [k, v] of [...edits]) if (v === theirs.get(k)) edits.delete(k)
      toast.add({ title: t('editor.strings.rebased'), color: 'warning', icon: 'i-lucide-git-merge' })
      return
    }
    drafts.value?.drop(PATH, pr.value)
    result.value = { number: out.number, url: out.url }
    toast.add({ title: t(pr.value ? 'editor.submit.added' : 'editor.submit.opened', { n: out.number }), color: 'success', icon: 'i-lucide-git-pull-request' })
    await router.replace({ query: { pr: String(out.number) } })
  }
  catch (e) {
    toast.add({ title: t('editor.submit.failed'), description: (e as Error).message, color: 'error', icon: 'i-lucide-circle-alert' })
  }
  finally {
    submitting.value = false
  }
}
</script>

<template>
  <UPage>
    <AuthRequired>
      <UEmpty v-if="!editor.isAdmin" class="py-16" icon="i-lucide-lock" :title="t('editor.not_allowed_title')" :description="t('editor.strings.admins_only')" :actions="[{ label: t('editor.title'), to: '/editor', variant: 'outline' }]" />
      <template v-else>
        <RecordHeader :title="t('editor.strings.title')" :headline="t('editor.title')" :links="[{ label: t('editor.title'), icon: 'i-lucide-arrow-left', to: '/editor', variant: 'ghost' }]">
          <p class="mt-2 max-w-2xl text-muted">
            {{ t('editor.strings.intro') }}
          </p>
          <UBadge v-if="pr" class="mt-3" color="info" variant="subtle" icon="i-lucide-git-pull-request">
            {{ t('editor.on_pr', { n: pr }) }}
          </UBadge>
        </RecordHeader>
        <UPageBody>
          <div v-if="state === 'loading'" class="flex justify-center py-16">
            <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-dimmed" />
          </div>
          <UAlert v-else-if="state === 'error'" color="error" variant="subtle" icon="i-lucide-circle-alert" :title="t('editor.load_failed')" :description="loadError" :actions="[{ label: t('homebrew.retry'), onClick: () => load(), variant: 'outline' }]" />
          <div v-else class="flex flex-col gap-4">
            <UAlert v-if="restorable" color="warning" variant="subtle" icon="i-lucide-history" :title="t('editor.draft.title')" :description="t('editor.draft.text')" :actions="[{ label: t('editor.draft.restore'), onClick: restore }, { label: t('editor.draft.discard'), onClick: discard, variant: 'ghost', color: 'neutral' }]" />
            <UAlert v-if="overlapped.length" color="warning" variant="subtle" icon="i-lucide-git-merge" :title="t('editor.strings.overlap_title')">
              <template #description>
                <ul class="list-disc ps-4">
                  <li v-for="o in overlapped" :key="o.key">
                    <span class="font-mono">{{ o.key }}</span>: {{ t('editor.strings.theirs', { value: o.theirs }) }}
                  </li>
                </ul>
              </template>
            </UAlert>

            <div class="flex flex-col gap-2 sm:flex-row">
              <UInput v-model="query" type="search" icon="i-lucide-search" :placeholder="t('editor.strings.search')" :aria-label="t('editor.strings.search')" class="w-full sm:max-w-md" />
              <USelectMenu :model-value="group ?? undefined" :items="groups.map(g => ({ value: g.g, label: `${g.g} (${g.n})` }))" value-key="value" :placeholder="t('editor.strings.all_groups')" :aria-label="t('editor.strings.group')" class="w-full sm:w-64" @update:model-value="v => (group = (v as string) || null)" />
              <UButton v-if="group" color="neutral" variant="ghost" icon="i-lucide-x" :label="t('editor.strings.all_groups')" @click="group = null" />
            </div>

            <p v-if="!rows.length" class="text-muted">
              {{ query.trim() || group ? t('editor.no_results') : t('editor.strings.pick') }}
            </p>
            <ul v-else class="flex flex-col divide-y divide-default rounded-md border border-default">
              <li v-for="key in rows" :key="key" class="flex flex-col gap-1 p-3">
                <label :for="`s-${key}`" class="font-mono text-xs break-all text-muted">{{ key }}</label>
                <UTextarea :id="`s-${key}`" :model-value="valueOf(key)" :rows="1" autoresize class="w-full" :color="edits.has(key) ? 'warning' : undefined" @update:model-value="v => setValue(key, String(v))" />
                <p v-for="(p, i) in messageProblems(valueOf(key))" :key="i" class="text-sm text-error">
                  {{ p }}
                </p>
                <UButton v-if="edits.has(key)" size="xs" color="neutral" variant="ghost" icon="i-lucide-undo-2" :label="t('editor.strings.undo')" class="self-start" @click="edits.delete(key)" />
              </li>
            </ul>
            <p class="text-sm text-muted">
              {{ t('editor.strings.help') }}
            </p>

            <section :aria-label="t('editor.submit.title')" class="flex flex-col gap-3 rounded-md border border-default p-4">
              <h2 class="font-label font-semibold text-highlighted">
                {{ pr ? t('editor.submit.title_pr', { n: pr }) : t('editor.submit.title') }}
              </h2>
              <p class="text-sm">
                {{ t('editor.strings.n_changed', { n: edits.size }, edits.size) }}
              </p>
              <UAlert v-if="result" color="success" variant="subtle" icon="i-lucide-check" :title="t('editor.submit.done', { n: result.number })" :actions="[{ label: t('editor.view_pr'), to: result.url, target: '_blank', variant: 'outline' }, { label: t('editor.my_edits'), to: '/editor/edits', variant: 'ghost' }]" />
              <UFormField v-if="!pr" :label="t('editor.submit.pr_title')" required>
                <UInput v-model="title" maxlength="120" class="w-full" />
              </UFormField>
              <UFormField :label="t('editor.submit.summary')" :help="t('editor.submit.summary_help')">
                <UTextarea v-model="summary" :rows="2" autoresize class="w-full" />
              </UFormField>
              <div class="flex flex-wrap gap-2">
                <UButton v-if="pr" icon="i-lucide-git-commit-horizontal" :label="t('editor.submit.add', { n: pr })" :loading="submitting" :disabled="!canSubmit" @click="submit(false)" />
                <template v-else>
                  <UButton icon="i-lucide-git-pull-request" :label="t('editor.submit.open')" :loading="submitting" :disabled="!canSubmit" @click="submit(false)" />
                  <UButton variant="outline" icon="i-lucide-git-pull-request-draft" :label="t('editor.submit.open_draft')" :disabled="!canSubmit" @click="submit(true)" />
                </template>
              </div>
              <p v-if="problems.length" class="text-sm text-error">
                {{ t('editor.submit.fix_first') }}
              </p>
            </section>
          </div>
        </UPageBody>
      </template>
    </AuthRequired>
  </UPage>
</template>
