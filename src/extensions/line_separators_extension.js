import { $createLineBreakNode, $getSelection, $isRangeSelection, $isTextNode, BEFORE_INPUT_COMMAND, COMMAND_PRIORITY_NORMAL, TextNode } from "lexical"
import { mergeRegister } from "@lexical/utils"
import LexxyExtension from "./lexxy_extension"

const LINE_SEPARATORS = /\r\n|[\n\r\u2028\u2029]/

// A literal line separator inside a text node renders as a break in the editor, or not at all,
// but never survives serialization to HTML. macOS text replacements deliver U+2028 LINE SEPARATOR,
// and other insertions can carry "\n", so however the text arrives, a transform converts whatever
// lands in a text node into line break nodes.
export class LineSeparatorsExtension extends LexxyExtension {
  get lexicalExtension() {
    return this.defineExtension({
      name: "lexxy/line-separators",
      register(editor) {
        return mergeRegister(
          editor.registerCommand(BEFORE_INPUT_COMMAND, $keepSeparatedTextFromBrowser, COMMAND_PRIORITY_NORMAL),
          editor.registerNodeTransform(TextNode, $replaceLineSeparatorWithLineBreak)
        )
      }
    })
  }
}

// With the caret inside a text node Lexical lets the browser insert committed text and reads the node
// back. Given a newline the browser splits the block instead, which Lexical reverts, and the text is
// lost. Lexical inserts longer text itself when the node is already dirty, so marking it is enough and
// leaves the target range, composition and caret to Lexical's own handler.
function $keepSeparatedTextFromBrowser(event) {
  const selection = $getSelection()

  if ($isRangeSelection(selection) && event.inputType === "insertText" && needsLexicalInsertion(event.data)) {
    const anchorNode = selection.anchor.getNode()
    if ($isTextNode(anchorNode)) anchorNode.markDirty()
  }

  return false
}

// Lexical turns a lone "\n" or "\n\n" into a line or paragraph break already, and marking the node for
// it would merge its undo step into the one before.
function needsLexicalInsertion(text) {
  return text?.length > 1 && text !== "\n\n" && text.search(LINE_SEPARATORS) !== -1
}

// Replaces the first separator only: the split leaves dirty text nodes behind, so Lexical re-runs
// the transform until none remain.
function $replaceLineSeparatorWithLineBreak(textNode) {
  const match = textNode.getTextContent().match(LINE_SEPARATORS)

  if (match) {
    let separatorNode
    if (match.index === 0) {
      [ separatorNode ] = textNode.splitText(match[0].length)
    } else {
      [ , separatorNode ] = textNode.splitText(match.index, match.index + match[0].length)
    }
    separatorNode.replace($createLineBreakNode())
  }
}
