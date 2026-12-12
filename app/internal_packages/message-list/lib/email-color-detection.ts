// Also loaded by file path, outside the module system: app/src/browser/view-sessions.ts
// (emailColorsScript) serves this file to Views as `_runtime/email-colors.js`, and
// views/runtime/mailspring-view.js calls `prepareEmailColors`, `hasMostlyLightText` and
// `backgroundColorBehind` off `window.MailspringEmailColors`. Keep it import-free DOM code, and update both if it
// moves or those exports are renamed.
type RGBA = [number, number, number, number];

// Parses the `rgb(r, g, b)` / `rgba(r, g, b, a)` forms Chrome uses for computed
// colors. Returns null for anything else (eg. `color(srgb ...)`).
function parseComputedColor(value: string): RGBA | null {
  const m = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/.exec(value);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
}

function relativeLuminance([r, g, b]: RGBA): number {
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

// WCAG 2 contrast ratio, with `fg` alpha-composited over `bg` first.
function contrastRatio(fg: RGBA, bg: RGBA): number {
  const a = fg[3];
  const blended: RGBA = [
    fg[0] * a + bg[0] * (1 - a),
    fg[1] * a + bg[1] * (1 - a),
    fg[2] * a + bg[2] * (1 - a),
    1,
  ];
  const l1 = relativeLuminance(blended);
  const l2 = relativeLuminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

// The color a transparent iframe at `el` would show through to: the nearest
// ancestor with an opaque background, falling back to the document body.
export function backgroundColorBehind(el: HTMLElement): RGBA {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const color = parseComputedColor(window.getComputedStyle(node).backgroundColor);
    if (color && color[3] > 0) return color;
  }
  return (
    parseComputedColor(window.getComputedStyle(document.body).backgroundColor) || [255, 255, 255, 1]
  );
}

// Deliberately far below WCAG's 3:1 minimum. Muted grays like GitHub's `#555`
// code blocks (~1.9:1 on a dark theme) are still readable enough that flipping
// the whole message to a white page would be worse; the target is text that is
// nearly invisible, like `rgb(54,55,55)` body copy (~1.2:1).
const MIN_LEGIBLE_CONTRAST = 1.5;

// Mail clients serialize "default text" as an explicit black: Apple Mail wraps
// pasted signatures in `color: rgb(0, 0, 0)`, Outlook emits `color: black` and
// `color: windowtext`. Treat anything this dark as the sender's default rather
// than a design choice.
function isNearBlack([r, g, b]: RGBA): boolean {
  return r <= 32 && g <= 32 && b <= 32;
}

function ownTextLength(el: Element): number {
  let length = 0;
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE) length += node.textContent.trim().length;
  }
  return length;
}

// Backgrounds on inline elements are ignored so a highlighted word or styled
// link in an otherwise plain email doesn't count as painting the page.
function paintsOwnBackground(elements: HTMLElement[], win: Window): boolean {
  for (const el of elements) {
    const style = win.getComputedStyle(el);
    if (style.display === 'none' || style.display.startsWith('inline')) continue;
    if (style.backgroundImage !== 'none') return true;
    const bg = parseComputedColor(style.backgroundColor);
    if (!bg || bg[3] > 0) return true;
  }
  return false;
}

// Dark-mode blocks that only swap a logo (`.logo-dark { display: block }`) leave a
// light email light, so only color and background declarations count.
function setsColors(rules: CSSRuleList): boolean {
  for (const rule of Array.from(rules)) {
    const style = (rule as CSSStyleRule).style;
    if (style && (style.color || style.backgroundColor || style.backgroundImage)) return true;
    if ('cssRules' in rule && setsColors((rule as CSSGroupingRule).cssRules)) return true;
  }
  return false;
}

// Media rules have both `media` and `cssRules`; other grouping rules (@supports,
// @layer) only `cssRules`. Duck-typed because the email's rule classes belong to
// the iframe's realm, so `instanceof CSSMediaRule` fails.
function hasActiveDarkModeRule(rules: CSSRuleList, win: Window): boolean {
  for (const rule of Array.from(rules)) {
    if (!('cssRules' in rule)) continue;
    if ('media' in rule) {
      const { media, cssRules } = rule as CSSMediaRule;
      if (
        /prefers-color-scheme\s*:\s*dark/i.test(media.mediaText) &&
        win.matchMedia(media.mediaText).matches &&
        setsColors(cssRules)
      ) {
        return true;
      }
    }
    if (hasActiveDarkModeRule((rule as CSSGroupingRule).cssRules, win)) return true;
  }
  return false;
}

// True when the email's own stylesheets restyle it for dark mode and those rules
// currently apply, eg. Google Calendar invitations.
export function adaptsToDarkMode(wrapper: HTMLElement): boolean {
  const win = wrapper.ownerDocument.defaultView;
  if (!win) return false;
  for (const style of Array.from(wrapper.querySelectorAll('style'))) {
    if (style.sheet && hasActiveDarkModeRule(style.sheet.cssRules, win)) return true;
  }
  return false;
}

// Black text on a highlight or a box the sender painted is legible as is.
function sitsOnPaintedBackground(el: HTMLElement, wrapper: HTMLElement, win: Window): boolean {
  for (let node: HTMLElement | null = el; node && node !== wrapper; node = node.parentElement) {
    const style = win.getComputedStyle(node);
    if (style.backgroundImage !== 'none') return true;
    const bg = parseComputedColor(style.backgroundColor);
    if (!bg || bg[3] > 0) return true;
  }
  return false;
}

// Decides how an email's colors should be rendered against the theme, and
// returns true when it should be shown on a white page.
//
// Emails that paint their own backgrounds (marketing tables, colored wrappers)
// were designed for a white page and almost always assume the default text
// color is black, so they get the white page and their colors are left alone.
//
// Emails with no backgrounds render transparent so they blend into the message
// list. Their text sits directly on the theme background, so hardcoded
// near-black colors are replaced with the theme's text color (see
// `isNearBlack`), and any other hardcoded color that would be illegible against
// the theme falls back to the white page. Link colors are ignored because
// nearly every email colors its links and the stylesheet already restyles them
// for the theme. Fully transparent text is ignored because marketing emails use
// it for hidden preheaders.
//
// Emails whose own `prefers-color-scheme: dark` rules are active always stay
// transparent and keep their colors: a white page would put their light dark-mode
// text on white. Near-black text they didn't restyle is still rewritten.
export function prepareEmailColors(wrapper: HTMLElement, behind: RGBA): boolean {
  const win = wrapper.ownerDocument.defaultView;
  if (!win) return false;
  const adapts = adaptsToDarkMode(wrapper);

  const elements = Array.from(wrapper.querySelectorAll<HTMLElement>('*'));
  if (!adapts && paintsOwnBackground(elements, win)) return true;

  const defaultColor = win.getComputedStyle(wrapper).color;
  const nearBlackElements: HTMLElement[] = [];

  for (const el of elements) {
    if (!ownTextLength(el) || el.closest('a')) continue;
    const style = win.getComputedStyle(el);
    if (style.display === 'none') continue;

    const color = parseComputedColor(style.color);
    if (color && color[3] === 0) continue;
    if (color && isNearBlack(color)) {
      if (!sitsOnPaintedBackground(el, wrapper, win)) nearBlackElements.push(el);
      continue;
    }
    if (adapts) continue;
    if (!color || contrastRatio(color, behind) < MIN_LEGIBLE_CONTRAST) return true;
  }

  // Only rewrite once we know the email stays transparent: on a white page the
  // sender's black is correct.
  for (const el of nearBlackElements) {
    el.style.color = `var(--email-text-color, ${defaultColor})`;
  }
  return false;
}

// The luminance of #aaa. Secondary gray text on a white page stays below it; text set
// for a dark page (white, #ccc, #ddd) is above it.
const LIGHT_TEXT_LUMINANCE = 0.4;

// True when most of the email's visible text, by character count, is light: it was
// designed for a dark page (eg. Netflix and OpenTable newsletters), so inverting it for
// a dark theme would turn it light.
export function hasMostlyLightText(wrapper: HTMLElement): boolean {
  const win = wrapper.ownerDocument.defaultView;
  if (!win) return false;
  let light = 0;
  let dark = 0;
  for (const el of Array.from(wrapper.querySelectorAll<HTMLElement>('*'))) {
    const length = ownTextLength(el);
    if (!length || !el.getClientRects().length) continue;
    const color = parseComputedColor(win.getComputedStyle(el).color);
    if (!color || color[3] === 0) continue;
    if (relativeLuminance(color) >= LIGHT_TEXT_LUMINANCE) light += length;
    else dark += length;
  }
  return light > dark;
}
