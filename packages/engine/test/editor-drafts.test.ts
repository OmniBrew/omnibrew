import { describe, expect, it } from 'vitest'
import { createDraftStore, type DraftStorage } from '../app/utils/editor-drafts'

function memory(): DraftStorage & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return { data, getItem: k => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) }
}

describe('content editor drafts', () => {
  const path = 'content/powers/warp.md'

  it('keeps one draft per file and pull request, newest first', () => {
    const storage = memory()
    const drafts = createDraftStore(storage, 'me5e')
    drafts.save({ path, pr: null, baseSha: 'a'.repeat(40), text: 'one' }, new Date('2026-11-25T10:00:00Z'))
    drafts.save({ path, pr: 12, baseSha: 'b'.repeat(40), text: 'two' }, new Date('2026-11-25T11:00:00Z'))
    expect(drafts.get(path, null)?.text).toBe('one')
    expect(drafts.get(path, 12)?.text).toBe('two')
    expect(drafts.list().map(d => d.text)).toEqual(['two', 'one'])
    expect([...storage.data.keys()]).toEqual(['omnibrew:me5e:editor-drafts'])
  })

  it('drops a draft once submitted or discarded', () => {
    const drafts = createDraftStore(memory(), 'me5e')
    drafts.save({ path, pr: null, baseSha: null, text: 'x' })
    drafts.drop(path, null)
    expect(drafts.get(path, null)).toBeNull()
  })

  it('works with no storage and survives a broken entry', () => {
    const none = createDraftStore(null, 'me5e')
    none.save({ path, pr: null, baseSha: null, text: 'x' })
    expect(none.get(path, null)).toBeNull()
    const storage = memory()
    storage.data.set('omnibrew:me5e:editor-drafts', '{oops')
    expect(createDraftStore(storage, 'me5e').list()).toEqual([])
  })
})
