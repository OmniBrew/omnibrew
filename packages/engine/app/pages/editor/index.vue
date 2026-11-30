<script setup lang="ts">
/**
 * The content editor's start page (plan/33 §1.2): search every record by name, or browse a
 * collection. Editors and admins only; anyone else sees that the page isn't for them.
 * Ids stay out of sight (Luke's answer 5): lists and search show names.
 */
const { t, te } = useI18n()
const route = useRoute()
const router = useRouter()
const session = useSession()
const editor = useContentEditor()

useSeoMeta({ title: () => t('editor.title'), robots: 'noindex' })

const state = ref<'loading' | 'ready' | 'error'>('loading')
watch(() => session.signedIn && editor.allowed, async (ok) => {
  if (!ok) return
  try {
    await editor.load()
    state.value = 'ready'
  }
  catch {
    state.value = 'error'
  }
}, { immediate: true })

const query = ref(typeof route.query.q === 'string' ? route.query.q : '')
const collection = computed(() => (typeof route.query.collection === 'string' ? route.query.collection : null))
const collectionLabel = (c: string) => (te(`editor.collections.${c}`) ? t(`editor.collections.${c}`) : c.replaceAll('-', ' ').replace(/^\w/, x => x.toUpperCase()))

const counts = computed(() => {
  const out = new Map<string, number>()
  for (const e of editor.entries) out.set(e.collection, (out.get(e.collection) ?? 0) + 1)
  return [...out].map(([c, n]) => ({ collection: c, label: collectionLabel(c), n })).sort((a, b) => a.label.localeCompare(b.label))
})

const norm = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
const results = computed(() => {
  const q = norm(query.value.trim())
  const list = collection.value ? editor.entries.filter(e => e.collection === collection.value) : editor.entries
  if (!q) return collection.value ? list : []
  return list.filter(e => norm(e.name).includes(q)).slice(0, 100)
})

function pick(c: string | null) {
  void router.replace({ query: { ...route.query, collection: c ?? undefined } })
}
const editLink = (path: string) => ({ path: '/editor/edit', query: { path } })
</script>

<template>
  <UPage>
    <AuthRequired>
      <UEmpty v-if="!editor.allowed" class="py-16" icon="i-lucide-lock" :title="t('editor.not_allowed_title')" :description="t('editor.not_allowed_text')" />
      <template v-else>
        <RecordHeader :title="t('editor.title')" :headline="t('editor.headline')" :links="[{ label: t('editor.my_edits'), icon: 'i-lucide-git-pull-request', to: '/editor/edits', variant: 'outline' }]">
          <p class="mt-2 max-w-2xl text-muted">
            {{ t('editor.intro') }}
          </p>
          <!-- The UI strings, admins only (Luke's answer 7). -->
          <div class="mt-3 flex flex-wrap gap-2">
            <UButton size="sm" icon="i-lucide-file-plus" :label="t('editor.new.title')" :to="{ path: '/editor/new', query: collection ? { collection } : {} }" />
            <UButton v-if="editor.isAdmin" size="sm" variant="outline" icon="i-lucide-languages" :label="t('editor.strings.title')" to="/editor/strings" />
          </div>
        </RecordHeader>
        <UPageBody>
          <div v-if="state === 'loading'" class="flex justify-center py-16">
            <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-dimmed" />
          </div>
          <UAlert v-else-if="state === 'error'" color="error" variant="subtle" icon="i-lucide-circle-alert" :title="t('editor.load_failed')" />
          <div v-else class="flex flex-col gap-6">
            <UInput v-model="query" type="search" icon="i-lucide-search" size="lg" :placeholder="t('editor.search_placeholder')" :aria-label="t('editor.search_placeholder')" class="w-full max-w-xl" autofocus />

            <section v-if="collection || query.trim()" :aria-label="t('editor.results')">
              <div class="mb-3 flex flex-wrap items-center gap-2">
                <h2 class="font-label text-lg font-semibold text-highlighted">
                  {{ collection ? collectionLabel(collection) : t('editor.results') }}
                </h2>
                <span class="text-sm text-muted">{{ t('editor.n_records', { n: results.length }, results.length) }}</span>
                <UButton v-if="collection" size="xs" color="neutral" variant="ghost" icon="i-lucide-x" :label="t('editor.all_collections')" @click="pick(null)" />
              </div>
              <ul v-if="results.length" class="divide-y divide-default rounded-md border border-default">
                <li v-for="e in results" :key="e.path">
                  <ULink :to="editLink(e.path)" class="flex min-h-11 items-center justify-between gap-3 px-3 py-2 hover:bg-elevated">
                    <span class="font-medium text-highlighted">{{ e.name }}</span>
                    <span v-if="!collection" class="shrink-0 text-sm text-muted">{{ collectionLabel(e.collection) }}</span>
                  </ULink>
                </li>
              </ul>
              <p v-else class="text-muted">
                {{ t('editor.no_results') }}
              </p>
            </section>

            <section v-if="!collection" :aria-label="t('editor.collections_title')">
              <h2 class="mb-3 font-label text-lg font-semibold text-highlighted">
                {{ t('editor.collections_title') }}
              </h2>
              <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                <UButton v-for="c in counts" :key="c.collection" color="neutral" variant="outline" class="min-h-11 justify-between" @click="pick(c.collection)">
                  <span>{{ c.label }}</span>
                  <UBadge color="neutral" variant="subtle">
                    {{ c.n }}
                  </UBadge>
                </UButton>
              </div>
            </section>
          </div>
        </UPageBody>
      </template>
    </AuthRequired>
  </UPage>
</template>
