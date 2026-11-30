import { parseFrontMatter, parseYaml, stringifyRecord, stringifyYaml, toCrlf } from '../content/format'

/**
 * A record file as the editor holds it (plan/33 §1.4): the front matter's fields in their
 * file order, the markdown body, and the file's line endings. Writing goes through the
 * engine's one record writer (B26), so a file read and written with no change comes back
 * byte for byte (2,062 of ME's 2,063 files; the other one only changes quote style).
 */
export interface RecordFile {
  attributes: Record<string, unknown>
  body: string
  /** The file used CRLF line endings (the content repo is checked out with them). */
  crlf: boolean
}

export interface ReadRecordFile extends RecordFile {
  /** YAML errors (the file can't be edited in forms until they're fixed). */
  errors: string[]
  warnings: string[]
  /** The front matter was opened and never closed. */
  unterminated: boolean
}

/** Reads a record file's text. */
export function readRecordFile(text: string): ReadRecordFile {
  const parsed = parseFrontMatter(text)
  return {
    attributes: parsed.attributes,
    body: parsed.body.replace(/\s+$/, ''),
    crlf: text.includes('\r\n'),
    errors: parsed.errors,
    warnings: parsed.warnings,
    unterminated: parsed.unterminated,
  }
}

/** Writes a record file: the engine's writer, then CRLF when the file had it. */
export function writeRecordFile(file: RecordFile): string {
  const text = stringifyRecord(file.attributes, file.body)
  return file.crlf ? toCrlf(text) : text
}

/**
 * YAML dates (`date: 2017-01-09`, changelog) as `YYYY-MM-DD` strings. The form model is
 * plain JSON (the editor copies it through JSON), where a `Date` becomes a full timestamp
 * and would change the file; the writer prints the day string back exactly as it was.
 */
export function plainDates<T>(value: T): T {
  if (value instanceof Date) return value.toISOString().slice(0, 10) as T
  if (Array.isArray(value)) return value.map(plainDates) as T
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plainDates(v)])) as T
  return value
}

/** The record as the forms, validators and the rules take it: fields plus `id` and `body`, plain JSON. */
export function fileRecord(file: Pick<RecordFile, 'attributes' | 'body'>, id: string): Record<string, unknown> {
  return { ...plainDates(file.attributes), id, ...(file.body.trim() ? { body: file.body } : {}) }
}

/** The record's fields and body back as a file (`id` is the file name, never a field). */
export function recordFile(record: Record<string, unknown>, crlf: boolean): RecordFile {
  const { id: _id, body, ...attributes } = record
  return { attributes, body: typeof body === 'string' ? body : '', crlf }
}

/** Block YAML as content files hold it (an effect in the editor's YAML box). */
export { stringifyYaml }

/** A record's fields as the YAML between its `---` lines (the editor's "Fields (YAML)" tab). */
export function fieldsYaml(record: Record<string, unknown>): string {
  const { id: _id, body: _body, ...attributes } = record
  return Object.keys(attributes).length ? stringifyYaml(attributes) : ''
}

/** Reads the "Fields (YAML)" tab back: the fields, or the first YAML error. */
export function readFieldsYaml(text: string): { fields: Record<string, unknown> } | { error: string } {
  const { value, errors } = parseYaml(text.replace(/\r\n?/g, '\n'))
  if (errors.length) return { error: errors[0]! }
  if (value === null || value === undefined) return { fields: {} }
  if (typeof value !== 'object' || Array.isArray(value) || value instanceof Date) return { error: 'the fields must be "key: value" lines' }
  return { fields: plainDates(value as Record<string, unknown>) }
}
