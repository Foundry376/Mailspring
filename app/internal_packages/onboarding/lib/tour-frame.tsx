import { React } from 'mailspring-exports';

/** A point or area of a tour image, as fractions of its width and height. */
export interface Point {
  x: number;
  y: number;
}
export interface Region extends Point {
  w: number;
  h: number;
}

/** The whole window on the desktop, or a region of it. */
export type CameraTarget = 'window' | Region;

export interface Camera {
  scale: number;
  x: number;
  y: number;
}

// Matches .tour-frame in onboarding.less: the full width of the window, above the text.
export const FRAME_WIDTH = 900;
export const FRAME_HEIGHT = 405;
// At 1x an image spans the frame's width; every tour image is a 1440x880 window.
export const IMAGE_WIDTH = FRAME_WIDTH;
export const IMAGE_HEIGHT = (FRAME_WIDTH * 880) / 1440;
// The images are 2880px wide, enough for 2x displays up to this zoom. They're laid out at this
// size and scaled down, so they're never drawn larger than they were rasterized.
const MAX_ZOOM = 1.6;
// How much room the camera leaves around a region.
const MARGIN = 1.4;
// How much desktop shows around the whole window. The bottom leaves room for the step dots.
const DESKTOP_TOP = 20;
const DESKTOP_BOTTOM = 46;
// How much desktop a `desktop` camera keeps past the window's edge.
const DESKTOP_EDGE = 30;
// The window's corner radius on screen, at any zoom: a macOS window's.
const WINDOW_RADIUS = 9;

export const TourImage = {
  mail: 'tour-mail@2x.webp',
  views: 'tour-views@2x.webp',
  calendar: 'tour-calendar@2x.webp',
  tracking: ['tour-tracking-0@2x.webp', 'tour-tracking-1@2x.webp', 'tour-tracking-2@2x.webp'],
  receipt: 'tour-receipt@2x.webp',
  sendLater: 'tour-send-later@2x.webp',
};

/**
 * The zoom and offset, in frame pixels, that show a target. `desktop` keeps a strip of desktop
 * past the window's nearest edge rather than filling the frame, and `zoom` replaces the zoom
 * that would fit the region.
 */
export function cameraFor(
  target: CameraTarget,
  { desktop, zoom }: { desktop?: boolean; zoom?: number } = {}
): Camera {
  if (target === 'window') {
    return windowCamera(FRAME_HEIGHT, DESKTOP_TOP, DESKTOP_BOTTOM);
  }
  const fit = Math.min(
    FRAME_WIDTH / (target.w * IMAGE_WIDTH * MARGIN),
    FRAME_HEIGHT / (target.h * IMAGE_HEIGHT * MARGIN)
  );
  // Below 1x the image no longer fills the frame's width, which only a desktop camera allows.
  const scale = zoom ?? Math.min(MAX_ZOOM, desktop ? fit : Math.max(1, fit));
  // Centers the region, but stops at the window's edge, or a strip of desktop past it.
  const edge = desktop ? DESKTOP_EDGE : 0;
  const clamp = (offset: number, frame: number, image: number) =>
    Math.min(edge, Math.max(frame - image * scale - edge, offset));
  return {
    scale,
    x: clamp(
      FRAME_WIDTH / 2 - (target.x + target.w / 2) * IMAGE_WIDTH * scale,
      FRAME_WIDTH,
      IMAGE_WIDTH
    ),
    y: clamp(
      FRAME_HEIGHT / 2 - (target.y + target.h / 2) * IMAGE_HEIGHT * scale,
      FRAME_HEIGHT,
      IMAGE_HEIGHT
    ),
  };
}

/** The whole window, centered across a frame with this much desktop above and below it. */
function windowCamera(frameHeight: number, top: number, bottom: number): Camera {
  const scale = (frameHeight - top - bottom) / IMAGE_HEIGHT;
  return { scale, x: (FRAME_WIDTH - IMAGE_WIDTH * scale) / 2, y: top };
}

// The welcome page's frame fills the window above the footer, with the title on the desktop
// below the app's window. The tutorial opens in this layout when it follows the welcome page,
// then moves into its own.
export const WELCOME_FRAME_HEIGHT = 527;
export const WELCOME_CAMERA = windowCamera(WELCOME_FRAME_HEIGHT, 56, 90);

let arrivingFromWelcome = false;

/** Tells the next tutorial page to open in the welcome page's layout. */
export function handOffFromWelcome() {
  arrivingFromWelcome = true;
}

export function takeWelcomeHandoff() {
  const arriving = arrivingFromWelcome;
  arrivingFromWelcome = false;
  return arriving;
}

/** Where a point of the image is in the frame, as CSS left and top. */
export function toFrame(camera: Camera, p: Point) {
  return {
    left: camera.x + p.x * IMAGE_WIDTH * camera.scale,
    top: camera.y + p.y * IMAGE_HEIGHT * camera.scale,
  };
}

/** The app's window: every image stacked, with the visible one faded in. */
export const TourWindow = ({
  images,
  visible,
  camera,
}: {
  images: string[];
  visible: string;
  camera: Camera;
}) => (
  <div
    className="tour-window"
    style={{
      width: IMAGE_WIDTH * MAX_ZOOM,
      height: IMAGE_HEIGHT * MAX_ZOOM,
      transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.scale / MAX_ZOOM})`,
      borderRadius: (WINDOW_RADIUS * MAX_ZOOM) / camera.scale,
    }}
  >
    {images.map((image) => (
      <img
        key={image}
        alt=""
        className={image === visible ? 'visible' : ''}
        src={`mailspring://onboarding/assets/${image}`}
      />
    ))}
  </div>
);
