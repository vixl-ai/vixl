export type StagedImage = {
  dataUrl: string
  mediaType: string
  source: string
  /** Tool call that loaded the image, set so runs can be matched to images. */
  toolCallId?: string
  /** Persisted chat image id, filled only when the save succeeded. */
  imageId?: string
}
