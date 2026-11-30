<script setup lang="ts">
/**
 * A new content record (plan/33 §1.8): pick the type and a name, optionally a record to copy.
 * The id is made from the name and checked against the type's records (kept under Advanced:
 * Luke's answer 5). The record opens in the editor in "new" mode; nothing is written until it
 * is sent as a pull request.
 */
import { isRecordId, recordPath, slugId, uniqueId } from '@omnibrew/engine/editor'

const { t, te } = useI18n()
const route = useRoute()
const router = useRouter()
const session = useSession()
const editor = useContentEditor()

useSeoMeta({ title: () => t('editor.new.title'), robots: 'noindex' })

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

const collectionLabel = (c: string) => (te(`editor.collections.${c}`) ? t(`editor.collections.${c}`) : c)
const collections = computed(() => Object.keys(editor.sources).map(c => ({ value: c, label: collectionLabel(c) })).sort((a, b) => a.label.localeCompare(b.label)))
const collection = ref<string | null>(typeof route.query.collection === 'string' ? route.query.collection : null)
const name = ref('')
const from = ref<string | null>(null)
const customId = ref('')

const taken = (id: string) => Boolean(collection.value && editor.records?.get(collection.value)?.has(id))
const autoId = computed(() => (collection.value ? uniqueId(slugId(name.value), taken) : ''))
const id = computed(() => customId.value.trim() || autoId.value)
const idProblem = computed(() => {
  if (!id.value) return null
  if (!isRecordId(id.value)) return t('editor.new.bad_id')
  if (taken(id.value)) return t('editor.new.id_taken')
  return null
})
const fromItems = computed(() => editor.entries.filter(e => e.collection === collection.value).map(e => ({ value: e.path, label: e.name })))
watch(collection, () => (from.value = null))

const canCreate = computed(() => Boolean(collection.value && name.value.trim() && id.value && !idProblem.value))
function create() {
  if (!canCreate.value || !editor.game) return
  const path = recordPath(editor.game.def.sources, collection.value!, id.value)
  if (!path) return
  void router.push({ path: '/editor/edit', query: { path, new: '1', name: name.value.trim(), ...(from.value ? { from: from.value } : {}) } })
}
</script>

<template>
  <UPage>
    <AuthRequired>
      <UEmpty v-if="!editor.allowed" class="py-16" icon="i-lucide-lock" :title="t('editor.not_allowed_title')" :description="t('editor.not_allowed_text')" />
      <template v-else>
        <RecordHeader :title="t('editor.new.title')" :headline="t('editor.title')" :links="[{ label: t('editor.title'), icon: 'i-lucide-arrow-left', to: '/editor', variant: 'ghost' }]">
          <p class="mt-2 max-w-2xl text-muted">
            {{ t('editor.new.intro') }}
          </p>
        </RecordHeader>
        <UPageBody>
          <div v-if="state === 'loading'" class="flex justify-center py-16">
            <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-dimmed" />
          </div>
          <UAlert v-else-if="state === 'error'" color="error" variant="subtle" icon="i-lucide-circle-alert" :title="t('editor.load_failed')" />
          <form v-else class="flex max-w-2xl flex-col gap-4" @submit.prevent="create">
            <UFormField :label="t('editor.new.type')" required>
              <USelectMenu :model-value="collection ?? undefined" :items="collections" value-key="value" :placeholder="t('editor.new.pick_type')" class="w-full" @update:model-value="v => (collection = (v as string) ?? null)" />
            </UFormField>
            <UFormField :label="t('editor.new.name')" required>
              <UInput v-model="name" maxlength="80" class="w-full" />
            </UFormField>
            <UFormField v-if="collection" :label="t('editor.new.from')" :help="t('editor.new.from_help')">
              <USelectMenu :model-value="from ?? undefined" :items="fromItems" value-key="value" :placeholder="t('editor.new.blank')" class="w-full" @update:model-value="v => (from = (v as string) ?? null)" />
            </UFormField>
            <details class="text-sm">
              <summary class="cursor-pointer text-muted">
                {{ t('editor.advanced') }}
              </summary>
              <UFormField class="mt-2" :label="t('editor.record_id')" :help="t('editor.new.id_help')" :error="idProblem ?? undefined">
                <UInput v-model="customId" :placeholder="autoId" maxlength="80" spellcheck="false" class="w-full font-mono sm:w-80" />
              </UFormField>
            </details>
            <UButton type="submit" icon="i-lucide-file-plus" :label="t('editor.new.create')" :disabled="!canCreate" class="self-start" />
          </form>
        </UPageBody>
      </template>
    </AuthRequired>
  </UPage>
</template>
