import { vi } from 'vitest';

/**
 * Just enough of a document for React to mount a few elements in Node: a tree, attributes and inline
 * styles. Nothing is laid out, no event is ever sent, and frames come only when `frame()` asks.
 */
export class TinyNode {
  parentNode: TinyNode | null = null;
  childNodes: TinyNode[] = [];
  readonly style: Record<string, unknown> = {
    setProperty(name: string, value: string) {
      (this as Record<string, unknown>)[name] = value;
    },
    removeProperty(name: string) {
      delete (this as Record<string, unknown>)[name];
    },
  };
  readonly attributes = new Map<string, string>();
  readonly namespaceURI = 'http://www.w3.org/1999/xhtml';
  readonly ownerDocument: unknown;
  readonly nodeType: number;
  readonly nodeName: string;
  readonly tagName: string;
  private own = '';

  constructor(ownerDocument: unknown, nodeType: number, nodeName: string) {
    this.ownerDocument = ownerDocument;
    this.nodeType = nodeType;
    this.nodeName = nodeName;
    this.tagName = nodeName;
  }

  get firstChild() {
    return this.childNodes[0] ?? null;
  }
  get lastChild() {
    return this.childNodes.at(-1) ?? null;
  }
  get nextSibling(): TinyNode | null {
    const beside = this.parentNode?.childNodes ?? [];
    return beside[beside.indexOf(this) + 1] ?? null;
  }
  get textContent(): string {
    return this.own + this.childNodes.map((c) => c.textContent).join('');
  }
  set textContent(text: string) {
    this.childNodes = [];
    this.own = text;
  }
  get nodeValue() {
    return this.own;
  }
  set nodeValue(text: string) {
    this.own = text;
  }

  insertBefore(node: TinyNode, before: TinyNode | null) {
    node.parentNode?.removeChild(node);
    const at = before ? this.childNodes.indexOf(before) : this.childNodes.length;
    this.childNodes.splice(at, 0, node);
    node.parentNode = this;
    return node;
  }
  appendChild(node: TinyNode) {
    return this.insertBefore(node, null);
  }
  removeChild(node: TinyNode) {
    this.childNodes = this.childNodes.filter((c) => c !== node);
    node.parentNode = null;
    return node;
  }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, String(value));
  }
  removeAttribute(name: string) {
    this.attributes.delete(name);
  }
  getBoundingClientRect() {
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 };
  }
  querySelector(): null {
    return null;
  }
  querySelectorAll(): [] {
    return [];
  }
  addEventListener() {}
  removeEventListener() {}

  byTestId(id: string): TinyNode | null {
    if (this.attributes.get('data-testid') === id) return this;
    for (const c of this.childNodes) {
      const found = c.byTestId(id);
      if (found) return found;
    }
    return null;
  }
}

/** Puts the document in place (undo it with `vi.unstubAllGlobals()`). `t` is in milliseconds. */
export function tinyDom() {
  const clock = { t: 0 };
  let due: (() => void)[] = [];
  const document: Record<string, unknown> = { nodeType: 9, activeElement: null };
  const make = (type: number, name: string) => new TinyNode(document, type, name);
  Object.assign(document, {
    createElement: (name: string) => make(1, name.toUpperCase()),
    createElementNS: (_: string, name: string) => make(1, name),
    createTextNode: (text: string) => Object.assign(make(3, '#text'), { nodeValue: text }),
    addEventListener() {},
    removeEventListener() {},
    querySelector: () => null,
    querySelectorAll: () => [],
    documentElement: make(1, 'HTML'),
    body: make(1, 'BODY'),
  });
  const ask = (go: () => void) => due.push(go);
  const Observer = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  const window = {
    document,
    innerWidth: 390,
    innerHeight: 844,
    HTMLElement: TinyNode,
    HTMLIFrameElement: class {},
    addEventListener() {},
    removeEventListener() {},
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  };
  for (const [name, value] of Object.entries({
    document,
    window,
    HTMLElement: TinyNode,
    getComputedStyle: window.getComputedStyle,
    matchMedia: window.matchMedia,
    ResizeObserver: Observer,
    MutationObserver: Observer,
    requestAnimationFrame: ask,
    cancelAnimationFrame: (id: number) => void (due[id - 1] = () => {}),
    IS_REACT_ACT_ENVIRONMENT: true,
  }))
    vi.stubGlobal(name, value);
  vi.spyOn(performance, 'now').mockImplementation(() => clock.t);
  return {
    root: make(1, 'DIV'),
    /** Time goes on, and the frames asked for by then are drawn. */
    frame(ms: number) {
      clock.t += ms;
      const now = due;
      due = [];
      for (const go of now) go();
    },
  };
}
