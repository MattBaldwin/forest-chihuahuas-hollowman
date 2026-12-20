/** The GPU's name: unmasked where `WEBGL_debug_renderer_info` is exposed, else the masked one. */
export function gpuName(gl: WebGLRenderingContext | WebGL2RenderingContext): string {
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const name = ext
    ? (gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) as unknown)
    : (gl.getParameter(gl.RENDERER) as unknown);
  return typeof name === 'string' && name.length > 0 ? name : 'unknown';
}
