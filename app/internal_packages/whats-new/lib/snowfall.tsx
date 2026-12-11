import React from 'react';
import { Drift, Flake, Ledge, SnowScene } from './snow';

const LEDGE_SELECTOR = '[data-snow-ledge]';
const BUTTON_CORNER = 4;
const CRYSTAL_MIN_RADIUS = 2.6;
const MAX_STEP_SECONDS = 0.05;

// The circle drawn inside mailspring.png, as fractions of the image's size.
const ICON_CIRCLE = { centerX: 0.5, centerY: 0.484, radius: 0.4375 };
// Snow slides off the sides of the circle, so only this much of its width holds any.
const ICON_HOLD = 0.74;

// Uses layout offsets because the modal and its pages are mid-transform as they animate in, which
// skews getBoundingClientRect.
function ledgeFor(el: HTMLElement): Ledge {
  const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = el;
  if (el.dataset.snowLedge === 'icon') {
    const radius = offsetWidth * ICON_CIRCLE.radius;
    const hold = radius * ICON_HOLD;
    const centerY = offsetTop + offsetHeight * ICON_CIRCLE.centerY;
    return {
      left: offsetLeft + offsetWidth * ICON_CIRCLE.centerX - hold,
      width: hold * 2,
      top: (x) => centerY - Math.sqrt(Math.max(0, radius * radius - (x - hold) ** 2)),
    };
  }
  // The modal opens with a button focused, and its ring would hide most of the snow behind it.
  const { outlineStyle, outlineWidth, outlineOffset } = getComputedStyle(el);
  const ring = outlineStyle === 'none' ? 0 : parseFloat(outlineWidth) + parseFloat(outlineOffset);
  return {
    left: offsetLeft + BUTTON_CORNER,
    width: offsetWidth - BUTTON_CORNER * 2,
    top: () => offsetTop - ring,
  };
}

function drawFlake(ctx: CanvasRenderingContext2D, flake: Flake) {
  const { x, y, radius, opacity, phase, spin } = flake;
  ctx.globalAlpha = opacity;
  if (radius < CRYSTAL_MIN_RADIUS) {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(phase * spin);
  ctx.beginPath();
  for (let arm = 0; arm < 6; arm++) {
    ctx.rotate(Math.PI / 3);
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -radius * 1.35);
    ctx.moveTo(-radius * 0.4, -radius * 1.15);
    ctx.lineTo(0, -radius * 0.75);
    ctx.lineTo(radius * 0.4, -radius * 1.15);
  }
  ctx.stroke();
  ctx.restore();
}

function drawDrift(ctx: CanvasRenderingContext2D, ledge: Ledge, drift: Drift) {
  const last = drift.depths.length - 1;
  ctx.globalAlpha = 1;
  ctx.beginPath();
  for (let x = 0; x <= last; x++) ctx.lineTo(ledge.left + x, ledge.top(x) - drift.depths[x]);
  // Runs slightly under the ledge, which is drawn over the canvas, so no gap shows between them.
  for (let x = last; x >= 0; x--) ctx.lineTo(ledge.left + x, ledge.top(x) + 1);
  ctx.closePath();
  ctx.fill();
}

/**
 * Snow falling behind its siblings, piling up on those marked `data-snow-ledge`. Its parent must be
 * positioned, and be a stacking context for the canvas to sit at the back of.
 *
 * The stylesheet sets the snow's colour, and its strength as the canvas's opacity, which caps how far
 * any pixel can move from the background however much snow overlaps there.
 */
export class Snowfall extends React.Component<Record<string, never>> {
  static displayName = 'Snowfall';

  _canvas = React.createRef<HTMLCanvasElement>();
  _frame: number | null = null;
  _lastTime: number | null = null;
  _scene: SnowScene | null = null;
  _drifts = new Map<HTMLElement, Drift>();
  _reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  componentDidMount() {
    this._frame = requestAnimationFrame(this._onFrame);
  }

  componentWillUnmount() {
    if (this._frame !== null) cancelAnimationFrame(this._frame);
  }

  _onFrame = (time: number) => {
    this._frame = requestAnimationFrame(this._onFrame);
    // Frames stop while the window is hidden; capping the step keeps the snow from jumping after.
    const elapsed = this._lastTime === null ? 0 : (time - this._lastTime) / 1000;
    this._lastTime = time;
    this._render(this._reducedMotion.matches ? 0 : Math.min(elapsed, MAX_STEP_SECONDS));
  };

  // Ledges are measured every frame, since the text above them can rewrap as fonts load.
  _ledges() {
    const elements =
      this._canvas.current.parentElement.querySelectorAll<HTMLElement>(LEDGE_SELECTOR);
    return Array.from(elements).map((el) => {
      const ledge = ledgeFor(el);
      let drift = this._drifts.get(el);
      if (!drift || drift.depths.length !== Math.max(1, Math.round(ledge.width))) {
        drift = new Drift(ledge.width);
        this._drifts.set(el, drift);
      }
      return { ledge, drift };
    });
  }

  _render(seconds: number) {
    const canvas = this._canvas.current;
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;

    const scale = window.devicePixelRatio;
    if (!this._scene || this._scene.width !== width || this._scene.height !== height) {
      this._scene = new SnowScene(width, height);
    }
    if (
      canvas.width !== Math.round(width * scale) ||
      canvas.height !== Math.round(height * scale)
    ) {
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
    }

    const ledges = this._ledges();
    this._scene.step(seconds, ledges);

    const ctx = canvas.getContext('2d');
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = ctx.strokeStyle = getComputedStyle(canvas).color;
    ctx.lineWidth = 0.9;
    ctx.lineCap = 'round';
    for (const flake of this._scene.flakes) drawFlake(ctx, flake);
    for (const { ledge, drift } of ledges) drawDrift(ctx, ledge, drift);
  }

  render() {
    return <canvas ref={this._canvas} className="whats-new-snow" aria-hidden="true" />;
  }
}
