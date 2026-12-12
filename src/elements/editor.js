import { $addUpdateTag, $createParagraphNode, $getRoot, $getSelection, $hasUpdateTag, $isElementNode, $isLineBreakNode, $isRangeSelection, $isTextNode, $onUpdate, CAN_REDO_COMMAND, CAN_UNDO_COMMAND, CLEAR_HISTORY_COMMAND, COMMAND_PRIORITY_NORMAL, KEY_ENTER_COMMAND, PASTE_TAG, SKIP_DOM_SELECTION_TAG, TextNode } from "lexical"
import { buildEditorFromExtensions } from "@lexical/extension"
import { ListItemNode, ListNode, registerList } from "@lexical/list"
import { AutoLinkNode, LinkNode } from "@lexical/link"
import { registerPlainText } from "@lexical/plain-text"
import { HeadingNode, QuoteNode, registerRichText } from "@lexical/rich-text"
import { $generateDOMFromNodes, $generateNodesFromDOM as $generateLexicalNodesFromDOM } from "@lexical/html"
import { filterDisallowedAttachmentNodes } from "../helpers/attachment_filter_helper"
import { $filterDisallowedCode, $removeInlineCodeFormat, $replaceCodeNodeWithParagraphs } from "../helpers/code_filter_helper"
import { $convertInlineImageDataURIs } from "../helpers/inline_image_uri_helper"
import { $decodeCollapsibleSpaces } from "../helpers/collapsible_spaces_helper"
import { CodeHighlightNode, CodeNode } from "@lexical/code"
import { CODE, INLINE_CODE, TRANSFORMERS, registerMarkdownShortcuts } from "@lexical/markdown"
import { HORIZONTAL_DIVIDER } from "../editor/markdown/horizontal_divider_transformer"
import { registerMarkdownLeadingTagHandler } from "../editor/markdown/leading_tag_handler"

import theme from "../config/theme"
import { HorizontalDividerNode } from "../nodes/horizontal_divider_node"
import CaptionEditor from "../editor/attachments/caption_editor"
import { UploadRequests } from "../editor/attachments/upload_requests"
import { CommandDispatcher } from "../editor/command_dispatcher"
import Selection from "../editor/selection"
import { createElement, dispatch, generateDomId, parseHtml, stripTrailingCodeBlockNewlines, trimLinkAddresses } from "../helpers/html_helper"
import { isAttachmentSpacerTextNode, isEditorFocused } from "../helpers/lexical_helper"
import { ListenerBin, registerEventListener } from "../helpers/listener_helper"
import LexicalToolbar from "./toolbar"
import HeadingDropdown from "./dropdown/heading"
import Configuration from "../editor/configuration"
import Contents from "../editor/contents"
import Clipboard from "../editor/clipboard"
import EditorSanitizer from "../editor/sanitizer"
import Extensions from "../editor/extensions"
import { BrowserAdapter } from "../editor/adapters/browser_adapter"
import { normalizeColorButtons } from "../helpers/format_helper"
import { styleResolverRoot } from "../helpers/style_resolver_root"

import { CustomActionTextAttachmentNode } from "../nodes/custom_action_text_attachment_node"
import { exportCodeHighlightNodeDOM, exportTextNodeDOM } from "../helpers/text_node_export_helper"
import { ProvisionalParagraphExtension } from "../extensions/provisional_paragraph_extension"
import { CodeHighlightingExtension } from "../extensions/code_highlighting_extension"
import { HighlightExtension } from "../extensions/highlight_extension"
import { TrixContentExtension } from "../extensions/trix_content_extension"
import { TablesExtension } from "../extensions/tables_extension"
import { RewritableHistoryExtension } from "../extensions/rewritable_history_extension.js"
import { AttachmentsExtension } from "../extensions/attachments_extension.js"
import { FormatEscapeExtension } from "../extensions/format_escape_extension.js"
import { LinkOpenerExtension } from "../extensions/link_opener_extension.js"
import { LinkMergingExtension } from "../extensions/link_merging_extension.js"
import { PreventLexicalTripleClickExtension } from "../extensions/prevent_lexical_triple_click_extension.js"
import { CustomAttachmentDragAndDropExtension } from "../extensions/custom_attachment_drag_and_drop_extension.js"
import { LineSeparatorsExtension } from "../extensions/line_separators_extension.js"
import { nextFrame } from "../helpers/timing_helper.js"


export class LexicalEditorElement extends HTMLElement {
  static formAssociated = true
  static debug = false
  static commands = [ "bold", "italic", "strikethrough" ]

  static observedAttributes = [ "autocapitalize", "connected", "required" ]

  #initialValue = ""
  #hasLiveEditor = false
  #previousInternalFormValue = null

  #initializeEventDispatched = false
  #editorInitializedDispatched = false
  #focusRequested = false
  #listeners = new ListenerBin()
  #disposables = []
  #historyState = { undo: false, redo: false }

  #ariaOverrides = new Map()
  #validity = new Map()
  #validationAttempted = false
  #validationTextArea = document.createElement("textarea")
  #uploadRequests
  #liveRegion

  constructor() {
    super()
    this.internals = this.attachInternals()
    this.internals.role = "presentation"
    this.#upgradeValueProperty()
  }

  get uploadRequests() {
    return this.#uploadRequests
  }

  connectedCallback() {
    this.id ||= generateDomId("lexxy-editor")
    this.config = new Configuration(this)
    this.extensions = new Extensions(this)
    this.#disposables.push(this.extensions)

    this.editor = this.#createEditor()
    this.#hasLiveEditor = true
    this.#disposables.push(this.editor)
    this.#disposables.push(this.#listeners)

    this.contents = new Contents(this)
    this.#disposables.push(this.contents)

    this.selection = new Selection(this)
    this.#disposables.push(this.selection)

    this.clipboard = new Clipboard(this)
    this.#disposables.push(this.clipboard)

    this.#liveRegion = this.querySelector("lexxy-live-region") ?? createElement("lexxy-live-region")
    this.append(this.#liveRegion)
    this.#disposables.push(this.#liveRegion)

    this.adapter = new BrowserAdapter()
    this.#uploadRequests = new UploadRequests()

    const commandDispatcher = CommandDispatcher.configureFor(this)
    this.#disposables.push(commandDispatcher)

    this.#initialize()

    this.toggleAttribute("connected", true)

    requestAnimationFrame(() => {
      this.#mountRoot()
      this.#handleAutofocus()
      this.#handleRequestedFocus()
      this.#dispatchInitialize()
    })
  }

  disconnectedCallback() {
    this.#focusRequested = false
    this.#initializeEventDispatched = false
    this.#editorInitializedDispatched = false
    this.currentlyFocused = false

    this.#previousInternalFormValue = null
    this.valueBeforeDisconnect = this.value

    this.#clearCachedValues()
    this.#reset() // Prevent hangs with Safari when morphing
    this.#hasLiveEditor = false
  }

  attributeChangedCallback(name, oldValue, newValue) {
    if (typeof this[`${name}ChangedCallback`] === "function") {
      this[`${name}ChangedCallback`](oldValue, newValue)
    }
  }

  autocapitalizeChangedCallback() {
    if (this.editorContentElement) {
      this.#transferAttributeToContentEditable(this.editorContentElement, "autocapitalize")
    }
  }

  connectedChangedCallback(oldValue, newValue) {
    if (this.isConnected && oldValue != null && oldValue !== newValue) {
      requestAnimationFrame(() => this.#reconnect())
    }
  }

  requiredChangedCallback() {
    if (this.editorContentElement) this.#synchronizeAriaAttribute("aria-required")
    if (this.isConnected) this.#requestValidityRefresh()
  }

  formResetCallback() {
    this.#validationAttempted = false
    this.#synchronizeAriaAttribute("aria-invalid")
    this.value = this.#initialValue
    this.editor.dispatchCommand(CLEAR_HISTORY_COMMAND, undefined)
  }

  toString() {
    return this.cachedStringValue ??= this.editor?.read(() => {
      return $getReadableTextContent($getRoot())
    })
  }

  get form() {
    return this.internals.form
  }

  get name() {
    return this.getAttribute("name")
  }

  get required() {
    return this.hasAttribute("required")
  }

  get validity() {
    return this.internals.validity
  }

  get validationMessage() {
    return this.internals.validationMessage
  }

  setCustomValidity(message) {
    this.#validationTextArea.setCustomValidity(message)
    this.#refreshValidity()
  }

  checkValidity() {
    return this.internals.checkValidity()
  }

  reportValidity() {
    return this.internals.reportValidity()
  }

  setElementValidity(key, flags, message) {
    this.#validity.set(key, { flags, message })
    this.#requestValidityRefresh()
  }

  get toolbarElement() {
    if (!this.#hasToolbar) return null

    this.toolbar ??= this.#findOrCreateDefaultToolbar()
    return this.toolbar
  }

  get baseExtensions() {
    return [
      ProvisionalParagraphExtension,
      CodeHighlightingExtension,
      HighlightExtension,
      TrixContentExtension,
      TablesExtension,
      RewritableHistoryExtension,
      AttachmentsExtension,
      FormatEscapeExtension,
      LinkOpenerExtension,
      LinkMergingExtension,
      PreventLexicalTripleClickExtension,
      CustomAttachmentDragAndDropExtension,
      LineSeparatorsExtension
    ]
  }

  get directUploadUrl() {
    return this.dataset.directUploadUrl
  }

  get blobUrlTemplate() {
    return this.dataset.blobUrlTemplate
  }

  get permittedAttachmentTypes() {
    const raw = this.config.get("permittedAttachmentTypes")
    if (raw == null) {
      return null
    } else {
      const tokens = Array.isArray(raw) ? raw : String(raw).split(/\s+/)
      return Object.freeze(tokens.filter(t => t && t !== "false"))
    }
  }

  permitsAttachmentContentType(contentType) {
    if (!this.supportsAttachments) {
      return false
    } else {
      const list = this.permittedAttachmentTypes
      return list === null || list.includes(contentType)
    }
  }

  acceptsFile(file) {
    return dispatch(this, "lexxy:file-accept", { file }, true)
  }

  announce(message) {
    if (message) {
      if (typeof document.ariaNotify === "function") {
        document.ariaNotify(message, { priority: "high" })
      } else {
        this.#liveRegion?.announce(message)
      }
    }
  }

  $generateNodesFromDOM(doc, { editor = this.editor } = {}) {
    stripTrailingCodeBlockNewlines(doc)
    trimLinkAddresses(doc)
    let nodes = $generateLexicalNodesFromDOM(editor, doc)
    $decodeCollapsibleSpaces(nodes)
    if ($hasUpdateTag(PASTE_TAG)) nodes = $convertInlineImageDataURIs(nodes, this)
    return $filterDisallowedCode(filterDisallowedAttachmentNodes(nodes, this), this)
  }

  get isEmpty() {
    return [ "<p><br></p>", "<p></p>", "" ].includes(this.value.trim())
  }

  get isBlank() {
    return this.isEmpty || this.toString().match(/^\s*$/g) !== null
  }

  get hasOpenPrompt() {
    return this.querySelector(".lexxy-prompt-menu.lexxy-prompt-menu--visible") !== null
  }

  get preset() {
    return this.getAttribute("preset") || "default"
  }

  get supportsAttachments() {
    return this.config.get("attachments")
  }

  get supportsCodeBlocks() {
    return this.supportsRichText && this.config.get("codeBlocks")
  }

  get supportsInlineCode() {
    return this.supportsRichText && this.config.get("inlineCode")
  }

  get supportsRemoteImages() {
    return this.config.get("remoteImages")
  }

  get supportsMarkdown() {
    return this.supportsRichText && this.config.get("markdown")
  }

  get supportsMultiLine() {
    return this.config.get("multiLine") && !this.isSingleLineMode
  }

  get supportsRichText() {
    return this.config.get("richText")
  }

  get supportsTables() {
    return this.supportsRichText && this.config.get("tables")
  }

  registerAdapter(adapter) {
    this.adapter = adapter

    if (!this.editor) return

    this.#dispatchEditorInitialized()
    this.dispatchAttributesChange()
  }

  freezeSelection() {
    this.adapter.freeze()
  }

  thawSelection() {
    this.adapter.thaw()
  }

  dispatchAttributesChange(editorState = this.editor.getEditorState()) {
    this.adapter.dispatchAttributesChange(editorState)
  }

  dispatchEditorInitialized() {
    this.#dispatchEditorInitialized()
  }

  // TODO: Deprecate `single-line` attribute
  get isSingleLineMode() {
    return this.hasAttribute("single-line")
  }

  get contentTabIndex() {
    return parseInt(this.editorContentElement?.getAttribute("tabindex") ?? "0")
  }

  focus() {
    if (this.#isRootMounted) {
      this.#focusEditor()
    } else if (this.isConnected) {
      this.#focusRequested = true
    }
  }

  get #isRootMounted() {
    return this.isConnected && !!this.editor?.getRootElement()
  }

  #focusEditor() {
    // `editor.focus()` commits a reconciler update to position the cursor.
    // Skip if the contenteditable already owns focus — the update would be a
    // no-op but still triggers a full style/layout pass on pages with large
    // DOMs.
    if (!this.#isContentFocused) {
      this.editor.focus(() => this.#onFocus())
    }
  }

  get #isContentFocused() {
    return !!this.editor && isEditorFocused(this.editor)
  }

  // Until the editor connects, and after it disconnects, there's no live editor to
  // read or write. The value is kept to load on connect, as #loadInitialValue does
  // with the one saved on disconnect, so frameworks can set it before inserting
  // the element, the way they do with built-in form controls.
  get value() {
    if (!this.#hasLiveEditor) return this.valueBeforeDisconnect ?? this.getAttribute("value") ?? ""

    return this.cachedValue ??= this.#readSanitizedEditorValue()
  }

  set value(html) {
    if (!this.#hasLiveEditor) {
      // A nullish value clears the editor, as it does when connected, rather than
      // falling back to the value attribute.
      this.valueBeforeDisconnect = html ?? ""
      return
    }

    const editorHasFocus = this.#isContentFocused

    this.editor.update(() => {
      if (editorHasFocus) {
        // Address Safari inconsistently placing the cursor in the contenteditable by forcing focus back onto the editor
        // Use direct `editor.focus` to bypass the pre-existing focus optimization and skip the callback
        $onUpdate(() => this.editor.focus())
      } else {
        $addUpdateTag(SKIP_DOM_SELECTION_TAG)
      }


      this.#setEditorHtml(html)
      this.#toggleEmptyStatus()
    }, { discrete: true })
  }

  get canUndo() {
    return this.#historyState.undo
  }

  get canRedo() {
    return this.#historyState.redo
  }

  #readSanitizedEditorValue() {
    return this.editor?.read(() => {
      return withoutEmptyParagraph(this.sanitizer.sanitize($generateHtmlWithoutExportArtifacts(this.editor)))
    }) ?? null
  }

  #parseHtmlIntoLexicalNodes(html, { editor = this.editor } = {}) {
    if (!html) html = "<p></p>"
    const nodes = this.$generateNodesFromDOM(parseHtml(`${html}`), { editor })

    return nodes
      .filter(this.#isNotWhitespaceOnlyNode)
      .map(this.#wrapTextNode)
  }

  // Whitespace-only text nodes (e.g. "\n" between block elements like <div>) and stray line break
  // nodes are formatting artifacts from the HTML source. They can't be appended to the root node
  // and have no semantic meaning, so we strip them during import.
  #isNotWhitespaceOnlyNode(node) {
    if ($isLineBreakNode(node)) return false
    if ($isTextNode(node) && node.getTextContent().trim() === "") return false
    return true
  }

  // Raw string values produce TextNodes which cannot be appended directly to the RootNode.
  // We wrap those in <p>
  #wrapTextNode(node) {
    if (!$isTextNode(node)) return node

    const paragraph = $createParagraphNode()
    paragraph.append(node)
    return paragraph
  }

  #initialize() {
    this.#registerComponents()
    this.#handleEnter()
    this.#registerFocusEvents()
    this.#registerHistoryEvents()
    this.#registerFileAcceptFilter()
    this.#attachDebugHooks()
    this.#attachToolbar()
    this.#observeAriaAttributes()

    this.#setInternalFormValue(this.value, { suppressEvent: true })
    this.#synchronizeWithChanges()
  }

  #registerFileAcceptFilter() {
    this.#listeners.track(
      registerEventListener(this, "lexxy:file-accept", (event) => {
        if (!this.permitsAttachmentContentType(event.detail.file.type)) {
          event.preventDefault()
        }
      })
    )
  }

  #createEditor() {
    this.#removeCachedEditorContentElement()
    this.editorContentElement ||= this.#createEditorContentElement()
    this.#moveAriaAttributes(this.getAttributeNames().filter(isTextboxAriaAttribute))
    for (const name of this.#ariaOverrides.keys()) this.#synchronizeAriaAttribute(name)
    this.appendChild(this.editorContentElement)

    const editor = buildEditorFromExtensions({
      name: "lexxy/core",
      namespace: "Lexxy",
      theme: theme,
      nodes: this.#lexicalNodes,
      html: {
        export: new Map([ [ TextNode, exportTextNodeDOM ], [ CodeHighlightNode, exportCodeHighlightNodeDOM ] ])
      },
      $initialEditorState: (editor) => {
        this.#configureSanitizer(editor)
        this.#loadInitialValue(editor)
      },
    },
      ...this.extensions.lexicalExtensions
    )

    return editor
  }

  // Toggling editable around setRootElement skips Lexical's DOM-selection sync,
  // which would otherwise steal focus from elsewhere on the page.
  #mountRoot() {
    this.editor.setEditable(false)
    this.editor.setRootElement(this.editorContentElement)
    this.editor.setEditable(true)
  }

  get #lexicalNodes() {
    const nodes = [ CustomActionTextAttachmentNode ]

    if (this.supportsRichText) {
      nodes.push(
        QuoteNode,
        HeadingNode,
        ListNode,
        ListItemNode,
        CodeNode,
        CodeHighlightNode,
        LinkNode,
        AutoLinkNode,
        HorizontalDividerNode
      )
    }

    return nodes
  }

  // A restored Turbo snapshot carries the content element the cached page had built,
  // with its stale content and state. Start from a fresh one instead.
  #removeCachedEditorContentElement() {
    const cachedContent = this.querySelector(":scope > .lexxy-editor__content")
    if (cachedContent?.dataset.lexxyAriaOverrides) {
      this.#restoreAriaOverrides(cachedContent.dataset.lexxyAriaOverrides)
    }
    cachedContent?.remove()
  }

  #restoreAriaOverrides(serialized) {
    try {
      for (const [ name, value ] of Object.entries(JSON.parse(serialized))) {
        if (isTextboxAriaAttribute(name) && typeof value === "string") this.#ariaOverrides.set(name, value)
      }
    } catch {
      // Ignore invalid snapshot metadata.
    }
  }

  #createEditorContentElement() {
    const editorContentElement = createElement("div", {
      id: `${this.id}-content`,
      classList: "lexxy-editor__content",
      contenteditable: true,
      role: "textbox",
      "aria-multiline": this.supportsMultiLine,
      "aria-required": this.required,
      "aria-invalid": false,
      "aria-label": this.#labelText,
      placeholder: this.getAttribute("placeholder")
    })

    this.#transferAttributeToContentEditable(editorContentElement, "autocapitalize")
    this.#transferAttributeToContentEditable(editorContentElement, "tabindex", { defaultValue: 0, removeSource: true })

    return editorContentElement
  }

  #transferAttributeToContentEditable(element, qualifiedName, { defaultValue = null, removeSource = false } = {}) {
    if (this.hasAttribute(qualifiedName)) {
      element.setAttribute(qualifiedName, this.getAttribute(qualifiedName))
    } else if (defaultValue !== null) {
      element.setAttribute(qualifiedName, defaultValue)
    } else {
      element.removeAttribute(qualifiedName)
    }

    if (removeSource) this.removeAttribute(qualifiedName)
  }

  get #labelText() {
    return Array.from(this.internals.labels).map(label => label.textContent).join(" ")
  }

  #moveAriaAttributes(names) {
    for (const name of names) {
      const value = this.getAttribute(name)
      if (value) {
        this.#ariaOverrides.set(name, value)
      } else {
        this.#ariaOverrides.delete(name)
      }
      this.#synchronizeAriaAttribute(name)
      this.removeAttribute(name)
    }

    // Turbo snapshots clone the DOM, so retain authored overrides separately
    // from the attributes Lexxy sets while the editor is in use.
    if (this.#ariaOverrides.size) {
      this.editorContentElement.dataset.lexxyAriaOverrides = JSON.stringify(Object.fromEntries(this.#ariaOverrides))
    } else {
      delete this.editorContentElement.dataset.lexxyAriaOverrides
    }
  }

  #observeAriaAttributes() {
    const observer = new MutationObserver(mutations => {
      const names = new Set(mutations.map(({ attributeName }) => attributeName))
      const ariaNames = [ ...names ].filter(isTextboxAriaAttribute)
      if (ariaNames.length) {
        this.#moveAriaAttributes(ariaNames)
        observer.takeRecords() // Ignore the host removals made by the transfer.
      }
      if (names.has("single-line")) this.#synchronizeAriaAttribute("aria-multiline")
    })
    observer.observe(this, { attributes: true })

    this.#listeners.track(
      () => observer.disconnect(),
      registerEventListener(this, "invalid", () => {
        this.#validationAttempted = true
        this.#synchronizeAriaAttribute("aria-invalid")
      })
    )
  }

  #synchronizeAriaAttribute(name) {
    const value = this.#ariaOverrides.get(name) ?? this.#defaultAriaValue(name)
    if (value === null) {
      this.editorContentElement.removeAttribute(name)
    } else if (this.editorContentElement.getAttribute(name) !== String(value)) {
      this.editorContentElement.setAttribute(name, value)
    }
  }

  #defaultAriaValue(name) {
    switch (name) {
      case "aria-label": return this.#labelText
      case "aria-required": return this.required
      case "aria-multiline": return this.supportsMultiLine
      case "aria-invalid": return this.#validationAttempted && !this.validity.valid
      default: return null
    }
  }

  #setInternalFormValue(html, { suppressEvent = false } = {}) {
    const changed = html !== this.#previousInternalFormValue

    this.internals.setFormValue(html)
    this.#previousInternalFormValue = html

    if (changed && !suppressEvent) {
      dispatch(this, "lexxy:change")
    }
  }

  #loadInitialValue(editor) {
    const initialHtml = this.valueBeforeDisconnect ?? (this.getAttribute("value") || "<p><br></p>")

    this.#initialValue = initialHtml
    this.#setEditorHtml(initialHtml, { editor })
  }

  #setEditorHtml(html, { editor = this.editor } = {}) {
    $getRoot()
      .clear()
      .selectEnd()
      .insertNodes(this.#parseHtmlIntoLexicalNodes(html, { editor }))
    $adoptFormatOfCaret()
  }

  #synchronizeWithChanges() {
    this.#listeners.track(this.editor.registerUpdateListener(({ editorState, dirtyElements, dirtyLeaves }) => {
      // Reading the value serializes and sanitizes the whole document. Only
      // invalidate the cache when a node actually changed, so an update that
      // just moved the selection reuses it instead of re-serializing.
      if (dirtyElements.size > 0 || dirtyLeaves.size > 0) this.#clearCachedValues()
      this.#setInternalFormValue(this.value)
      this.#toggleEmptyStatus()
      this.#requestValidityRefresh()
      this.dispatchAttributesChange(editorState)
    }))
  }

  async #requestValidityRefresh() {
    await nextFrame()

    if (this.isConnected) this.#refreshValidity()
  }

  #refreshValidity() {
    this.#refreshInternalValidity()
    const { validity, message } = this.#calculateValidity()
    this.internals.setValidity(validity, message, this.editorContentElement ?? undefined)
    if (this.editorContentElement) {
      this.#synchronizeAriaAttribute("aria-invalid")
    }
  }

  #refreshInternalValidity() {
    if (this.editorContentElement) {
      this.#validationTextArea.required = this.required && this.isBlank
    }
    const flags = this.#validationTextArea.validity
    const message = this.#validationTextArea.validationMessage

    this.#validity.set(this, { flags, message })
  }

  #calculateValidity() {
    const validity = {}
    const messages = []

    for (const { flags, message } of this.#validity.values()) {
      // internal TextArea's ValidityState can contain `valid: true`
      if (flags.valid === true) continue

      let hasError = false
      for (const flag in flags) {
        if (flags[flag]) {
          validity[flag] = true
          hasError = true
        }
      }
      if (hasError) messages.push(message)
    }

    return { validity, message: messages.join("\n") }
  }

  #clearCachedValues() {
    this.cachedValue = null
    this.cachedStringValue = null
  }

  #registerComponents() {
    const registered = []

    if (this.supportsRichText) {
      registered.push(
        registerRichText(this.editor),
        registerList(this.editor)
      )
      if (this.supportsTables) this.#registerTableComponents()
      if (this.supportsCodeBlocks) this.#registerCodeLanguagePicker()
      if (this.supportsAttachments) {
        this.#registerAttachmentToolbar()
      }
      if (!this.supportsCodeBlocks) registered.push(this.#registerCodeBlockStripper())
      if (!this.supportsInlineCode) registered.push(this.#registerInlineCodeStripper())
      if (this.supportsMarkdown) {
        const transformers = this.#markdownTransformers()
        registered.push(
          registerMarkdownShortcuts(this.editor, transformers),
          registerMarkdownLeadingTagHandler(this.editor, transformers)
        )
      }
    } else {
      registered.push(registerPlainText(this.editor))
    }

    this.#listeners.track(...registered)
  }

  #markdownTransformers() {
    const excluded = new Set()
    if (!this.supportsCodeBlocks) excluded.add(CODE)
    if (!this.supportsInlineCode) excluded.add(INLINE_CODE)

    return [ ...TRANSFORMERS, HORIZONTAL_DIVIDER ].filter(transformer => !excluded.has(transformer))
  }

  // Code nodes stay registered even when code blocks are disabled, because other
  // extensions register transforms against them. Turn each one into paragraphs.
  // Imported HTML is already filtered in $generateNodesFromDOM; this catches the
  // rest, such as Lexical clipboard data.
  #registerCodeBlockStripper() {
    return this.editor.registerNodeTransform(CodeNode, $replaceCodeNodeWithParagraphs)
  }

  // Inline code is a text format rather than a node, so clear the format from
  // every text node that gets it: pasted or typed content alike.
  #registerInlineCodeStripper() {
    return this.editor.registerNodeTransform(TextNode, $removeInlineCodeFormat)
  }

  #registerTableComponents() {
    let tableTools = this.querySelector("lexxy-table-tools")
    tableTools ??= createElement("lexxy-table-tools")
    this.append(tableTools)
    this.#disposables.push(tableTools)
  }

  #registerCodeLanguagePicker() {
    let codeLanguagePicker = this.querySelector("lexxy-code-language-picker")
    codeLanguagePicker ??= createElement("lexxy-code-language-picker")
    this.append(codeLanguagePicker)
    this.#disposables.push(codeLanguagePicker)
  }

  #registerAttachmentToolbar() {
    let attachmentToolbar = this.querySelector("lexxy-attachment-toolbar")
    attachmentToolbar ??= createElement("lexxy-attachment-toolbar")
    this.append(attachmentToolbar)
    this.#disposables.push(attachmentToolbar)
    this.captionEditor = new CaptionEditor(this)
    this.#disposables.push(this.captionEditor)
  }

  #handleEnter() {
    // We can't prevent these externally using regular keydown because Lexical handles it first.
    this.#listeners.track(this.editor.registerCommand(
      KEY_ENTER_COMMAND,
      (event) => {
        // Prevent CTRL+ENTER
        if (event.ctrlKey || event.metaKey) {
          event.preventDefault()
          return true
        }

        // In single line mode, prevent ENTER
        if (!this.supportsMultiLine) {
          event.preventDefault()
          return true
        }

        return false
      },
      COMMAND_PRIORITY_NORMAL
    ))
  }

  #registerFocusEvents() {
    this.#listeners.track(
      registerEventListener(this, "focusin", this.#handleFocusIn),
      registerEventListener(this, "focusout", this.#handleFocusOut)
    )
  }

  #handleFocusIn(event) {
    if (this.#elementInEditorOrToolbar(event.target) && !this.currentlyFocused) {
      this.dispatchAttributesChange()
      dispatch(this, "lexxy:focus")
      this.currentlyFocused = true
    }
  }

  #handleFocusOut(event) {
    if (!this.#elementInEditorOrToolbar(event.relatedTarget)) {
      dispatch(this, "lexxy:blur")
      this.currentlyFocused = false
    }
  }

  #elementInEditorOrToolbar(element) {
    return this.contains(element) || this.toolbarElement?.contains(element)
  }

  #onFocus() {
    if (this.isEmpty) {
      this.selection.placeCursorAtTheEnd()
    }
  }

  #handleRequestedFocus() {
    if (this.#focusRequested) {
      this.#focusRequested = false
      this.focus()
    }
  }

  #handleAutofocus() {
    if (!document.querySelector(":focus")) {
      if (this.hasAttribute("autofocus") && document.querySelector("[autofocus]") === this) {
        this.focus()
      }
    }
  }

  #registerHistoryEvents() {
    this.#listeners.track(
      this.editor.registerCommand(CAN_UNDO_COMMAND, (enabled) => { this.#historyState.undo = enabled }, COMMAND_PRIORITY_NORMAL),
      this.editor.registerCommand(CAN_REDO_COMMAND, (enabled) => { this.#historyState.redo = enabled }, COMMAND_PRIORITY_NORMAL)
    )
  }

  #attachDebugHooks() {
    if (!LexicalEditorElement.debug) return

    this.#listeners.track(this.editor.registerUpdateListener(({ editorState }) => {
      editorState.read(() => {
        console.debug("HTML: ", this.value, "String:", this.toString())
        console.debug("empty", this.isEmpty, "blank", this.isBlank)
      })
    }))
  }

  #attachToolbar() {
    if (this.#hasToolbar) {
      // When Turbo renders a page, or HTML is inserted, the browser upgrades the new elements in document order, so
      // a toolbar nested in the editor or placed after it isn't upgraded yet when the editor connects
      customElements.upgrade(this.toolbarElement)
      this.toolbarElement.setEditor(this)
      if (typeof this.toolbarElement.dispose === "function") {
        this.#disposables.push(this.toolbarElement)
      }

      this.extensions.initializeToolbars()
    }
  }

  #findOrCreateDefaultToolbar() {
    const toolbarConfig = this.config.get("toolbar")
    if (typeof toolbarConfig === "string") {
      return document.getElementById(toolbarConfig)
    } else {
      return this.querySelector("lexxy-toolbar") ?? this.#createDefaultToolbar()
    }
  }

  get #hasToolbar() {
    return this.supportsRichText && !!this.config.get("toolbar")
  }

  #createDefaultToolbar() {
    const toolbar = createElement("lexxy-toolbar")
    toolbar.innerHTML = LexicalToolbar.defaultTemplate
    toolbar.setAttribute("data-attachments", this.supportsAttachments) // Drives toolbar CSS styles
    toolbar.setAttribute("data-tables", this.supportsTables)
    toolbar.setAttribute("data-code-blocks", this.supportsCodeBlocks)
    toolbar.setAttribute("data-inline-code", this.supportsInlineCode)
    toolbar.configure(this.config.get("toolbar"))
    this.prepend(toolbar)
    return toolbar
  }

  #toggleEmptyStatus() {
    this.classList.toggle("lexxy-editor--empty", this.isEmpty)
  }

  #configureSanitizer(editor) {
    this.sanitizer = EditorSanitizer.register(editor, this.extensions.allowedElements, this.extensions.allowedStyles)
  }

  #dispatchEditorInitialized() {
    if (!this.adapter) return

    this.#editorInitializedDispatched = true

    this.adapter.dispatchEditorInitialized({
      highlightColors: this.#resolvedHighlightColors,
      headingFormats: this.#supportedHeadingFormats
    })
  }

  #dispatchInitialize() {
    if (this.isConnected && this.adapter) {
      if (!this.#initializeEventDispatched) {
        this.#initializeEventDispatched = true
        dispatch(this, "lexxy:initialize")
      }

      if (!this.#editorInitializedDispatched) {
        this.#dispatchEditorInitialized()
      }
    }
  }

  get #resolvedHighlightColors() {
    const buttons = this.config.get("highlight.buttons")
    if (!buttons) return null

    const colors = this.#resolveColors("color", buttons.color || [])
    const backgroundColors = this.#resolveColors("background-color", buttons["background-color"] || [])
    return { colors, backgroundColors }
  }

  get #supportedHeadingFormats() {
    if (!this.supportsRichText) return []

    const headings = this.config.get("headings")
    return [
      { label: "Normal", command: "setFormatParagraph", tag: null },
      ...headings.map((tag, index) => ({
        label: HeadingDropdown.labelFor(tag, index),
        command: HeadingDropdown.commandFor(index),
        tag
      }))
    ]
  }

  // Builds one resolver element per CSS value inside a hidden container, attaches
  // the container in a single DOM write, then reads all computed values in one pass
  // — triggering at most one forced reflow. The previous implementation interleaved
  // setProperty/getComputedStyle/removeProperty on the same element, forcing a style
  // recalc on every iteration during editor initialization.
  #resolveColors(property, buttons) {
    const container = document.createElement("span")
    container.style.display = "none"

    const resolvers = normalizeColorButtons(buttons).map(({ value, label }) => {
      const element = document.createElement("span")
      element.style.setProperty(property, value)
      container.appendChild(element)
      return { element, name: value, label }
    })

    styleResolverRoot().appendChild(container)

    const resolved = resolvers.map(({ element, name, label }) => ({
      name,
      label,
      value: window.getComputedStyle(element).getPropertyValue(property)
    }))

    container.remove()
    return resolved
  }

  #reset() {
    this.#dispose()
    this.#resetValidity()
    this.#uploadRequests?.clear()
    this.editorContentElement?.remove()
    this.editorContentElement = null

    // Prevents issues with turbo morphing receiving an empty <lexxy-editor> which wipes
    // out the DOM for the tools, and the old toolbar reference will cause issues
    this.toolbar = null
  }

  #dispose() {
    while (this.#disposables.length) {
      this.#disposables.pop().dispose()
    }
  }

  // A value assigned before the element was upgraded is a plain property that
  // hides the accessor. Move it to the accessor so it loads on connect.
  #upgradeValueProperty() {
    if (Object.hasOwn(this, "value")) {
      const value = this.value
      delete this.value
      this.value = value
    }
  }

  #reconnect() {
    this.disconnectedCallback()
    this.valueBeforeDisconnect = null
    this.connectedCallback()
  }

  #resetValidity() {
    this.#validity = new Map()
    this.#validationAttempted = false
  }
}

export default LexicalEditorElement

// Like $getRoot().getTextContent() but uses readable text for custom attachment nodes
// (e.g., mentions) instead of their single-character cursor placeholder.
function $getReadableTextContent(node) {
  if (node instanceof CustomActionTextAttachmentNode) {
    return node.getReadableTextContent()
  }

  if ($isElementNode(node)) {
    let text = ""
    const children = node.getChildren()
    for (let i = 0; i < children.length; i++) {
      const child = children[i]
      const previousChild = children[i - 1]

      if (isAttachmentSpacerTextNode(child, previousChild, i, children.length)) continue

      text += $getReadableTextContent(child)
      if ($isElementNode(child) && i !== children.length - 1 && !child.isInline()) {
        text += "\n\n"
      }
    }
    return text
  }

  return node.getTextContent()
}

// Lexical's HTML export (as of 0.52) writes two things Lexxy doesn't store as
// they are: a marked terminator <br> after a block's trailing line break,
// mirroring the one the reconciler adds to the live DOM, and block indentation as
// data-lexical-indent, which Lexxy's content styles don't render.
//
// The terminator stays, as a plain <br>, the way Trix stores it. A <br> that ends
// a block renders nothing and is dropped on import, so without it a Shift+Enter
// at the end of a line would vanish from the rendered content, and each save and
// reload would drop one more trailing line break. The indentation is removed.
//
// Both are changed on the exported elements rather than in the HTML string,
// where text that reads the same would change too.
function $generateHtmlWithoutExportArtifacts(editor) {
  const container = $generateDOMFromNodes(document.createElement("div"), null, editor)

  for (const element of container.querySelectorAll("[data-lexical-indent]")) {
    element.removeAttribute("data-lexical-indent")
  }

  for (const lineBreak of container.querySelectorAll("br[data-lexical-managed-linebreak]")) {
    lineBreak.removeAttribute("data-lexical-managed-linebreak")
  }

  return container.innerHTML
}

// An empty editor still holds one paragraph, so there is somewhere to type and
// the toolbar has a block to act on. That paragraph isn't content: like Trix, an
// empty editor's value is "", so a form submits nothing rather than <p><br></p>.
function withoutEmptyParagraph(html) {
  return html === "<p><br></p>" ? "" : html
}

// Inserting the value leaves the caret at its end without the format of the text there. Since
// Lexical 0.53 a click that leaves the caret in place keeps that format, so a click past the end of
// a value that ends in bold text would show bold off and type plain text.
function $adoptFormatOfCaret() {
  const selection = $getSelection()
  if (!$isRangeSelection(selection) || !selection.isCollapsed() || selection.anchor.type !== "text") return

  const node = selection.anchor.getNode()
  if (selection.format !== node.getFormat()) selection.setFormat(node.getFormat())
  if (selection.style !== node.getStyle()) selection.setStyle(node.getStyle())
}

function isTextboxAriaAttribute(name) {
  // aria-hidden covers the whole editor, including controls outside the textbox.
  return /^aria-[a-z][a-z-]*$/.test(name) && name !== "aria-hidden"
}
