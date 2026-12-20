/**
 * Make headless Chromium's WebGL2 follow iOS Safari's texture-filtering rules (#191), for the
 * one difference that blacked out the game on iPhones.
 *
 * iOS Safari (ANGLE on Metal) does not expose `OES_texture_float_linear`. Without it, a 32-bit
 * float texture (RGBA32F) sampled with a linear filter is *incomplete*, and WebGL returns
 * (0, 0, 0, 1) for every sample of it. SwiftShader, which CI runs, has the extension, so the
 * same frame renders there. This init script:
 * - hides `OES_texture_float_linear` from `getSupportedExtensions`/`getExtension`;
 * - remembers which textures were given 32-bit float storage, and while one of them is bound,
 *   turns a linear minification filter into a mipmapped one. The texture has no mipmaps, so it
 *   is incomplete for real, and the GPU samples black exactly as iOS does.
 *
 * Pass it to `page.addInitScript` before the page loads.
 */
export function emulateIosFloatFiltering(): void {
  const proto = WebGL2RenderingContext.prototype;
  const HIDDEN = 'OES_texture_float_linear';
  const float32 = new WeakSet<WebGLTexture>();
  const units = new WeakMap<
    WebGL2RenderingContext,
    { active: number; bound: Map<string, WebGLTexture | null> }
  >();
  const state = (gl: WebGL2RenderingContext) => {
    let s = units.get(gl);
    if (!s) {
      s = { active: gl.TEXTURE0, bound: new Map() };
      units.set(gl, s);
    }
    return s;
  };
  const key = (gl: WebGL2RenderingContext, target: number) => `${state(gl).active}:${target}`;
  const boundFloat = (gl: WebGL2RenderingContext, target: number) => {
    const t = state(gl).bound.get(key(gl, target));
    return !!t && float32.has(t);
  };

  const getSupported = proto.getSupportedExtensions;
  proto.getSupportedExtensions = function (this: WebGL2RenderingContext) {
    return (getSupported.call(this) ?? []).filter((name) => name !== HIDDEN);
  };
  const getExtension = proto.getExtension;
  proto.getExtension = function (this: WebGL2RenderingContext, name: string) {
    return name === HIDDEN ? null : getExtension.call(this, name);
  } as typeof proto.getExtension;

  const activeTexture = proto.activeTexture;
  proto.activeTexture = function (this: WebGL2RenderingContext, unit: number) {
    state(this).active = unit;
    activeTexture.call(this, unit);
  };
  const bindTexture = proto.bindTexture;
  proto.bindTexture = function (
    this: WebGL2RenderingContext,
    target: number,
    tex: WebGLTexture | null,
  ) {
    state(this).bound.set(key(this, target), tex);
    bindTexture.call(this, target, tex);
  };

  const LINEAR_MIPMAP_LINEAR = 0x2703;
  const LINEAR = 0x2601;
  const MIN_FILTER = 0x2801;
  const breakFilter = (gl: WebGL2RenderingContext, target: number) =>
    texParameteri.call(gl, target, MIN_FILTER, LINEAR_MIPMAP_LINEAR);
  const markFloat = (gl: WebGL2RenderingContext, target: number, internalFormat: number) => {
    if (internalFormat !== gl.RGBA32F && internalFormat !== gl.RGB32F) return;
    const t = state(gl).bound.get(key(gl, target));
    if (!t) return;
    float32.add(t);
    if (gl.getTexParameter(target, MIN_FILTER) === LINEAR) breakFilter(gl, target);
  };

  const texParameteri = proto.texParameteri;
  proto.texParameteri = function (
    this: WebGL2RenderingContext,
    target: number,
    pname: number,
    param: number,
  ) {
    if (pname === MIN_FILTER && param === LINEAR && boundFloat(this, target)) {
      breakFilter(this, target);
      return;
    }
    texParameteri.call(this, target, pname, param);
  };
  const texStorage2D = proto.texStorage2D;
  proto.texStorage2D = function (
    this: WebGL2RenderingContext,
    target: number,
    levels: number,
    fmt: number,
    w: number,
    h: number,
  ) {
    texStorage2D.call(this, target, levels, fmt, w, h);
    markFloat(this, target, fmt);
  };
  const texStorage3D = proto.texStorage3D;
  proto.texStorage3D = function (
    this: WebGL2RenderingContext,
    target: number,
    levels: number,
    fmt: number,
    w: number,
    h: number,
    d: number,
  ) {
    texStorage3D.call(this, target, levels, fmt, w, h, d);
    markFloat(this, target, fmt);
  };
  const texImage3D = proto.texImage3D;
  proto.texImage3D = function (this: WebGL2RenderingContext, ...args: unknown[]) {
    (texImage3D as (...a: unknown[]) => void).apply(this, args);
    markFloat(this, args[0] as number, args[2] as number);
  } as typeof proto.texImage3D;
  const texImage2D = proto.texImage2D;
  proto.texImage2D = function (this: WebGL2RenderingContext, ...args: unknown[]) {
    (texImage2D as (...a: unknown[]) => void).apply(this, args);
    if (args.length >= 6) markFloat(this, args[0] as number, args[2] as number);
  } as typeof proto.texImage2D;
}

/**
 * The emulation as an init script's source. TypeScript transpilers may wrap named functions in
 * a `__name` helper that does not exist in the page, so the source brings a stand-in for it.
 */
export const IOS_FLOAT_FILTERING_SCRIPT = `var __name = (f) => f; (${emulateIosFloatFiltering.toString()})();`;
