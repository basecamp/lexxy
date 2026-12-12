import { $getNodeByKey, $isDecoratorNode } from "lexical"
import { ListenerBin } from "../helpers/listener_helper"

export default class NodeControls {
  #editorElement
  #editor
  #listeners = new ListenerBin()
  #mounted = new Map()

  constructor(editorElement, definitions) {
    this.#editorElement = editorElement
    this.#editor = editorElement.editor

    const nodes = new Set()
    for (const { node } of definitions) {
      if (nodes.has(node)) throw new Error(`Only one controls definition can target ${node.getType()}`)
      nodes.add(node)
    }

    for (const definition of definitions) {
      this.#listeners.track(this.#editor.registerMutationListener(definition.node, mutations => {
        this.#editor.read(() => {
          for (const [ key, mutation ] of mutations) {
            if (mutation === "destroyed") {
              this.#unmount(key)
            } else {
              this.#refresh(key, definition)
            }
          }
        })
      }, { skipInitialization: false }))
    }
  }

  elementFor(nodeKey) {
    return this.#mounted.get(nodeKey)?.controls.element ?? null
  }

  dispose() {
    this.#listeners.dispose()
    for (const key of this.#mounted.keys()) this.#unmount(key)
  }

  #refresh(nodeKey, definition) {
    const node = $getNodeByKey(nodeKey)
    const nodeElement = this.#editor.getElementByKey(nodeKey)
    const mounted = this.#mounted.get(nodeKey)

    if (mounted && mounted.nodeElement === nodeElement) {
      mounted.controls.update?.({ node, nodeElement })
      mounted.toolbar.refresh()
    } else if (nodeElement) {
      this.#unmount(nodeKey)
      const controls = definition.create({ node, nodeElement })
      if (controls) {
        const toolbar = document.createElement("lexxy-attachment-toolbar")
        const attachment = this.#editorElement.supportsAttachments && $isDecoratorNode(node)
        toolbar.bind({ nodeKey, controls, attachment })
        this.#mounted.set(nodeKey, { nodeElement, controls, toolbar })
        this.#editorElement.append(toolbar)
      }
    }
  }

  #unmount(nodeKey) {
    const mounted = this.#mounted.get(nodeKey)
    if (mounted) {
      this.#mounted.delete(nodeKey)
      mounted.toolbar.remove()
    }
  }
}
