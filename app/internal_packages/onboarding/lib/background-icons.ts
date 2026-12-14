// The icons around the welcome page's window, from the old welcome art: welcome-icons@2x.webp
// holds each complete icon masked to its own strokes. Each entry is [x, y, width, height] in the
// sheet, then the icon's center in the frame and its scale in frame pixels per sheet pixel,
// which draws every icon at about the same size. The centers come from best-candidate sampling
// (Mitchell's algorithm) over the desktop around the window, so they're evenly spaced without
// rows or columns, and a few run past the frame's left and right edges.
export const WELCOME_ICON_SHEET = { width: 1993, height: 135 };

export const WelcomeIcons: [number, number, number, number, number, number, number][] = [
  [0, 0, 119, 135, 52.2, 267.4, 0.2444],
  [123, 0, 90, 99, 882.3, 346.4, 0.3333],
  [217, 0, 119, 73, 197.6, 502.0, 0.2773],
  [340, 0, 77, 56, 841.2, 56.0, 0.4286],
  [421, 0, 158, 127, 880.3, 493.4, 0.2089],
  [583, 0, 127, 108, 100.9, 37.1, 0.2598],
  [714, 0, 106, 103, 672.6, 473.5, 0.3113],
  [824, 0, 77, 56, 5.3, 475.2, 0.4286],
  [905, 0, 120, 73, 806.9, 144.9, 0.275],
  [1029, 0, 93, 90, 96.0, 489.6, 0.3548],
  [1126, 0, 112, 79, 18.8, 135.3, 0.2946],
  [1242, 0, 92, 88, 2.4, 380.4, 0.3587],
  [1338, 0, 112, 77, 882.7, 250.6, 0.2946],
  [1454, 0, 156, 102, 94.9, 170.7, 0.2115],
  [1614, 0, 104, 80, 108.7, 376.6, 0.3173],
  [1722, 0, 107, 103, 743.4, 494.1, 0.3084],
  [1833, 0, 156, 102, 828.3, 407.6, 0.2115],
];

// Where the month calendar, drawn as an SVG, is centered.
export const WELCOME_CALENDAR_CENTER = { x: 797.0, y: 287.4 };
