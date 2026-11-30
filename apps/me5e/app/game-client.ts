/**
 * ME5e's parts for the character pages (the engine's `#game-client`, plan/24): the game
 * definition the rules engine runs, the old-character migrator for imports, and ME's
 * sheet panels and resource displays. Only the character pages import this module.
 */
import type { EditorParts, ImportReport, LegacyImporter, LegacyLocalData, SheetParts } from '@omnibrew/engine/app/game-client'
import { defineAsyncComponent } from 'vue'
import Consumables from './components/me/sheet/Consumables.vue'
import Reputation from './components/me/sheet/Reputation.vue'
import ResourceBarrier from './components/me/sheet/ResourceBarrier.vue'
import ResourceBarrierTicks from './components/me/sheet/ResourceBarrierTicks.vue'
import ResourceConsumable from './components/me/sheet/ResourceConsumable.vue'
import ResourceHeat from './components/me/sheet/ResourceHeat.vue'
import ResourceOmniGel from './components/me/sheet/ResourceOmniGel.vue'
import Shields from './components/me/sheet/Shields.vue'

export { me5eDefinition as definition } from '../game/definition'

export const importLegacy = (): Promise<LegacyImporter> => import('../migrate/character').then(m => (raw, opts) => {
  const { character, report } = m.migrateCharacter(raw, opts)
  return { character, report: report as unknown as ImportReport }
})

/** The live site's `v140` browser storage (plan/28 §2), loaded on demand. */
export const legacyLocal = (): Promise<(storage: Pick<Storage, 'getItem'>) => LegacyLocalData | null> => import('../migrate/local').then(m => m.readLegacyLocal)

export const sheet: SheetParts = {
  slots: {
    side: [Reputation],
    gear: [Consumables],
    settings: [Shields],
  },
  resources: {
    'heat': ResourceHeat,
    'gear-consumable': ResourceConsumable,
    'omni-gel': ResourceOmniGel,
    'barrier': ResourceBarrier,
    'barrier-ticks': ResourceBarrierTicks,
  },
}

export { meHomebrewParts as homebrew } from '../game/homebrew-preview'

/**
 * The content editor's page preview (plan/33 §1.6): ME's record page components by collection,
 * loaded only when the preview shows one (the character pages import this module too).
 */
export const editor: EditorParts = {
  pages: {
    powers: { component: defineAsyncComponent(() => import('./components/me/PowerInfo.vue')), prop: 'power' },
    weapons: { component: defineAsyncComponent(() => import('./components/me/WeaponInfo.vue')), prop: 'weapon' },
    armor: { component: defineAsyncComponent(() => import('./components/me/ArmorInfo.vue')), prop: 'armor' },
    gear: { component: defineAsyncComponent(() => import('./components/me/GearInfo.vue')), prop: 'gear' },
    mods: { component: defineAsyncComponent(() => import('./components/me/ModInfo.vue')), prop: 'mod' },
  },
}
