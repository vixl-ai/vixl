import type { ChatArtifact } from '@/types/chat/chat-artifact'

export default (url: string): ChatArtifact | null => {
  const match = /^vixl-file:([^#?\s]+)(?:#L([1-9]\d*))?$/.exec(url)
  if (!match?.[1] || match[0] !== url) {
    return null
  }

  let segments: string[]
  try {
    segments = match[1].split('/').map((segment) => decodeURIComponent(segment))
  } catch {
    return null
  }

  if (segments.some((segment) =>
    !segment || segment.trim() !== segment || segment === '.' || segment === '..' ||
    /[/:\\]/.test(segment) || Array.from(segment).some((char) => {
      const code = char.charCodeAt(0)
      return code < 32 || code === 127
    }),
  )) {
    return null
  }

  const startLine = match[2] ? Number(match[2]) : undefined
  if (startLine !== undefined && !Number.isSafeInteger(startLine)) {
    return null
  }

  return { kind: 'file', path: segments.join('/'), startLine }
}
