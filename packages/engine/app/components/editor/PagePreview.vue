<script setup lang="ts">
/**
 * The content editor's page preview (plan/33 §1.6): the draft as its reference page shows it.
 * The text is parsed with the same MDC parser Nuxt Content uses at build, as the mod types,
 * and the record goes to the game's component for that page (`#game-client` `editor.pages`:
 * ME's power, weapon, armor, gear and mod pages); any other collection shows its title and
 * text. Components that look up other records (`::edge-list`, `:condition`) do so as on the site.
 */
import { editor as gameEditor } from '#game-client'

type Rec = Record<string, unknown>
const props = defineProps<{ collection: string, record: Rec }>()
const { t } = useI18n()

const parsed = shallowRef<unknown>(null)
const failed = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
watch(() => props.record.body, (body) => {
  clearTimeout(timer)
  timer = setTimeout(async () => {
    try {
      parsed.value = String(body ?? '').trim() ? (await parseMarkdown(String(body))).body : null
      failed.value = false
    }
    catch {
      failed.value = true
    }
  }, 300)
}, { immediate: true })

const doc = computed(() => ({ ...props.record, ...(parsed.value ? { body: parsed.value } : { body: undefined }) }))
const page = computed(() => gameEditor?.pages[props.collection] ?? null)
const title = computed(() => String(props.record.name ?? props.record.title ?? ''))
</script>

<template>
  <div class="flex flex-col gap-3" data-page-preview>
    <p class="text-sm text-muted">
      {{ t('editor.preview.note') }}
    </p>
    <p v-if="failed" class="text-sm text-warning">
      {{ t('editor.preview.parse_failed') }}
    </p>
    <article class="rounded-md border border-default p-4">
      <h2 class="mb-4 font-display text-2xl font-bold text-highlighted">
        {{ title }}
      </h2>
      <component :is="page.component" v-if="page" v-bind="{ [page.prop]: doc }" />
      <ContentRenderer v-else-if="parsed" :value="doc" class="prose-record" />
      <p v-else class="text-sm text-muted">
        {{ t('editor.preview.no_text') }}
      </p>
    </article>
  </div>
</template>
