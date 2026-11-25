/** Result of persisting an image into the chat directory. */
export type SavedChatImage = {
  id: string
}

/** Image bytes loaded back from the chat directory. */
export type ChatImageContent = {
  base64: string
  mediaType: string
}
