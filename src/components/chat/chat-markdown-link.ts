import { h, type FunctionalComponent } from 'vue'
import { NODE_RENDERERS, NodeList, type LinkNodeRendererProps } from 'vue-stream-markdown'
import ChatArtifactLink from '@/components/chat/ChatArtifactLink.vue'
import parseFileCitation from '@/utils/markdown/parse-file-citation'

const ChatMarkdownLink: FunctionalComponent<LinkNodeRendererProps> = (props) => {
  if (!props.node.url.startsWith('vixl-file:')) {
    return h(NODE_RENDERERS.link, props)
  }

  const renderLabel = () => h(NodeList, {
    ...props,
    nodes: props.node.children,
    parentNode: props.node,
    deep: props.deep + 1,
  })
  const citation = parseFileCitation(props.node.url)
  if (!citation || props.node.loading || props.markdownParser.hasLoadingNode(props.node.children)) {
    return renderLabel()
  }

  return h(ChatArtifactLink, { artifact: citation, workspaceCitation: true }, {
    default: renderLabel,
  })
}

ChatMarkdownLink.props = [
  'node', 'nodeKey', 'markdownParser', 'nodeRenderers', 'deep', 'parentNode', 'prevNode',
  'nextNode', 'hideCaret', 'blockIndex', 'blocks',
]
ChatMarkdownLink.inheritAttrs = false

export default ChatMarkdownLink
