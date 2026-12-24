class Embed < ApplicationRecord
  include ActionText::Attachable

  def content_type
    "application/vnd.actiontext.embed"
  end

  def to_editor_content_attachment_partial_path
    "embeds/editor"
  end
end
