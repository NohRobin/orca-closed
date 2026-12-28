const EXCERPT_CHARS = 160

/** A part of a page as one line of plain words, without its heading and Markdown marks. */
export function wikiExcerpt(text: string): string {
  const plain = text
    .replace(/<!--.*?(?:-->|$)/gs, ' ')
    .replace(/^(\s*#{1,6}\s.*?)\s*\{#[^\s{}]+\}\s*$/gm, '$1')
    .replace(/^\s*#{1,6}\s.*(?:\n|$)/, '')
    .replace(/<[^>\n]*>/g, ' ')
    .replace(/!\[([^\]\n]*)\]\([^)\n]*\)/g, '$1')
    .replace(/\[\[(?:[^\]|\n]*\|)?([^\]\n]*)\]\]/g, '$1')
    .replace(/\[([^\]\n]*)\]\([^)\n]*\)/g, '$1')
    .replace(/^\s*(?:`{3,}|~{3,}).*$/gm, ' ')
    .replace(/^[\s|:-]+$/gm, ' ')
    .replace(/^\s*(?:#{1,6}|>+|[-*+]|\d+\.)\s+/gm, ' ')
    .replace(/\[![A-Z]+\]/g, ' ')
    .replace(/[*`|]|__|~~/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return plain.length > EXCERPT_CHARS ? `${plain.slice(0, EXCERPT_CHARS)}…` : plain
}
