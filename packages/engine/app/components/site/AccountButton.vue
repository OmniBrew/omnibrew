<script setup lang="ts">
/** Sign-in button, or the signed-in user's menu. Hidden when the site has no backend. */
import type { DropdownMenuItem } from '@nuxt/ui'

const session = useSession()
const route = useRoute()
const { t } = useI18n()

const signInLink = computed(() => ({ path: '/auth/sign-in', query: route.path.startsWith('/auth/') ? {} : { redirect: route.fullPath } }))
const items = computed<DropdownMenuItem[][]>(() => [
  [{ label: t('auth.signed_in_as', { email: session.user?.email ?? '' }), type: 'label' }],
  [
    { label: t('auth.profile_title'), icon: 'i-lucide-user-round-cog', to: '/profile' },
    { label: t('characters.title'), icon: 'i-lucide-users-round', to: '/characters' },
    { label: t('bookmarks_title'), icon: 'i-lucide-bookmark', to: '/bookmarks' },
    { label: t('homebrew.my_title'), icon: 'i-lucide-flask-conical', to: '/homebrew/my-homebrew' },
    // The content editor (plan/33): only for its Cognito groups (the pages and the API check again).
    ...(session.user?.groups.some(g => g === 'editors' || g === 'admins') ? [{ label: t('editor.title'), icon: 'i-lucide-file-pen-line', to: '/editor' }] : []),
  ],
  [{ label: t('auth.sign_out'), icon: 'i-lucide-log-out', onSelect: () => session.logOut() }],
])
</script>

<template>
  <ClientOnly>
    <template v-if="session.enabled">
      <UDropdownMenu v-if="session.signedIn" :items="items">
        <UButton color="neutral" variant="ghost" icon="i-lucide-circle-user-round" :aria-label="t('auth.account')" />
      </UDropdownMenu>
      <UButton
        v-else-if="session.status === 'signedOut'"
        variant="outline"
        size="sm"
        :to="signInLink"
        :aria-label="t('auth.sign_in')"
        :ui="{ leadingIcon: 'sm:hidden' }"
        icon="i-lucide-log-in"
        class="max-sm:ring-0 max-sm:text-muted"
      >
        <span class="hidden sm:inline">{{ t('auth.sign_in') }}</span>
      </UButton>
    </template>
  </ClientOnly>
</template>
