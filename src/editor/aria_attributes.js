import { ListenerBin, registerEventListener } from "../helpers/listener_helper"

const DEFAULT_ATTRIBUTES = [ "aria-label", "aria-required", "aria-multiline", "aria-invalid" ]

export default class AriaAttributes {
  #editorElement
  #contentElement
  #overrides = new Map()
  #listeners = new ListenerBin()
  #hasAttemptedValidation = false

  constructor(editorElement) {
    this.#editorElement = editorElement
  }

  connect(contentElement, { cachedContentElement } = {}) {
    this.#contentElement = contentElement
    this.#restoreOverrides(cachedContentElement?.dataset.lexxyAriaOverrides)
    this.#takeEditorAttributes(this.#transferableAttributeNames)

    const attributes = new Set([ ...DEFAULT_ATTRIBUTES, ...this.#overrides.keys() ])
    for (const name of attributes) this.#reflectAttribute(name)

    this.#cacheOverrides()
    this.#observeEditorAttributes()
  }

  refreshRequired() {
    this.#reflectAttribute("aria-required")
  }

  resetValidation() {
    this.#hasAttemptedValidation = false
    this.refreshValidity()
  }

  refreshValidity() {
    this.#reflectAttribute("aria-invalid")
  }

  dispose() {
    this.#listeners.dispose()
    this.#contentElement = null
    this.#hasAttemptedValidation = false
  }

  #restoreOverrides(serialized) {
    if (serialized) {
      try {
        for (const [ name, value ] of Object.entries(JSON.parse(serialized))) {
          if (isTextboxAriaAttribute(name) && typeof value === "string") this.#overrides.set(name, value)
        }
      } catch {
        // Ignore invalid snapshot metadata.
      }
    }
  }

  #takeEditorAttributes(names) {
    for (const name of names) {
      const value = this.#editorElement.getAttribute(name)
      if (value) {
        this.#overrides.set(name, value)
      } else {
        this.#overrides.delete(name)
      }
      this.#editorElement.removeAttribute(name)
    }
  }

  get #transferableAttributeNames() {
    return this.#editorElement.getAttributeNames().filter(isTextboxAriaAttribute)
  }

  #reflectAttribute(name) {
    if (this.#contentElement) {
      const value = this.#overrides.get(name) ?? this.#defaultValue(name)
      if (value == null) {
        this.#contentElement.removeAttribute(name)
      } else if (this.#contentElement.getAttribute(name) !== String(value)) {
        this.#contentElement.setAttribute(name, value)
      }
    }
  }

  #defaultValue(name) {
    switch (name) {
      case "aria-label": return this.#associatedLabel
      case "aria-required": return this.#editorElement.required
      case "aria-multiline": return this.#editorElement.supportsMultiLine
      case "aria-invalid": return this.#isInvalid
      default: return null
    }
  }

  get #associatedLabel() {
    return Array.from(this.#editorElement.internals.labels, label => label.textContent).join(" ")
  }

  get #isInvalid() {
    return this.#hasAttemptedValidation && !this.#editorElement.validity.valid
  }

  #cacheOverrides() {
    // Turbo snapshots need the authored overrides without the transient prompt state.
    if (this.#overrides.size) {
      this.#contentElement.dataset.lexxyAriaOverrides = JSON.stringify(Object.fromEntries(this.#overrides))
    } else {
      delete this.#contentElement.dataset.lexxyAriaOverrides
    }
  }

  #observeEditorAttributes() {
    const observer = new MutationObserver(mutations => {
      const names = new Set(mutations.map(({ attributeName }) => attributeName))
      const attributes = [ ...names ].filter(isTextboxAriaAttribute)

      if (attributes.length) {
        this.#takeEditorAttributes(attributes)
        for (const name of attributes) this.#reflectAttribute(name)
        this.#cacheOverrides()
        observer.takeRecords() // Ignore the host removals made by the transfer.
      }

      if (names.has("single-line")) this.#reflectAttribute("aria-multiline")
    })
    observer.observe(this.#editorElement, { attributes: true })

    this.#listeners.track(
      () => observer.disconnect(),
      registerEventListener(this.#editorElement, "invalid", () => {
        this.#hasAttemptedValidation = true
        this.refreshValidity()
      })
    )
  }
}

function isTextboxAriaAttribute(name) {
  // aria-hidden covers the whole editor, including controls outside the textbox.
  return /^aria-[a-z][a-z-]*$/.test(name) && name !== "aria-hidden"
}
