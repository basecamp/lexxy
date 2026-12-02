import { test } from "../../test_helper.js"
import { expect } from "@playwright/test"

test("reuses the selection label without rebuilding surrounding accessible text", async ({ page, editor, browserName }) => {
  test.skip(browserName !== "chromium", "Chromium accessibility events are inspected through CDP")

  const accessibility = await page.context().newCDPSession(page)
  await accessibility.send("Accessibility.enable")
  await page.goto("/mentions.html")
  await editor.waitForConnected()
  await page.addStyleTag({ content: `
    .notice + * { margin-block-start: 0.8rem; }
    @layer components {
      .breadcrumb::before { content: "‹"; flex-shrink: 0; inline-size: var(--breadcrumb-caret-width); text-align: center; }
      @container layout (inline-size < 76.8rem) {
        .breadcrumb:has(~ .breadcrumb) { display: none; }
      }
    }
  ` })
  await page.evaluate(() => {
    const heading = document.createElement("header")
    heading.className = "breadcrumb"
    const text = document.createElement("span")
    text.textContent = "Surrounding content"
    heading.append(text)
    document.querySelector("form").prepend(heading)

    const template = document.querySelector('lexxy-prompt-item[search="Zacharias"] template[type="editor"]')
    template.innerHTML = `<span class="person person--inline">
      <span title="Zacharias"><img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" alt=""></span>  Zacharias
    </span>`
  })

  await editor.send("Before—the first line ends.", "Enter", "Before @Zacharias", "Enter", " after.")
  await editor.placeCaretInside("Before—the first line ends.", 6)
  await editor.flush()

  const accessibleText = async () => {
    const { nodes } = await accessibility.send("Accessibility.getFullAXTree")
    return nodes
      .filter(({ role, name }) => (role.value === "InlineTextBox" && name?.value === "Surrounding content")
        || (role.value === "StaticText" && name?.value?.trim() === "Zacharias"))
      .map(node => [ node.name.value.trim(), node.nodeId ])
  }

  const avatarIsExposed = async () => {
    const { nodes } = await accessibility.send("Accessibility.getFullAXTree")
    return nodes.some(({ role, name }) => role.value === "image" && name?.value === "Zacharias")
  }
  expect(await avatarIsExposed()).toBe(false)
  await editor.send("ArrowDown")
  expect(await page.evaluate(() => getSelection().anchorNode.textContent)).toBe("Before ")
  expect(await avatarIsExposed()).toBe(false)

  await editor.placeCaretInside("Before ", 5)
  await editor.send("ArrowRight", "ArrowRight")
  expect(await avatarIsExposed()).toBe(true)

  const originalValue = await editor.value()
  const originalText = await accessibleText()
  expect(originalText.map(([ name ]) => name)).toEqual([ "Surrounding content", "Zacharias" ])
  let selectedLabel

  const navigation = [
    [ "ArrowRight", "Zacharias" ],
    [ "ArrowRight", "" ],
    [ "ArrowLeft", "Zacharias" ],
    [ "ArrowLeft", "" ]
  ]
  for (const [ key, selectedText ] of navigation) {
    await editor.send(key)
    expect(await page.evaluate(() => getSelection().toString())).toBe(selectedText)
    const text = await accessibleText()
    expect(text.map(([ name ]) => name)).toEqual([ "Surrounding content", "Zacharias" ])
    expect(text[0]).toEqual(originalText[0])
    if (selectedText) {
      if (selectedLabel) {
        expect(await page.evaluate(label => getSelection().anchorNode === label, selectedLabel)).toBe(true)
      } else {
        selectedLabel = await page.evaluateHandle(() => getSelection().anchorNode)
      }
    }
    expect(await avatarIsExposed()).toBe(true)
    expect(await editor.value()).toBe(originalValue)
  }

  await editor.send("ArrowLeft", "ArrowLeft")
  expect(await avatarIsExposed()).toBe(false)
  await editor.placeCaretInside("Before ", 5)
  await editor.send("ArrowRight", "ArrowRight", "ArrowUp")
  expect(await avatarIsExposed()).toBe(false)
  await editor.send("ArrowDown")
  expect(await avatarIsExposed()).toBe(false)
})
