import type { ToolRunImage } from '@/types/harness/tool-run-image'

const nonEmptyString = (value: unknown): string | null =>
  typeof value === 'string' && value.length > 0 ? value : null

const parseToolRunImage = (value: unknown): ToolRunImage | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }
  const record = value as Record<string, unknown>
  const id = nonEmptyString(record.id)
  const mediaType = nonEmptyString(record.mediaType)
  const source = nonEmptyString(record.source)
  if (!id || !mediaType || !source) {
    return null
  }
  return { id, mediaType, source }
}

/**
 * Hydrate persisted image refs defensively: rows written by other builds (or
 * damaged files) must never break a chat reload, so malformed entries drop.
 */
export default (value: unknown): ToolRunImage[] | undefined => {
  if (!Array.isArray(value)) {
    return undefined
  }
  const images = value.flatMap((entry) => {
    const image = parseToolRunImage(entry)
    return image ? [image] : []
  })
  return images.length > 0 ? images : undefined
}
