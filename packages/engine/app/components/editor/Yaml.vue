<script setup lang="ts">
/**
 * The "Fields (YAML)" tab (plan/33 §1.5): every field of the record as the file holds it,
 * for fields without a form. Read as the mod types; a change is passed on only when it
 * parses, and a YAML mistake shows its message instead.
 */
import { fieldsYaml, readFieldsYaml } from '@omnibrew/engine/editor'

type Rec = Record<string, unknown>
const props = defineProps<{ record: Rec, readonly?: boolean }>()
const emit = defineEmits<{ update: [fields: Rec] }>()
const { t } = useI18n()

const text = ref(fieldsYaml(props.record))
const error = ref<string | null>(null)
let typing = false
// A change made in another tab rewrites the text, unless it came from here.
watch(() => props.record, (r) => {
  if (!typing) text.value = fieldsYaml(r)
  typing = false
}, { deep: true })

function input(value: string) {
  text.value = value
  const read = readFieldsYaml(value)
  if ('error' in read) {
    error.value = read.error
    return
  }
  error.value = null
  typing = true
  emit('update', read.fields)
}
</script>

<template>
  <div class="flex flex-col gap-2">
    <p class="text-sm text-muted">
      {{ t('editor.yaml_help') }}
    </p>
    <UTextarea
      :model-value="text"
      :rows="16"
      autoresize
      :readonly="readonly"
      :aria-label="t('editor.tabs.yaml')"
      :aria-invalid="error ? 'true' : undefined"
      :color="error ? 'error' : undefined"
      spellcheck="false"
      class="w-full font-mono text-sm"
      @update:model-value="v => input(String(v))"
    />
    <p v-if="error" class="text-sm text-error" role="alert">
      {{ t('editor.yaml_error', { message: error }) }}
    </p>
  </div>
</template>
