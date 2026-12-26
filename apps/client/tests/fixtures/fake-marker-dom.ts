/** Shared by the marker layer's unit tests. */
/** Just enough DOM for the marker layer (no browser in unit tests). */
export class FakeElement {
  className = '';
  textContent = '';
  innerHTML = '';
  offsetWidth = 0;
  readonly children: FakeElement[] = [];
  readonly dataset: Record<string, string> = {};
  readonly attributes: Record<string, string> = {};
  readonly style: Record<string, string> & { setProperty(k: string, v: string): void } =
    Object.assign(Object.create(null) as Record<string, string>, {
      setProperty(this: Record<string, string>, k: string, v: string) {
        this[k] = v;
      },
    });
  readonly classList = {
    set: new Set<string>(),
    add: (c: string) => void this.classList.set.add(c),
    remove: (c: string) => void this.classList.set.delete(c),
  };
  parent: FakeElement | null = null;
  readonly ownerDocument: FakeDocument;
  constructor(doc: FakeDocument) {
    this.ownerDocument = doc;
  }
  setAttribute(k: string, v: string) {
    this.attributes[k] = v;
  }
  appendChild(c: FakeElement) {
    c.remove();
    c.parent = this;
    this.children.push(c);
    return c;
  }
  append(...cs: FakeElement[]) {
    for (const c of cs) this.appendChild(c);
  }
  prepend(...cs: FakeElement[]) {
    for (const c of [...cs].reverse()) {
      c.remove();
      c.parent = this;
      this.children.unshift(c);
    }
  }
  /** Laid-out width: set by a test, or 0 (not laid out). */
  width = 0;
  getBoundingClientRect() {
    return { width: this.width, height: 0 };
  }
  remove() {
    if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1);
    this.parent = null;
  }
}
export class FakeDocument {
  created = 0;
  defaultView = { innerWidth: 1600, innerHeight: 900 };
  createElement() {
    this.created++;
    return new FakeElement(this);
  }
  createElementNS() {
    return this.createElement();
  }
}
