/** True when the browser can create a WebGL2 context. */
export function hasWebGL2(doc: Document = document): boolean {
  try {
    const canvas = doc.createElement('canvas');
    return !!canvas.getContext('webgl2');
  } catch {
    return false;
  }
}

/** Replace the app root with a readable explanation when WebGL2 is missing. */
export function showWebGL2Unavailable(root: HTMLElement): void {
  root.innerHTML = '';
  const box = root.ownerDocument.createElement('div');
  box.setAttribute('role', 'alert');
  box.setAttribute('data-testid', 'webgl2-unavailable');
  box.style.cssText =
    'max-width:32rem;margin:20vh auto;padding:1.5rem;font:16px/1.5 system-ui,sans-serif;color:#d9d4c7;background:#111417;border:1px solid #2a2f33;border-radius:8px';
  box.innerHTML =
    '<h1 style="margin-top:0;font-size:1.25rem">Your browser cannot run this game</h1>' +
    '<p>Forest Chihuahuas: Hollowman needs WebGL 2. Use a current desktop version of Chrome, Edge, Firefox or Safari, and make sure hardware acceleration is turned on in the browser settings.</p>';
  root.append(box);
}
