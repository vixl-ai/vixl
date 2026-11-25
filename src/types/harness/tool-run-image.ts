/**
 * Reference to an image that a tool loaded into the model context. The bytes
 * live in the chat directory and are read on demand, so runs stay small.
 */
export type ToolRunImage = {
  id: string
  mediaType: string
  source: string
}
