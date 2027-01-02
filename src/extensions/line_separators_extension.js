import { $createLineBreakNode, TextNode } from "lexical"
import LexxyExtension from "./lexxy_extension"

const LINE_SEPARATORS = /\r\n|[\n\r\u2028\u2029]/g
const LINE_SEPARATOR = /^(?:\r\n|[\n\r\u2028\u2029])$/

// A literal line separator inside a text node renders as a break in the editor, or not at all,
// but never survives serialization to HTML. macOS text replacements deliver U+2028 LINE SEPARATOR,
// and other insertions can carry "\n", so however the text arrives, a transform converts whatever
// lands in a text node into line break nodes.
export class LineSeparatorsExtension extends LexxyExtension {
  get lexicalExtension() {
    return this.defineExtension({
      name: "lexxy/line-separators",
      register(editor) {
        return editor.registerNodeTransform(TextNode, $replaceLineSeparatorsWithLineBreaks)
      }
    })
  }
}

// Splits the text node around every separator in one pass. Replacing one separator per transform
// run would cost a pass per separator, and Lexical gives up on an update after 100 passes.
function $replaceLineSeparatorsWithLineBreaks(textNode) {
  const offsets = [ ...textNode.getTextContent().matchAll(LINE_SEPARATORS) ]
    .flatMap(({ index, 0: separator }) => [ index, index + separator.length ])

  if (offsets.length === 0) return

  for (const piece of textNode.splitText(...offsets)) {
    if (LINE_SEPARATOR.test(piece.getTextContent())) piece.replace($createLineBreakNode())
  }
}
