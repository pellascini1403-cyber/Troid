// @vitest-environment happy-dom
import { Graphics, RendererType, Sprite, type Container } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PARALLAX_FACTOR } from '@/render/layers';
import { Renderer2D } from '@/render/Renderer2D';
import { RESOLUTION_CAP } from '@/presentation/viewport';

/**
 * THE RENDERER, without a GPU (docs/PROMPT26-LOG.md F4.8). `Renderer2D` is the one place the game talks to Pixi's `Application`; the maths it uses (viewport, world transform, parallax) are tested on their own, so what is checked here is what only it does: how it
 * STARTS the application (the options that keep the cold start under its budget and keep WebGPU out), what it does when the window changes, when the player picks another quality, when the camera zooms, and that it can be drawn into and destroyed safely — a frame
 * that arrives after `destroy()` (the loop is still turning when a game is torn down) must not touch a dead application, and destroying twice must not either. The `Application` is a fake that records what it was told; Pixi's own containers, sprites and graphics are real.
 */
vi.mock('pixi.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('pixi.js')>();
  class FakeApplication {
    readonly stage = new actual.Container();
    readonly canvas = document.createElement('canvas');
    readonly renderer = { type: actual.RendererType.WEBGL, resize: vi.fn() };
    readonly render = vi.fn();
    readonly destroy = vi.fn();
    initOptions: Record<string, unknown> | null = null;
    async init(options: Record<string, unknown>): Promise<void> {
      this.initOptions = options;
    }
  }
  return { ...actual, Application: FakeApplication };
});

// (the sky is a gradient drawn on a 2D canvas, which a test DOM does not have: what it looks like is not the question here)
vi.mock('@/assets/proceduralTextures', async () => {
  const { Texture } = await import('pixi.js');
  return { verticalGradientTexture: () => Texture.WHITE };
});

interface Fake {
  stage: unknown;
  canvas: HTMLCanvasElement;
  renderer: { type: number; resize: ReturnType<typeof vi.fn> };
  render: ReturnType<typeof vi.fn>;
  destroy: ReturnType<typeof vi.fn>;
  initOptions: Record<string, unknown> | null;
}
const fake = (r: Renderer2D): Fake => r.app as unknown as Fake;

function hostOf(width: number, height: number): HTMLElement {
  const host = document.createElement('div');
  Object.defineProperty(host, 'clientWidth', { configurable: true, value: width });
  Object.defineProperty(host, 'clientHeight', { configurable: true, value: height });
  document.body.appendChild(host);
  return host;
}
const resizeHost = (host: HTMLElement, width: number, height: number): void => {
  Object.defineProperty(host, 'clientWidth', { configurable: true, value: width });
  Object.defineProperty(host, 'clientHeight', { configurable: true, value: height });
};
const setDpr = (dpr: number): void => void Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: dpr });
const SHAKE = { x: 0, y: 0, rollRad: 0 };

afterEach(() => {
  setDpr(1);
  document.body.innerHTML = '';
});

describe('Renderer2D: how it starts the application', () => {
  it('asks Pixi for exactly what the game was built around: WebGL then canvas (never WebGPU), no ticker, no extensions the game does not use, no antialiasing, the size of the host', async () => {
    setDpr(3);
    const host = hostOf(960, 540);
    const r = await Renderer2D.create({ host, viewHeight: 13.5 });
    expect(fake(r).initOptions).toMatchObject({
      preference: ['webgl', 'canvas'], // WebGPU is never tried: the game has never run on it
      skipExtensionImports: true, // ≈ 16 KB gz off the cold start (docs/PROMPT5-LOG.md S12)
      autoStart: false, // one loop, ours: no second ticker
      antialias: false,
      autoDensity: true,
      width: 960,
      height: 540,
    });
    expect(host.contains(fake(r).canvas), 'its canvas is in the host').toBe(true);
  });

  it('the resolution is the device\'s, up to the ceiling of the quality profile (balanced by default): a phone at 3× is not asked for 3×', async () => {
    setDpr(3);
    const r = await Renderer2D.create({ host: hostOf(960, 540), viewHeight: 13.5 });
    expect(r.qualityTier).toBe('medium');
    expect(fake(r).initOptions!['resolution']).toBe(RESOLUTION_CAP.medium);
    expect(r.viewport.resolution).toBe(RESOLUTION_CAP.medium);
    setDpr(1);
    const plain = await Renderer2D.create({ host: hostOf(960, 540), viewHeight: 13.5 });
    expect(fake(plain).initOptions!['resolution'], 'and a screen at 1× gets 1×').toBe(1);
  });

  it('a quality that the player chose (or a tier a tool names) is what it starts with', async () => {
    setDpr(3);
    expect((await Renderer2D.create({ host: hostOf(960, 540), viewHeight: 13.5, quality: 'low' })).qualityTier).toBe('low');
    expect((await Renderer2D.create({ host: hostOf(960, 540), viewHeight: 13.5, quality: 'high' })).viewport.resolution).toBe(RESOLUTION_CAP.high);
    expect((await Renderer2D.create({ host: hostOf(960, 540), viewHeight: 13.5, quality: 'low', tier: 'high' })).qualityTier, '`tier` wins when both are given').toBe('high');
  });

  it('says what the browser gave it to draw with', async () => {
    const r = await Renderer2D.create({ host: hostOf(960, 540), viewHeight: 13.5 });
    expect(r.kind).toBe('webgl');
    fake(r).renderer.type = RendererType.CANVAS;
    expect(r.kind).toBe('canvas');
  });
});

describe('Renderer2D: when the window changes, or the quality, or the camera zooms', () => {
  it('re-reads the size of the host and resizes the renderer to it, with the resolution it will draw at', async () => {
    setDpr(2);
    const host = hostOf(960, 540);
    const r = await Renderer2D.create({ host, viewHeight: 13.5 });
    const before = r.viewport.ppm;
    resizeHost(host, 1280, 720);
    const layout = r.resize();
    expect(fake(r).renderer.resize).toHaveBeenLastCalledWith(1280, 720, RESOLUTION_CAP.medium);
    expect(layout.ppm).toBeCloseTo(before * (720 / 540), 9);
    expect(r.viewport).toBe(layout);
  });

  it('a host that has no size yet (it has not been laid out) is given the window\'s, never zero', async () => {
    const r = await Renderer2D.create({ host: hostOf(0, 0), viewHeight: 13.5 });
    expect(fake(r).initOptions!['width']).toBe(window.innerWidth);
    expect(fake(r).initOptions!['height']).toBe(window.innerHeight);
  });

  it('another quality moves the resolution ceiling at once, and the renderer is resized to it', async () => {
    setDpr(3);
    const r = await Renderer2D.create({ host: hostOf(960, 540), viewHeight: 13.5 });
    r.setQuality('low');
    expect(r.qualityTier).toBe('low');
    expect(r.viewport.resolution).toBe(RESOLUTION_CAP.low);
    expect(fake(r).renderer.resize).toHaveBeenLastCalledWith(960, 540, RESOLUTION_CAP.low);
    r.setQuality('high');
    expect(r.viewport.resolution).toBe(RESOLUTION_CAP.high);
    r.setQuality('auto'); // `auto` starts on the balanced profile
    expect(r.qualityTier).toBe('medium');
    expect(fake(r).renderer.resize).toHaveBeenLastCalledWith(960, 540, RESOLUTION_CAP.medium);
  });

  it('fills what the game area leaves with bars: at the sides of an ultra-wide window, above and below a portrait one, none at 16:9', async () => {
    const barsOf = (r: Renderer2D): number => (r.layers.screen.children.find((c) => c instanceof Graphics) as Graphics).context.instructions.length;
    const host = hostOf(960, 540);
    const r = await Renderer2D.create({ host, viewHeight: 13.5 });
    expect([r.viewport.barX, r.viewport.barY, barsOf(r)], '16:9').toEqual([0, 0, 0]);
    resizeHost(host, 1800, 500);
    r.resize();
    expect(r.viewport.barX, 'ultra-wide').toBeGreaterThan(0);
    expect(barsOf(r), 'two bars, one each side').toBe(2);
    resizeHost(host, 400, 800);
    r.resize();
    expect(r.viewport.rotateDevice, 'a portrait window asks the player to turn the device').toBe(true);
    expect(r.viewport.barY).toBeGreaterThan(0);
    expect(barsOf(r), 'and two bars, above and below').toBe(2);
    resizeHost(host, 960, 540);
    r.resize();
    expect(barsOf(r), 'back to 16:9: the bars are taken away').toBe(0);
  });

  it('the sky fills exactly the game area, wherever it is', async () => {
    const host = hostOf(1800, 500);
    const r = await Renderer2D.create({ host, viewHeight: 13.5 });
    const sky = r.layers.sky.children.find((c) => c instanceof Sprite) as Sprite;
    const l = r.viewport;
    expect([sky.x, sky.y, sky.width, sky.height]).toEqual([l.contentX, l.contentY, l.contentWidth, l.contentHeight]);
  });
});

describe('Renderer2D: the camera', () => {
  it('what the camera looks at is the middle of the game area, and a metre is `ppm` pixels', async () => {
    const r = await Renderer2D.create({ host: hostOf(960, 540), viewHeight: 13.5 });
    r.applyCamera({ x: 10, y: 5 }, SHAKE, 13.5);
    const l = r.viewport;
    const c = r.worldToScreen(10, 5);
    expect(c.x).toBeCloseTo(l.contentX + l.contentWidth / 2, 6);
    expect(c.y).toBeCloseTo(l.contentY + l.contentHeight / 2, 6);
    const right = r.worldToScreen(11, 5);
    const up = r.worldToScreen(10, 6);
    expect(right.x - c.x, 'one metre right').toBeCloseTo(l.ppm, 6);
    expect(c.y - up.y, 'one metre up is up the screen').toBeCloseTo(l.ppm, 6);
    expect(l.ppm * 13.5, 'the visible height is the one that was asked for').toBeCloseTo(l.contentHeight, 6);
  });

  it('a camera that zooms (another visible height) changes the scale at once and keeps its centre', async () => {
    const r = await Renderer2D.create({ host: hostOf(960, 540), viewHeight: 13.5 });
    r.applyCamera({ x: 10, y: 5 }, SHAKE, 13.5);
    const wide = r.viewport.ppm;
    const centre = r.worldToScreen(10, 5);
    r.applyCamera({ x: 10, y: 5 }, SHAKE, 6.75);
    expect(r.viewport.ppm, 'half the height, twice the pixels per metre').toBeCloseTo(wide * 2, 9);
    const again = r.worldToScreen(10, 5);
    expect([again.x, again.y]).toEqual([centre.x, centre.y]);
    expect(r.worldToScreen(11, 5).x - again.x).toBeCloseTo(wide * 2, 6);
  });

  it('each backdrop layer moves on screen at its own fraction of the camera (parallax: far ones less than near ones), as the environment contract says', async () => {
    const r = await Renderer2D.create({ host: hostOf(960, 540), viewHeight: 13.5 });
    const { world } = r.layers;
    const screenX = (layer: Container): number => world.position.x + world.scale.x * (layer.position.x - world.pivot.x); // where the local origin of a layer is on screen
    r.applyCamera({ x: 0, y: 5 }, SHAKE, 13.5);
    const before = { far: screenX(r.layers.backdropFar), mid: screenX(r.layers.backdropMid), near: screenX(r.layers.backdropNear), fore: screenX(r.layers.foreground), world: screenX(world) };
    const dx = 20; // metres the camera moves
    r.applyCamera({ x: dx, y: 5 }, SHAKE, 13.5);
    const ppm = r.viewport.ppm;
    const moved = (b: number, layer: Container): number => -(screenX(layer) - b) / (dx * ppm); // the fraction of the camera's movement the layer shows
    const factor = {
      far: moved(before.far, r.layers.backdropFar),
      mid: moved(before.mid, r.layers.backdropMid),
      near: moved(before.near, r.layers.backdropNear),
      fore: moved(before.fore, r.layers.foreground),
      world: moved(before.world, world),
    };
    // (the offsets are snapped to a device pixel: a few hundredths of a fraction over 20 m)
    expect(factor.world, 'the world moves with the camera, one to one').toBeCloseTo(1, 2);
    expect(factor.far).toBeCloseTo(PARALLAX_FACTOR.backdropFar, 1);
    expect(factor.mid).toBeCloseTo(PARALLAX_FACTOR.backdropMid, 1);
    expect(factor.near).toBeCloseTo(PARALLAX_FACTOR.backdropNear, 1);
    expect(factor.fore).toBeCloseTo(PARALLAX_FACTOR.foreground, 1);
    expect(factor.far, 'the farther, the less').toBeLessThan(factor.mid);
    expect(factor.mid).toBeLessThan(factor.near);
  });
});

describe('Renderer2D: drawing and tearing down', () => {
  it('draws once per call, from the game\'s loop', async () => {
    const r = await Renderer2D.create({ host: hostOf(960, 540), viewHeight: 13.5 });
    r.render();
    r.render();
    expect(fake(r).render).toHaveBeenCalledTimes(2);
  });

  it('destroys the application with its canvas, its children and its textures — once, however many times it is asked', async () => {
    const r = await Renderer2D.create({ host: hostOf(960, 540), viewHeight: 13.5 });
    r.destroy();
    r.destroy();
    expect(fake(r).destroy).toHaveBeenCalledTimes(1);
    expect(fake(r).destroy).toHaveBeenCalledWith({ removeView: true }, { children: true, texture: true });
  });

  it('a frame that arrives after the game was torn down draws nothing (the loop may still be turning)', async () => {
    const r = await Renderer2D.create({ host: hostOf(960, 540), viewHeight: 13.5 });
    r.destroy();
    r.render();
    expect(fake(r).render).not.toHaveBeenCalled();
  });
});
