import _ from 'underscore';
import { isDarkColor } from '../../../src/theme-manager';

/**
 * The `Theme` pushed to Views (`useTheme`). `colors` keys become
 * `--ms-<key>` CSS variables and `ms-<key>` Tailwind colors inside the View, so renaming one
 * breaks every View that uses it.
 */
export interface ViewTheme {
  mode: 'light' | 'dark';
  colors: {
    bg: string;
    panel: string;
    text: string;
    muted: string;
    border: string;
    accent: string;
    danger: string;
    success: string;
    warning: string;
    link: string;
    heading: string;
  };
  chart: string[];
  font: { family: string; size: string };
  /**
   * The host's own button and sidebar card styles, keyed by CSS variable name without the
   * `--ms-` prefix (`button-background-color`, `card-padding`, …). They back the runtime's
   * `.ms-button`, `.ms-button-primary` and `.ms-card` classes.
   */
  controls: { [variable: string]: string };
}

// Each entry is a `data-token` on a probe child; views.less assigns the matching LESS
// variable to that child's `color`.
const COLOR_PROBES: { [key in keyof ViewTheme['colors']]: string } = {
  bg: 'background',
  panel: 'background-secondary',
  text: 'text',
  muted: 'text-subtle',
  border: 'border',
  accent: 'accent',
  danger: 'danger',
  success: 'success',
  warning: 'warning',
  link: 'link',
  heading: 'text-heading',
};

// Each control is read from a hidden element with the host's own classes, so themes that
// restyle `.btn` or `.sidebar-section` restyle the View's controls too.
const BUTTON_PROPERTIES = [
  'color',
  'background-color',
  'background-image',
  'border-top-width',
  'border-top-style',
  'border-top-color',
  'border-radius',
  'box-shadow',
  'font-size',
  'font-weight',
  'height',
  'padding-left',
];
const CARD_PROPERTIES = [
  'background-color',
  'border-top-width',
  'border-top-style',
  'border-top-color',
  'border-radius',
  'box-shadow',
  'padding-top',
];
const INPUT_PROPERTIES = [
  'color',
  'background-color',
  'border-top-width',
  'border-top-style',
  'border-top-color',
  'border-radius',
  'box-shadow',
  'padding-left',
];
// Each control is read from a hidden copy of the host's own markup, placed where a thread's
// sidebar cards are, so themes that restyle buttons or cards there (ui-darkside scopes its
// sidebar overrides under the Thread sheet's sidebar column) restyle the View's controls too.
const PROBE_SCAFFOLD =
  '<div class="sheet" data-id="Thread"><div class="column-MessageListSidebar">' +
  '<div class="sidebar-section" data-control="card">' +
  '<div class="btn" data-control="button"></div>' +
  '<div class="btn btn-emphasis" data-control="button-primary"></div>' +
  '<input type="text" data-control="input">' +
  '</div></div></div>';
const CONTROL_PROPERTIES: { [control: string]: string[] } = {
  button: BUTTON_PROPERTIES,
  'button-primary': BUTTON_PROPERTIES,
  input: INPUT_PROPERTIES,
  card: CARD_PROPERTIES,
};

function controlTokens(): ViewTheme['controls'] {
  const scaffold = document.createElement('div');
  scaffold.style.position = 'absolute';
  scaffold.style.visibility = 'hidden';
  scaffold.style.pointerEvents = 'none';
  scaffold.innerHTML = PROBE_SCAFFOLD;
  document.body.appendChild(scaffold);
  const controls: ViewTheme['controls'] = {};
  for (const el of Array.from(scaffold.querySelectorAll<HTMLElement>('[data-control]'))) {
    const { control } = el.dataset;
    const style = window.getComputedStyle(el);
    for (const property of CONTROL_PROPERTIES[control]) {
      controls[`${control}-${property}`] = style.getPropertyValue(property);
    }
  }
  scaffold.remove();
  return controls;
}

// Categorical series colors, chosen to stay distinguishable from each other and legible on
// the theme background. The dark set is lighter and less saturated for the dark surface.
const CHART_COLORS = {
  light: ['#2f6fdf', '#e8702a', '#2a9d6f', '#c43d8a', '#7a5af5', '#b8921a', '#1b9fb5', '#8c6239'],
  dark: ['#6f9bf0', '#f29a5c', '#5cc49a', '#e07ab3', '#a68cf8', '#e0c050', '#5ccbe0', '#c49a73'],
};

/**
 * The default light theme's tokens (static/style/base/ui-variables.less) as computed styles
 * report them, with the stock blue accent in place of the system accent. Share posters always
 * use these, so a public image looks the same whatever theme the sharer runs.
 */
export const LIGHT_THEME_TOKENS: ViewTheme = {
  mode: 'light',
  colors: {
    bg: 'rgb(255, 255, 255)',
    panel: 'rgb(246, 246, 246)',
    text: 'rgb(35, 31, 32)',
    muted: 'rgba(35, 31, 32, 0.8)',
    border: 'rgb(230, 230, 230)',
    accent: 'rgb(65, 155, 249)',
    danger: 'rgb(217, 83, 79)',
    success: 'rgb(92, 179, 70)',
    warning: 'rgb(240, 173, 78)',
    link: 'rgb(65, 155, 249)',
    heading: 'rgb(67, 70, 72)',
  },
  chart: CHART_COLORS.light,
  font: { family: '"Nylas-Pro", Helvetica, sans-serif', size: '14px' },
  controls: {
    'button-color': 'rgb(35, 31, 32)',
    'button-background-color': 'rgb(255, 255, 255)',
    'button-background-image': 'none',
    'button-border-top-width': '0px',
    'button-border-top-style': 'none',
    'button-border-top-color': 'rgb(35, 31, 32)',
    'button-border-radius': '3px',
    'button-box-shadow':
      'rgba(0, 0, 0, 0.15) 0px 0.5px 0px 0px, rgba(0, 0, 0, 0.15) 0px -0.5px 0px 0px, rgba(0, 0, 0, 0.15) 0.5px 0px 0px 0px, rgba(0, 0, 0, 0.15) -0.5px 0px 0px 0px, rgba(0, 0, 0, 0.15) 0px 0.5px 1px 0px',
    'button-font-size': '13.02px',
    'button-font-weight': '400',
    'button-height': '24.7344px',
    'button-padding-left': '10.416px',
    'button-primary-color': 'rgb(255, 255, 255)',
    'button-primary-background-color': 'rgba(0, 0, 0, 0)',
    'button-primary-background-image':
      'linear-gradient(rgb(107, 177, 249) 0%, rgb(10, 128, 255) 100%)',
    'button-primary-border-top-width': '1px',
    'button-primary-border-top-style': 'solid',
    'button-primary-border-top-color': 'rgb(56, 120, 250)',
    'button-primary-border-radius': '3px',
    'button-primary-box-shadow': 'none',
    'button-primary-font-size': '13.02px',
    'button-primary-font-weight': '500',
    'button-primary-height': '24.7344px',
    'button-primary-padding-left': '10.416px',
    'input-color': 'rgb(35, 31, 32)',
    'input-background-color': 'rgb(255, 255, 255)',
    'input-border-top-width': '1px',
    'input-border-top-style': 'solid',
    'input-border-top-color': 'rgba(230, 230, 230, 0.9)',
    'input-border-radius': '3px',
    'input-box-shadow': 'none',
    'input-padding-left': '5px',
    'card-background-color': 'rgb(255, 255, 255)',
    'card-border-top-width': '1px',
    'card-border-top-style': 'solid',
    'card-border-top-color': 'rgb(230, 230, 230)',
    'card-border-radius': '5px',
    'card-box-shadow': 'none',
    'card-padding-top': '15px',
  },
};

// The theme is defined in LESS variables, which don't exist at runtime. views.less assigns
// each one to a hidden probe element, so the resolved values (including the system accent
// and the active theme's overrides) can be read back from computed styles.
export function currentThemeTokens(): ViewTheme {
  const probe = document.createElement('div');
  probe.className = 'views-theme-probe';
  for (const token of [...Object.values(COLOR_PROBES), 'font']) {
    const el = document.createElement('div');
    el.dataset.token = token;
    probe.appendChild(el);
  }
  document.body.appendChild(probe);

  const resolved: { [token: string]: CSSStyleDeclaration } = {};
  for (const el of Array.from(probe.children) as HTMLElement[]) {
    resolved[el.dataset.token] = window.getComputedStyle(el);
  }
  const colors = {} as ViewTheme['colors'];
  for (const [key, token] of Object.entries(COLOR_PROBES)) {
    colors[key] = resolved[token].color;
  }
  const font = { family: resolved.font.fontFamily, size: resolved.font.fontSize };
  probe.remove();

  const mode = isDarkColor(colors.bg) ? 'dark' : 'light';
  return { mode, colors, chart: CHART_COLORS[mode], font, controls: controlTokens() };
}

/**
 * Calls `callback` whenever the resolved theme changes. Theme switches, automatic light/dark
 * switching, and the system accent color (ThemeManager.applySystemAccent) all land as
 * changes to the `<managed-styles>` stylesheets, so watching those catches every source
 * without each one needing its own event. Restyles that don't change any token are dropped.
 */
export function onThemeChange(callback: () => void): () => void {
  const container = document.querySelector('managed-styles') || document.head;
  let last = JSON.stringify(currentThemeTokens());

  const check = _.debounce(() => {
    const next = JSON.stringify(currentThemeTokens());
    if (next === last) return;
    last = next;
    callback();
  }, 100);

  const observer = new MutationObserver(check);
  observer.observe(container, { childList: true, subtree: true, characterData: true });
  return () => {
    observer.disconnect();
    check.cancel();
  };
}
