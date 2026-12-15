import { $createParagraphNode, $getSelection, $isLineBreakNode, $isParagraphNode, $isRangeSelection, $isTextNode, $splitNode, COMMAND_PRIORITY_HIGH, COMMAND_PRIORITY_NORMAL, INSERT_PARAGRAPH_COMMAND, KEY_ARROW_DOWN_COMMAND, KEY_BACKSPACE_COMMAND, ParagraphNode, defineExtension } from "lexical"
import { CodeNode } from "@lexical/code"
import { ListItemNode } from "@lexical/list"
import { $isQuoteNode, QuoteNode } from "@lexical/rich-text"
import { $findMatchingParent, $getNearestNodeOfType, mergeRegister } from "@lexical/utils"
import { EarlyEscapeCodeNode } from "../nodes/early_escape_code_node"
import { EarlyEscapeListItemNode } from "../nodes/early_escape_list_item_node"
import { $containsRangeSelection, $isAtBlockStart, $isBlankNode, $isCursorOnLastLine, $isShadowRoot, $trimTrailingBlankNodes } from "../helpers/lexical_helper"
import LexxyExtension from "./lexxy_extension"

export class FormatEscapeExtension extends LexxyExtension {

  get enabled() {
    return this.editorElement.supportsRichText
  }

  get allowedElements() {
    return [ { tag: "ol", attributes: [ "start" ] }, { tag: "li", attributes: [ "value" ] } ]
  }

  get lexicalExtension() {
    return defineExtension({
      name: "lexxy/format-escape",
      nodes: [
        EarlyEscapeCodeNode,
        { replace: CodeNode, with: (node) => new EarlyEscapeCodeNode(node.getLanguage()), withKlass: EarlyEscapeCodeNode },
        EarlyEscapeListItemNode,
        { replace: ListItemNode, with: () => new EarlyEscapeListItemNode(), withKlass: EarlyEscapeListItemNode },
      ],
      register(editor) {
        return mergeRegister(
          editor.registerCommand(
            INSERT_PARAGRAPH_COMMAND,
            () => $handleInsertParagraph(),
            COMMAND_PRIORITY_HIGH
          ),
          editor.registerCommand(
            KEY_ARROW_DOWN_COMMAND,
            (event) => $handleArrowDownInCodeBlock(event),
            COMMAND_PRIORITY_NORMAL
          ),
          editor.registerCommand(
            KEY_BACKSPACE_COMMAND,
            (event) => $unquoteBlankQuoteAfterShadowRoot(event),
            COMMAND_PRIORITY_NORMAL
          ),
          editor.registerNodeTransform(QuoteNode, $ensureQuoteHasParagraphChild)
        )
      }
    })
  }
}

function $handleInsertParagraph() {
  return $escapeBeforeBlockquoteStart() || $escapeFromBlankBlockquoteParagraph() || $insertUnformattedParagraphBefore()
}

function $escapeBeforeBlockquoteStart() {
  const selection = $getSelection()
  if (!$isRangeSelection(selection) || !selection.isCollapsed() || selection.anchor.offset !== 0) return false

  const paragraph = $getNearestNodeOfType(selection.anchor.getNode(), ParagraphNode)
  if (paragraph && !$isBlankNode(paragraph) && !paragraph.getPreviousSibling()) {
    const blockquote = paragraph.getParent()
    if ($isQuoteNode(blockquote)) {
      blockquote.insertBefore($createParagraphNode())
      return true
    }
  }

  return false
}

function $escapeFromBlankBlockquoteParagraph() {
  const selection = $getSelection()
  if (!$isRangeSelection(selection)) return false

  const paragraph = $getNearestNodeOfType(selection.anchor.getNode(), ParagraphNode)
  if (!paragraph || !$isBlankNode(paragraph)) return false

  const blockquote = paragraph.getParent()
  if ($isQuoteNode(blockquote)) {
    const nonEmptySiblings = paragraph.getNextSiblings().filter(sibling => !$isBlankNode(sibling))

    if (nonEmptySiblings.length > 0) {
      $splitQuoteNode(blockquote, paragraph)
    } else {
      blockquote.insertAfter(paragraph)
      paragraph.selectStart()
    }

    return true
  }

  return false
}

// Enter at the start of a paragraph leaves an empty line above it. Lexical keeps
// the original paragraph there, with the text format its content had, so typing
// on that line picks up the formatting of the text that moved down. Insert a
// fresh paragraph instead, keeping only the block-level alignment and indent.
function $insertUnformattedParagraphBefore() {
  const selection = $getSelection()
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return false

  const paragraph = $getNearestNodeOfType(selection.anchor.getNode(), ParagraphNode)
  if (!paragraph || $isBlankNode(paragraph) || !$isAtParagraphStart(selection.anchor, paragraph)) return false
  if (paragraph.getTextFormat() === 0 && paragraph.getTextStyle() === "") return false

  const emptyParagraph = $createParagraphNode()
  emptyParagraph.setFormat(paragraph.getFormatType())
  emptyParagraph.setIndent(paragraph.getIndent())
  emptyParagraph.setDirection(paragraph.getDirection())
  paragraph.insertBefore(emptyParagraph)
  return true
}

function $isAtParagraphStart(point, paragraph) {
  if (point.offset !== 0) return false

  const node = point.getNode()
  return node.is(paragraph) || node.is(paragraph.getFirstDescendant())
}

function $splitQuoteNode(node, paragraph) {
  const splitQuotes = $splitNode(node, paragraph.getIndexWithinParent())
  splitQuotes[0].insertAfter(paragraph)
  splitQuotes.forEach($trimTrailingBlankNodes)
  paragraph.selectEnd()
}

// Lexical deletes backwards from an empty block after a shadow root (a table)
// by moving the caret into it and removing only that block. For a quote, that
// leaves the quote empty, $ensureQuoteHasParagraphChild refills it, and the
// quote can't be removed. Turn it into a paragraph instead, as Backspace does
// at the start of a quote elsewhere.
function $unquoteBlankQuoteAfterShadowRoot(event) {
  const selection = $getSelection()
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return false

  const quote = $findMatchingParent(selection.anchor.getNode(), $isQuoteNode)
  if (!quote || !$isEmptyQuote(quote) || !$isShadowRoot(quote.getPreviousSibling())) return false
  if (!$isAtBlockStart(selection.anchor, quote)) return false

  event?.preventDefault()
  const paragraph = $createParagraphNode()
  quote.replace(paragraph)
  paragraph.selectStart()
  return true
}

// $isBlankNode counts attachments such as mentions as blank, since their text
// content is a zero-width character. Only paragraphs of whitespace text and
// line breaks leave nothing to lose when the quote is replaced.
function $isEmptyQuote(quote) {
  return quote.getChildren().every(child => $isParagraphNode(child) && child.getChildren().every($isBlankInlineNode))
}

function $isBlankInlineNode(node) {
  return $isLineBreakNode(node) || ($isTextNode(node) && node.getTextContent().trim() === "")
}

function $handleArrowDownInCodeBlock(event) {
  const selection = $getSelection()
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return false

  const codeNode = EarlyEscapeCodeNode.$fromSelection(selection)
  if (!codeNode) return false

  if ($isCursorOnLastLine(selection) && !codeNode.getNextSibling()) {
    event?.preventDefault()
    const paragraph = $createParagraphNode()
    codeNode.insertAfter(paragraph)
    paragraph.selectEnd()
    return true
  }

  return false
}

function $ensureQuoteHasParagraphChild(quoteNode) {
  if (!quoteNode.isEmpty()) return

  quoteNode.append($createParagraphNode())
  if ($containsRangeSelection(quoteNode)) quoteNode.getFirstChild().select()
}
