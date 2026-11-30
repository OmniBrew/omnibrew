<script setup lang="ts">
/**
 * My edits (plan/33 §1.2): the signed-in editor's pull requests, newest first, each with
 * its state, the Validate content check, reviews and comments (read from GitHub through the
 * content-editor function), a reply box (posted in the mod's name), and "Edit again" for
 * each file of an open one. Reviewers approve and merge on GitHub (Luke's answer 1).
 */
import type { EditSummary } from '@omnibrew/engine/editor/server'
import { escapeTags } from '../../utils/homebrew'

const { t, d } = useI18n()
const session = useSession()
const editor = useContentEditor()
const toast = useToast()

useSeoMeta({ title: () => t('editor.my_edits'), robots: 'noindex' })

const edits = ref<EditSummary[]>([])
const state = ref<'loading' | 'ready' | 'error'>('loading')
async function load() {
  state.value = 'loading'
  try {
    edits.value = await (await useUserData())!.editor.myEdits()
    state.value = 'ready'
  }
  catch {
    state.value = 'error'
  }
}
watch(() => session.signedIn && editor.allowed, ok => ok && load(), { immediate: true })

const stateColor = (e: EditSummary) => (e.state === 'merged' ? 'success' : e.state === 'closed' ? 'neutral' : e.draft ? 'warning' : 'info')
const stateLabel = (e: EditSummary) => t(`editor.edits.state.${e.state === 'open' && e.draft ? 'draft' : e.state}`)
function check(e: EditSummary): { color: 'success' | 'error' | 'warning' | 'neutral', icon: string, label: string } {
  if (!e.check) return { color: 'neutral', icon: 'i-lucide-circle-dashed', label: t('editor.edits.check.none') }
  if (e.check.status !== 'completed') return { color: 'warning', icon: 'i-lucide-loader-circle', label: t('editor.edits.check.running') }
  return e.check.conclusion === 'success'
    ? { color: 'success', icon: 'i-lucide-circle-check', label: t('editor.edits.check.passed') }
    : { color: 'error', icon: 'i-lucide-circle-x', label: t('editor.edits.check.failed') }
}
const when = (iso: string | null) => (iso ? d(new Date(iso), { dateStyle: 'medium', timeStyle: 'short' }) : '')
const fileName = (path: string) => path.split('/').pop()!.replace(/\.(md|yml)$/, '')

const replies = reactive<Record<number, string>>({})
const sending = ref<number | null>(null)
async function reply(e: EditSummary) {
  const text = replies[e.number]?.trim()
  if (!text) return
  sending.value = e.number
  try {
    await (await useUserData())!.editor.comment(e.number, text)
    replies[e.number] = ''
    toast.add({ title: t('editor.edits.replied'), color: 'success', icon: 'i-lucide-check' })
    await load()
  }
  catch (err) {
    toast.add({ title: t('editor.submit.failed'), description: (err as Error).message, color: 'error', icon: 'i-lucide-circle-alert' })
  }
  finally {
    sending.value = null
  }
}
</script>

<template>
  <UPage>
    <AuthRequired>
      <UEmpty v-if="!editor.allowed" class="py-16" icon="i-lucide-lock" :title="t('editor.not_allowed_title')" :description="t('editor.not_allowed_text')" />
      <template v-else>
        <RecordHeader :title="t('editor.my_edits')" :headline="t('editor.title')" :links="[{ label: t('editor.title'), icon: 'i-lucide-arrow-left', to: '/editor', variant: 'ghost' }]">
          <p class="mt-2 max-w-2xl text-muted">
            {{ t('editor.edits.intro') }}
          </p>
          <UButton class="mt-3" size="sm" variant="outline" icon="i-lucide-refresh-cw" :label="t('editor.edits.refresh')" :loading="state === 'loading'" @click="load()" />
        </RecordHeader>
        <UPageBody>
          <div v-if="state === 'loading'" class="flex justify-center py-16">
            <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-dimmed" />
          </div>
          <UAlert v-else-if="state === 'error'" color="error" variant="subtle" icon="i-lucide-circle-alert" :title="t('editor.load_failed')" :actions="[{ label: t('homebrew.retry'), onClick: () => load(), variant: 'outline' }]" />
          <UEmpty v-else-if="!edits.length" class="py-16" icon="i-lucide-git-pull-request" :title="t('editor.edits.empty')" :actions="[{ label: t('editor.title'), to: '/editor', variant: 'outline' }]" />
          <ul v-else class="flex flex-col gap-4">
            <li v-for="e in edits" :key="e.number" class="rounded-md border border-default p-4">
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div class="min-w-0">
                  <h2 class="font-label font-semibold text-highlighted">
                    <ULink :to="e.url" target="_blank" class="text-highlighted hover:underline">
                      {{ e.title }} <span class="text-muted">#{{ e.number }}</span>
                    </ULink>
                  </h2>
                  <p class="text-sm text-muted">
                    {{ t('editor.edits.updated', { when: when(e.updatedAt) }) }}
                  </p>
                </div>
                <div class="flex flex-wrap gap-2">
                  <UBadge :color="stateColor(e)" variant="subtle">
                    {{ stateLabel(e) }}
                  </UBadge>
                  <UBadge :color="check(e).color" variant="subtle" :icon="check(e).icon">
                    {{ check(e).label }}
                  </UBadge>
                </div>
              </div>

              <p v-if="e.check?.conclusion === 'failure'" class="mt-2 text-sm">
                {{ t('editor.edits.check_failed_help') }}
                <ULink :to="e.check.url" target="_blank" class="text-primary underline">
                  {{ t('editor.edits.check_details') }}
                </ULink>
              </p>

              <div class="mt-3 flex flex-wrap gap-2">
                <template v-for="f in e.files" :key="f">
                  <UButton v-if="e.state === 'open'" size="sm" variant="outline" icon="i-lucide-pencil" :label="t('editor.edits.edit_again', { name: fileName(f) })" :to="{ path: '/editor/edit', query: { path: f, pr: String(e.number) } }" />
                  <UBadge v-else color="neutral" variant="outline">
                    {{ fileName(f) }}
                  </UBadge>
                </template>
              </div>

              <div v-if="e.reviews.length || e.comments.length" class="mt-4 flex flex-col gap-3 border-t border-default pt-3">
                <h3 class="eyebrow">
                  {{ t('editor.edits.conversation') }}
                </h3>
                <article v-for="r in e.reviews.filter(x => x.body || x.state !== 'COMMENTED')" :key="`r${r.url}`" class="text-sm">
                  <p class="text-muted">
                    <span class="font-medium text-highlighted">{{ r.user }}</span> · {{ t(`editor.edits.review.${r.state.toLowerCase()}`) }} · {{ when(r.at) }}
                  </p>
                  <MDC v-if="r.body" :value="escapeTags(r.body)" class="prose-record" />
                </article>
                <article v-for="c in e.comments" :key="c.url" class="text-sm">
                  <p class="text-muted">
                    <span class="font-medium text-highlighted">{{ c.bot ? t('editor.edits.via_editor') : c.user }}</span> · {{ when(c.at) }}<template v-if="c.path">
                      · <span class="font-mono">{{ fileName(c.path) }}</span>
                    </template>
                  </p>
                  <MDC :value="escapeTags(c.body)" class="prose-record" />
                </article>
              </div>

              <form v-if="e.state === 'open'" class="mt-3 flex flex-col gap-2" @submit.prevent="reply(e)">
                <UTextarea v-model="replies[e.number]" :rows="2" autoresize :placeholder="t('editor.edits.reply_placeholder')" :aria-label="t('editor.edits.reply')" class="w-full" />
                <UButton type="submit" size="sm" icon="i-lucide-send" :label="t('editor.edits.reply')" :loading="sending === e.number" :disabled="!replies[e.number]?.trim()" class="self-start" />
              </form>
            </li>
          </ul>
        </UPageBody>
      </template>
    </AuthRequired>
  </UPage>
</template>
