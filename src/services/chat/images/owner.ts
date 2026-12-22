import type { ChatMeta } from '@/types/chat/chat-meta'

const chatImageOwnerKey: InjectionKey<
  () => Readonly<Ref<Pick<ChatMeta, 'projectSlug' | 'id'> | null>> | undefined
> = Symbol('chatImageOwner')

export default chatImageOwnerKey
