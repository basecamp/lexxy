require "application_system_test_case"

# Person renders the same partial in the editor and on the page, so this uses
# Embed, whose editor partial is a thumbnail and whose public partial is a link.
class AttachmentEditorPartialRoundTripTest < ApplicationSystemTestCase
  test "an attachment's editor partial survives save, render and re-edit" do
    embed = embeds(:video)

    visit edit_post_path(posts(:embedded_video))
    wait_for_editor

    assert_thumbnail_in_editor embed
    assert_thumbnail_in_saved_value embed

    click_on "Update Post"

    within "article.post" do
      assert_link "Video #{embed.id}", href: embed.url
      assert_no_selector "img"
    end

    click_on "Edit this post"
    wait_for_editor

    assert_thumbnail_in_editor embed
    assert_thumbnail_in_saved_value embed
  end

  private
    def assert_thumbnail_in_editor(embed)
      within find_editor.selector do
        assert_selector %(action-text-attachment[content-type="application/vnd.actiontext.embed"] img[alt="Thumbnail of video #{embed.id}"]), visible: :all
        assert_no_link "Video #{embed.id}"
      end
    end

    def assert_thumbnail_in_saved_value(embed)
      attachment = Capybara.string(find_editor.value)
        .find(%(action-text-attachment[content-type="application/vnd.actiontext.embed"]))

      Capybara.string(CGI.unescapeHTML(attachment["content"]))
        .assert_selector %(img[alt="Thumbnail of video #{embed.id}"]), visible: :all
    end
end
