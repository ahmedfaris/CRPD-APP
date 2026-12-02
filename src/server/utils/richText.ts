// Rich text written in the ticket editor (WordEditor) is shown as HTML. Only the formatting the
// editor itself produces is kept; scripts, event handlers, links, images, styles and frames are
// removed, so stored text can never run code in another user's browser.
import sanitizeHtml from 'sanitize-html';

const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: ['p', 'br', 'div', 'span', 'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'sub', 'sup',
    'h1', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'hr'],
  allowedAttributes: { '*': ['dir', 'style'] },
  allowedStyles: { '*': { 'text-align': [/^(left|right|center|justify|start|end)$/] } },
  disallowedTagsMode: 'discard',
  allowedSchemes: [],
  allowProtocolRelative: false,
};

export function sanitizeRichText(html: unknown): string {
  if (typeof html !== 'string' || html === '') return '';
  return sanitizeHtml(html, OPTIONS);
}
