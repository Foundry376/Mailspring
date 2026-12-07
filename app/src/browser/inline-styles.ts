/* eslint global-require: "off" */

/**
 * Inlines the <style> rules in `html` onto the elements they match, so a reply or
 * forward keeps the quoted message's formatting once its <style> tags are sanitized
 * away. If juice can't parse the CSS, the HTML is returned unchanged.
 */
export function inlineStyles(html: string): string {
  // juice is ESM-only, so require() returns its module namespace.
  const juice = require('juice').default;
  try {
    return juice(html);
  } catch (e) {
    return html;
  }
}
