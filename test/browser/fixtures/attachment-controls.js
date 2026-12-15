import { ActionTextAttachmentNode, configure, Extension } from "lexxy"
import { defineExtension } from "@lexical/extension"
import { WrappedTableNode } from "../../../src/nodes/wrapped_table_node.js"

const options = new URLSearchParams(location.search)

class AudioNode extends ActionTextAttachmentNode {
  static clone(node) {
    return new AudioNode({ ...node }, node.__key)
  }

  $config() {
    return this.config("test-audio", { extends: ActionTextAttachmentNode })
  }

  isInline() {
    return options.has("inline") || super.isInline()
  }

  get label() {
    if (!options.has("field") && !options.has("unlabelled")) return window.attachmentLabel || super.label
  }

  createDOM() {
    const figure = document.createElement("figure")
    figure.className = "attachment"
    figure.style.padding = "12px"
    if (options.has("inline")) figure.style.display = "inline-block"
    const preview = document.createElement("div")
    preview.className = "audio-preview"
    preview.textContent = this.caption
    figure.append(preview)
    const caption = document.createElement("figcaption")
    caption.className = "attachment__caption attachment__caption--editable"
    const text = document.createElement("span")
    text.className = "attachment__caption-text"
    text.textContent = this.caption
    caption.append(text)
    figure.append(caption)
    const progress = document.createElement("span")
    progress.className = "audio-progress-anchor"
    figure.append(progress)
    return figure
  }

  static from(node) {
    return new AudioNode({ ...node })
  }
}

class AudioExtension extends Extension {
  get lexicalExtension() {
    return defineExtension({
      name: "test/audio-controls",
      nodes: [AudioNode],
      register: editor => editor.registerNodeTransform(ActionTextAttachmentNode, node => {
        if (node.contentType === "audio/mpeg") node.replace(AudioNode.from(node))
      })
    })
  }

  get nodeControls() {
    return [{ node: AudioNode, create: ({ node, nodeElement }) => {
      if (options.has("field")) {
        const element = document.createElement("input")
        element.className = "audio-field"
        element.ariaLabel = "Position"
        element.value = "0:00"
        element.readOnly = true
        return { element, placements: [{ element, anchor: nodeElement.firstElementChild }] }
      }
      const element = document.createElement("div")
      element.className = "audio-controls"
      const play = document.createElement("button")
      play.type = "button"
      play.ariaLabel = `Play ${node.caption}`
      play.textContent = "Play"
      element.append(play)
      if (options.has("fields")) {
        for (const name of ["Position", "Volume"]) {
          const field = document.createElement("input")
          field.ariaLabel = name
          field.value = "0:00"
          element.append(field)
        }
      }
      const progress = document.createElement("div")
      progress.className = "audio-progress"
      progress.addEventListener("mousedown", event => event.preventDefault())
      element.append(progress)
      let mute

      const togglePlayback = () => {
        play.ariaLabel = play.ariaLabel.replace(/^Play|^Pause/, state => {
          if (state === "Play") return "Pause"
          return "Play"
        })
      }
      play.addEventListener("click", togglePlayback)
      window.controlsCreated = (window.controlsCreated || 0) + 1

      const placements = []
      if (!options.has("unplaced")) {
        placements.push(
          { element: play, anchor: nodeElement.firstElementChild },
          { element: progress, anchor: nodeElement.lastElementChild }
        )
      }
      return {
        element,
        placements,
        update({ node }) {
          play.ariaLabel = `${play.textContent} ${node.caption}`
          if (node.caption === "With mute" && !mute) {
            mute = document.createElement("button")
            mute.type = "button"
            mute.textContent = "Mute"
            element.append(mute)
          }
        },
        dispose() {
          play.removeEventListener("click", togglePlayback)
          window.controlsDisposed = (window.controlsDisposed || 0) + 1
        }
      }
    } }]
  }
}

class ExtraAudioControls extends Extension {
  get nodeControls() {
    return [{ node: AudioNode, create: () => ({ element: document.createElement("button") }) }]
  }
}

class TableRowCount extends Extension {
  get nodeControls() {
    return [ { node: WrappedTableNode, create: ({ node }) => {
      let rowCount = node.getChildrenSize()
      const element = document.createElement("button")
      element.type = "button"
      element.className = "table-row-count"
      element.textContent = "Count rows"
      element.addEventListener("click", () => { element.textContent = `Count rows (${rowCount})` })
      return {
        element,
        update({ node }) { rowCount = node.getChildrenSize() }
      }
    } } ]
  }
}

const extensions = [AudioExtension]
if (options.has("table")) extensions.push(TableRowCount)
if (options.has("duplicate")) extensions.push(ExtraAudioControls)
configure({ global: { extensions } })

document.getElementById("toggle-editor").addEventListener("click", () => {
  const editor = document.querySelector("lexxy-editor")
  if (editor.style.display === "none") {
    editor.style.display = ""
  } else {
    editor.style.display = "none"
  }
})
