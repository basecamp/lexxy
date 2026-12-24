require "test_helper"

class Lexxy::TagHelperTest < ActionView::TestCase
  helper ActionText::ContentHelper

  setup do
    skip "lexxy_rich_textarea_tag is not available when using the ActionText::Editor adapter" if Lexxy.supports_editor_adapter?
  end

  test "#lexxy_rich_textarea_tag renders <action-text-attachment> elements" do
    person = people(:james)

    render inline: <<~ERB, locals: { post: posts(:hello_james) }
      <%= lexxy_rich_textarea_tag :body, post.body %>
    ERB

    assert_dom "lexxy-editor", count: 1 do |lexxy_editor, *|
      assert_dom fragment(lexxy_editor["value"]), "*" do |value|
        attachment = value.at("action-text-attachment")

        assert_equal "Hello ", value.text
        assert_equal "application/vnd.actiontext.mention", attachment["content-type"]

        # Assert the parts of the mention this test is about, not the partial's
        # exact markup: test/dummy/app/views/people/_person.html.erb is shared
        # with the attachment-content image tests and changes when they do.
        mention = fragment(JSON.parse(attachment["content"]))
        assert_dom mention, %(bc-mention[gid="#{person.to_gid}"]), count: 1
        assert_dom mention, "bc-mention em", text: person.name
        assert_dom mention, "bc-mention strong", text: person.initials
      end
    end
  end

  test "#lexxy_rich_textarea_tag renders custom attachments with their editor partial" do
    embed = Embed.new(id: 1)
    rich_text = ActionText::RichText.new(body: ActionText::Attachment.from_attachable(embed).to_html)

    render inline: <<~ERB, locals: { rich_text: rich_text }
      <%= lexxy_rich_textarea_tag :body, rich_text %>
    ERB

    assert_dom "lexxy-editor", count: 1 do |lexxy_editor, *|
      attachment = fragment(lexxy_editor["value"]).at("action-text-attachment")
      content = fragment(JSON.parse(attachment["content"]))

      assert_dom content, %(img[src="https://example.com/thumbnails/1.jpg"][data-in-editor="true"]), count: 1
      assert_dom content, "iframe", count: 0
    end
  end

  test "#lexxy_rich_textarea_tag renders passed in value" do
    render inline: <<~ERB
      <%= lexxy_rich_textarea_tag :body, "<p>Sample Content</p>" %>
    ERB
    assert_dom "lexxy-editor", count: 1 do |lexxy_editor, *|
      assert_equal "<p>Sample Content</p>", lexxy_editor["value"]
    end
  end

  test "#lexxy_rich_textarea_tag preserves HTML entities in code blocks" do
    code_html = '<pre data-language="html">&lt;div&gt;test&lt;/div&gt;</pre>'.html_safe

    render inline: <<~ERB, locals: { code_html: code_html }
      <%= lexxy_rich_textarea_tag :body, code_html %>
    ERB

    assert_dom "lexxy-editor", count: 1 do |lexxy_editor, *|
      value = lexxy_editor["value"]
      assert_includes value, "&lt;div&gt;"
      assert_not_includes value, "<div>"
    end
  end
end
