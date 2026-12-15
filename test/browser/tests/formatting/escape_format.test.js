import { test } from "../../test_helper.js"
import { expect } from "@playwright/test"
import { assertEditorBlocks, assertEditorHtml, assertEditorContent } from "../../helpers/assertions.js"
import { clickToolbarButton } from "../../helpers/toolbar.js"

test.describe("Escape format", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/")
    await page.waitForSelector("lexxy-editor[connected]")
    await page.waitForSelector("lexxy-toolbar[connected]")
  })

  test("escape from blockquote with list at end", async ({ page, editor }) => {
    await editor.send("First line")
    await editor.selectAll()

    await page.getByRole("button", { name: "Bullet list" }).click()
    await assertEditorHtml(editor, "<ul><li value=\"1\">First line</li></ul>")

    await clickToolbarButton(page, "insertQuoteBlock")
    await assertEditorHtml(
      editor,
      "<blockquote><ul><li value=\"1\">First line</li></ul></blockquote>",
    )

    await editor.send("ArrowRight")
    await editor.send("Enter", "Enter", "Enter")

    await editor.send("Outside quote")

    await assertEditorHtml(
      editor,
      "<blockquote><ul><li value=\"1\">First line</li></ul></blockquote><p>Outside quote</p>",
    )
  })

  test("split blockquote when escaping from middle", async ({
    page,
    editor,
  }) => {
    await editor.send("First paragraph")
    await editor.send("Enter")
    await editor.send("Second paragraph")
    await editor.send("Enter")
    await editor.send("Third paragraph")
    await editor.selectAll()
    await clickToolbarButton(page, "insertQuoteBlock")

    await editor.select("Second paragraph")
    await editor.send("ArrowRight")

    await editor.send("Enter", "Enter")

    await editor.send("Middle content")

    await assertEditorHtml(
      editor,
      "<blockquote><p>First paragraph</p><p>Second paragraph</p></blockquote><p>Middle content</p><blockquote><p>Third paragraph</p></blockquote>",
    )
  })

  test("split blockquote when escaping from middle of list", async ({
    page,
    editor,
  }) => {
    await editor.send("Item one")
    await editor.send("Enter")
    await editor.send("Item two")
    await editor.send("Enter")
    await editor.send("Item three")
    await editor.selectAll()
    await page.getByRole("button", { name: "Bullet list" }).click()

    await clickToolbarButton(page, "insertQuoteBlock")
    await assertEditorHtml(
      editor,
      "<blockquote><ul><li value=\"1\">Item one</li><li value=\"2\">Item two</li><li value=\"3\">Item three</li></ul></blockquote>",
    )

    await editor.select("Item two")
    await editor.send("ArrowRight")

    await editor.send("Enter", "Enter")

    await editor.send("Middle text")

    await assertEditorHtml(
      editor,
      "<blockquote><ul><li value=\"1\">Item one</li><li value=\"2\">Item two</li></ul></blockquote><p>Middle text</p><blockquote><ul><li value=\"1\">Item three</li></ul></blockquote>",
    )
  })

  test("escape without splitting when all nodes after are empty", async ({
    page,
    editor,
  }) => {
    await editor.send("Item one")
    await editor.selectAll()
    await page.getByRole("button", { name: "Bullet list" }).click()

    await clickToolbarButton(page, "insertQuoteBlock")
    await assertEditorHtml(
      editor,
      "<blockquote><ul><li value=\"1\">Item one</li></ul></blockquote>",
    )

    await editor.send("ArrowRight")
    await editor.send("Enter", "Enter", "Enter")

    await editor.send("After escape")

    await assertEditorHtml(
      editor,
      "<blockquote><ul><li value=\"1\">Item one</li></ul></blockquote><p>After escape</p>",
    )
  })

  test("insert paragraph without a selection", async ({ editor }) => {
    await editor.setValue("<blockquote><p>Quoted</p></blockquote>")

    await editor.locator.evaluate(async (el) => {
      const { $setSelection, INSERT_PARAGRAPH_COMMAND } = await import("/@id/lexical")
      el.editor.update(() => $setSelection(null))
      el.editor.dispatchCommand(INSERT_PARAGRAPH_COMMAND, undefined)
    })

    await assertEditorHtml(editor, "<blockquote><p>Quoted</p></blockquote>")
  })

  test("insert paragraph with a node selection", async ({ editor }) => {
    await editor.setValue("<blockquote><p>Quoted</p></blockquote><hr>")
    await editor.content.locator("figure.horizontal-divider").click()

    await editor.locator.evaluate(async (el) => {
      const { INSERT_PARAGRAPH_COMMAND } = await import("/@id/lexical")
      el.editor.dispatchCommand(INSERT_PARAGRAPH_COMMAND, undefined)
    })

    await assertEditorHtml(editor, "<blockquote><p>Quoted</p></blockquote><hr>")
  })

  test("exit code block by pressing Enter on empty last line", async ({ page, editor }) => {
    await editor.setValue("<pre><code>line one</code></pre>")
    await editor.click()

    await editor.send("End")
    await editor.send("Enter")
    await editor.send("Enter")

    await editor.send("outside text")

    await assertEditorContent(editor, async (content) => {
      await expect(content.locator("code")).toContainText("line one")
      await expect(content.locator("p")).toContainText("outside text")
    })
  })

  test("exit code block with ArrowDown when code block is last element", async ({ page, editor }) => {
    await editor.setValue("<pre><code>some code</code></pre>")
    await editor.click()

    await editor.send("End")
    await editor.send("ArrowDown")

    await editor.send("after code")

    await assertEditorContent(editor, async (content) => {
      await expect(content.locator("code")).toContainText("some code")
      await expect(content.locator("p")).toContainText("after code")
    })
  })

  test("Backspace in an empty quote after a table turns it into a paragraph", async ({ editor }) => {
    await editor.setValue("<table><tr><td>cell</td></tr></table><blockquote><p></p></blockquote>")
    await editor.content.locator("blockquote").click()

    await editor.send("Backspace")
    await editor.send("after table")

    await assertEditorBlocks(editor, [ "figure:cell", "p:after table" ])
  })

  test("Backspace in an empty paragraph keeps a quote after a table that holds a mention", async ({ editor }) => {
    const mention = '<action-text-attachment content-type="application/vnd.actiontext.mention" sgid="test-sgid-123" content="&lt;span class=&quot;person&quot;&gt;Alice&lt;/span&gt;">Alice</action-text-attachment>'
    await editor.setValue(`<table><tr><td>cell</td></tr></table><blockquote><p></p><p>${mention}</p></blockquote>`)
    await editor.content.locator("blockquote > p").first().click()

    await editor.send("Backspace")

    await expect.poll(() => editor.value()).toContain("test-sgid-123")
  })
})
