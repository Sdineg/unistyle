const EMBEDDED_IMAGE_RE = /!\[([^\]\n]*)\]\(\s*data:image\/(?:(?!!\[)[^\n])*\)/gi;

/**
 * Replaces embedded `data:image/...` sources in Markdown with a relative image
 * path, e.g. for a "clean" .md export.
 *
 * Data URIs are single-line by definition, but SVG payloads may contain `)` in
 * `rgba(...)`, path data or text. The match is therefore greedy within a line
 * but stops before the next image, so several images are not merged.
 */
export function stripEmbeddedImageSources(markdown: string): string {
  return markdown.replace(EMBEDDED_IMAGE_RE, '![$1](./images/illustration.png)');
}
