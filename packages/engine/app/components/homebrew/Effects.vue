<script setup lang="ts">
/**
 * A record's effects (`mechanics`) as forms (plan/26 §1.3, decision 4): "Add effect" lists the
 * game's effect templates in plain words, grouped; each effect is a small form. An effect
 * whose type has no template (a record based on official content) is kept, shown as
 * "Advanced effect (kept as is)", and can be removed.
 *
 * In the content editor (plan/33 §1.5, `EDITOR_CONTEXT` provided) such an effect is editable
 * as YAML instead, and "Copy from a record" adds any effect another record has.
 */
import type { DropdownMenuItem } from '@nuxt/ui'
import type { EffectTemplate } from '@omnibrew/engine/schemas'
import { readFieldsYaml, stringifyYaml } from '@omnibrew/engine/editor'
import { EDITOR_CONTEXT } from '../../utils/editor-context'
import { cloneData, newEffect } from '../../utils/homebrew'

type Mech = Record<string, unknown> & { type?: string }
const props = defineProps<{ modelValue: unknown, errors?: Record<string, string[]> }>()
const emit = defineEmits<{ 'update:modelValue': [value: Mech[] | undefined] }>()
const { t, te } = useI18n()
const hb = useHomebrewRules()
const ctx = inject(EDITOR_CONTEXT, null)

const list = computed<Mech[]>(() => (Array.isArray(props.modelValue) ? props.modelValue as Mech[] : []))
const templates = computed<EffectTemplate[]>(() => hb.game?.def.homebrew?.effects ?? [])
const templateOf = (type?: string) => templates.value.find(e => e.type === type)

const menu = computed<DropdownMenuItem[][]>(() => {
  const groups = new Map<string, EffectTemplate[]>()
  for (const e of templates.value) groups.set(e.group, [...groups.get(e.group) ?? [], e])
  const out: DropdownMenuItem[][] = [...groups.entries()].map(([group, items]) => [
    { label: t(group), type: 'label' as const },
    ...items.map(e => ({ label: t(e.label), onSelect: () => emit('update:modelValue', [...list.value, newEffect(e)]) })),
  ])
  if (ctx) out.push([{ label: t('editor.effects.copy'), icon: 'i-lucide-copy', onSelect: () => (copying.value = true) }])
  return out
})

// --- the content editor: effects without a form as YAML ---
const yamlText = reactive<Record<number, string>>({})
const yamlError = reactive<Record<number, string | null>>({})
const yamlOf = (i: number) => yamlText[i] ?? stringifyYaml(list.value[i])
function setYaml(i: number, text: string) {
  yamlText[i] = text
  const read = readFieldsYaml(text)
  if ('error' in read) {
    yamlError[i] = read.error
    return
  }
  yamlError[i] = null
  update(i, read.fields)
}

// --- the content editor: copy an effect from another record ---
const copying = ref(false)
const copyQuery = ref('')
const copyFrom = ref<{ collection: string, id: string } | null>(null)
const copyResults = computed(() => {
  const q = copyQuery.value.trim().toLowerCase()
  if (!ctx || q.length < 2) return []
  const out: Array<{ collection: string, id: string, name: string, n: number, detail: string }> = []
  for (const [collection, recs] of ctx.records) {
    for (const [id, rec] of recs) {
      const n = Array.isArray(rec.mechanics) ? rec.mechanics.length : 0
      const name = ctx.nameOf(collection, id)
      // Names repeat (every class has a Fighting Style): say whose it is.
      const owner = typeof rec.klass === 'string' ? ctx.nameOf('classes', rec.klass) : null
      const detail = [te(`editor.collections.${collection}`) ? t(`editor.collections.${collection}`) : collection, owner].filter(Boolean).join(' · ')
      if (n && name.toLowerCase().includes(q)) out.push({ collection, id, name, n, detail })
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name)).slice(0, 30)
})
const sourceEffects = computed<Mech[]>(() => {
  const rec = copyFrom.value && ctx?.records.get(copyFrom.value.collection)?.get(copyFrom.value.id)
  return rec && Array.isArray(rec.mechanics) ? rec.mechanics as Mech[] : []
})
function copyEffect(m: Mech) {
  emit('update:modelValue', [...list.value, cloneData(m)])
  copying.value = false
  copyFrom.value = null
  copyQuery.value = ''
}
const effectName = (m: Mech) => (templateOf(m.type) ? t(templateOf(m.type)!.label) : String(m.type ?? ''))

const update = (i: number, m: Record<string, unknown>) => emit('update:modelValue', list.value.map((x, j) => (j === i ? m : x)))
function remove(i: number) {
  const next = list.value.filter((_, j) => j !== i)
  // YAML boxes are keyed by position: start them again from the effects.
  for (const k of Object.keys(yamlText)) Reflect.deleteProperty(yamlText, k)
  for (const k of Object.keys(yamlError)) Reflect.deleteProperty(yamlError, k)
  emit('update:modelValue', next.length ? next : undefined)
}
// Errors are keyed by dot paths (`mechanics.2.value`); those on the effect itself or a field it has no input for show under it.
const errorsAt = (i: number, path: string) => props.errors?.[`mechanics.${i}.${path}`]
const effectErrors = (i: number) => {
  const shown = new Set((templateOf(list.value[i]?.type)?.fields ?? []).map(f => `mechanics.${i}.${f.path}`))
  return Object.entries(props.errors ?? {}).filter(([p]) => (p === `mechanics.${i}` || p.startsWith(`mechanics.${i}.`)) && !shown.has(p)).flatMap(([, m]) => m)
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <p v-if="!list.length" class="text-sm text-muted">
      {{ t('homebrew.effects_empty') }}
    </p>
    <div v-for="(m, i) in list" :key="i" class="rounded-md border border-default bg-muted p-3" data-effect>
      <div class="mb-2 flex items-start gap-2">
        <div class="min-w-0 flex-1">
          <p class="font-label font-semibold text-highlighted">
            {{ templateOf(m.type) ? t(templateOf(m.type)!.label) : ctx ? t('editor.effects.yaml_effect') : t('homebrew.advanced_effect') }}
          </p>
          <p v-if="templateOf(m.type)?.help && te(templateOf(m.type)!.help!)" class="text-sm text-muted">
            {{ t(templateOf(m.type)!.help!) }}
          </p>
          <p v-else-if="!templateOf(m.type)" class="font-mono text-xs text-muted">
            {{ m.type }}
          </p>
        </div>
        <UButton size="sm" color="neutral" variant="ghost" icon="i-lucide-trash-2" :aria-label="t('homebrew.remove')" @click="remove(i)" />
      </div>
      <div v-if="templateOf(m.type)?.fields.length" class="grid gap-3 sm:grid-cols-2">
        <HomebrewField
          v-for="fl in templateOf(m.type)!.fields.filter(x => fieldShown(x, m))"
          :key="fl.path"
          :field="fl"
          :record="m"
          :errors="errorsAt(i, fl.path)"
          :class="fl.input.kind === 'damage-list' || ('long' in fl.input && fl.input.long) ? 'sm:col-span-2' : ''"
          @update="r => update(i, r)"
        />
      </div>
      <div v-else-if="!templateOf(m.type) && ctx" class="flex flex-col gap-1">
        <UTextarea
          :model-value="yamlOf(i)"
          :rows="3"
          autoresize
          spellcheck="false"
          :aria-label="t('editor.effects.yaml_effect')"
          :color="yamlError[i] ? 'error' : undefined"
          class="w-full font-mono text-sm"
          @update:model-value="v => setYaml(i, String(v))"
        />
        <p v-if="yamlError[i]" class="text-sm text-error" role="alert">
          {{ t('editor.yaml_error', { message: yamlError[i] }) }}
        </p>
      </div>
      <p v-for="(e, n) in effectErrors(i)" :key="n" class="mt-2 text-sm text-error">
        {{ e }}
      </p>
    </div>
    <UDropdownMenu :items="menu" :content="{ align: 'start' }" :ui="{ content: 'max-h-80' }">
      <UButton variant="outline" icon="i-lucide-plus" :label="t('homebrew.add_effect')" class="self-start" />
    </UDropdownMenu>

    <UModal v-if="ctx" v-model:open="copying" :title="t('editor.effects.copy')">
      <template #body>
        <div class="flex flex-col gap-3 text-sm">
          <template v-if="!copyFrom">
            <UInput v-model="copyQuery" type="search" icon="i-lucide-search" :placeholder="t('editor.effects.copy_search')" :aria-label="t('editor.effects.copy_search')" class="w-full" autofocus />
            <ul v-if="copyResults.length" class="divide-y divide-default rounded-md border border-default">
              <li v-for="r in copyResults" :key="`${r.collection}/${r.id}`">
                <button type="button" class="flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-start hover:bg-elevated" @click="copyFrom = { collection: r.collection, id: r.id }">
                  <span class="min-w-0">
                    <span class="block font-medium text-highlighted">{{ r.name }}</span>
                    <span class="block text-xs text-muted">{{ r.detail }}</span>
                  </span>
                  <span class="shrink-0 text-muted">{{ t('editor.effects.n_effects', { n: r.n }, r.n) }}</span>
                </button>
              </li>
            </ul>
            <p v-else class="text-muted">
              {{ copyQuery.trim().length < 2 ? t('editor.effects.copy_help') : t('editor.no_results') }}
            </p>
          </template>
          <template v-else>
            <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-arrow-left" :label="ctx.nameOf(copyFrom.collection, copyFrom.id)" class="self-start" @click="copyFrom = null" />
            <ul class="flex flex-col gap-2">
              <li v-for="(m, n) in sourceEffects" :key="n" class="rounded-md border border-default p-2">
                <div class="flex items-start justify-between gap-2">
                  <span class="font-medium text-highlighted">{{ effectName(m) }}</span>
                  <UButton size="xs" icon="i-lucide-copy" :label="t('editor.effects.copy_this')" @click="copyEffect(m)" />
                </div>
                <pre class="mt-1 overflow-x-auto font-mono text-xs whitespace-pre-wrap text-muted">{{ stringifyYaml(m) }}</pre>
              </li>
            </ul>
          </template>
        </div>
      </template>
    </UModal>
  </div>
</template>
