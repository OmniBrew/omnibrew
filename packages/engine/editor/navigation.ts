import { isMap, isSeq, parseDocument, type Document, type YAMLMap, type YAMLSeq } from 'yaml'

/**
 * Tables of contents (`content/navigation/<collection>.yml`, B18): a `chapters:` list of
 * `{ id, title, sections }`, sections nesting the same way, ids being the collection's
 * record ids. A new manual or guide page needs an entry or the site never links it; a
 * deleted one must leave (plan/33 §1.8). Edited in place through yaml's Document, like the
 * UI strings: only the entry's lines change, and CRLF stays CRLF.
 */

export interface NavChapter {
  id: string
  /** i18n key of the chapter title. */
  title: string
  /** Ids of the chapter's top-level sections, in order. */
  sections: string[]
}

export class NavigationEditError extends Error {}

const read = (text: string) => {
  const doc = parseDocument(text.replace(/\r\n?/g, '\n'))
  if (doc.errors.length) throw new NavigationEditError(doc.errors[0]!.message.split('\n')[0])
  return doc
}
const write = (doc: Document, crlf: boolean) => {
  const out = doc.toString({ lineWidth: 0 })
  return crlf ? out.replace(/\n/g, '\r\n') : out
}
const chaptersOf = (doc: Document): YAMLSeq => {
  const seq = doc.get('chapters', true)
  if (!isSeq(seq)) throw new NavigationEditError('no chapters list')
  return seq
}
const idOf = (node: unknown) => (isMap(node) ? String((node as YAMLMap).get('id') ?? '') : '')

/** The chapters and their top-level sections. */
export function navigationChapters(text: string): NavChapter[] {
  return chaptersOf(read(text)).items.map((c) => {
    const sections = isMap(c) ? (c as YAMLMap).get('sections', true) : null
    return {
      id: idOf(c),
      title: isMap(c) ? String((c as YAMLMap).get('title') ?? '') : '',
      sections: isSeq(sections) ? sections.items.map(idOf) : [],
    }
  })
}

/** Every id anywhere in the file (chapters and nested sections). */
export function navigationIds(text: string): Set<string> {
  const out = new Set<string>()
  const walk = (seq: unknown) => {
    if (!isSeq(seq)) return
    for (const item of seq.items) {
      if (!isMap(item)) continue
      out.add(idOf(item))
      walk((item as YAMLMap).get('sections', true))
    }
  }
  walk(chaptersOf(read(text)))
  return out
}

/** Adds `{ id, sections: [] }` to a chapter, after a section (or first when `after` is null). */
export function addToNavigation(text: string, input: { chapter: string, after: string | null, id: string }): string {
  const doc = read(text)
  if (navigationIds(text).has(input.id)) throw new NavigationEditError(`${input.id} is already listed`)
  const chapter = chaptersOf(doc).items.find(c => idOf(c) === input.chapter)
  if (!isMap(chapter)) throw new NavigationEditError(`no chapter ${input.chapter}`)
  let sections: unknown = (chapter as YAMLMap).get('sections', true)
  if (!isSeq(sections)) {
    sections = doc.createNode([])
    ;(chapter as YAMLMap).set('sections', sections)
  }
  const seq = sections as YAMLSeq
  const at = input.after === null ? 0 : seq.items.findIndex(s => idOf(s) === input.after) + 1
  if (at === 0 && input.after !== null) throw new NavigationEditError(`no section ${input.after} in ${input.chapter}`)
  const entry = doc.createNode({ id: input.id, sections: [] })
  // `sections: []` stays inline, as every entry in the file has it.
  const inner = (entry as YAMLMap).get('sections', true)
  if (isSeq(inner)) inner.flow = true
  seq.items.splice(at, 0, entry)
  return write(doc, text.includes('\r\n'))
}

/** Removes an id wherever it is listed; unchanged text when it isn't. */
export function removeFromNavigation(text: string, id: string): string {
  const doc = read(text)
  let removed = false
  const walk = (seq: unknown) => {
    if (!isSeq(seq)) return
    const i = seq.items.findIndex(item => idOf(item) === id)
    if (i >= 0) {
      seq.items.splice(i, 1)
      removed = true
    }
    for (const item of seq.items) if (isMap(item)) walk((item as YAMLMap).get('sections', true))
  }
  for (const c of chaptersOf(doc).items) if (isMap(c)) walk((c as YAMLMap).get('sections', true))
  return removed ? write(doc, text.includes('\r\n')) : text
}

/** Where a collection's table of contents lives, by the content format's convention. */
export const navigationPath = (collection: string) => `content/navigation/${collection}.yml`
