/**
 * A minimal Web Audio stand-in for Node tests (#75): enough of AudioContext, its nodes and
 * params to build the engine's graphs and read back levels, positions and filter settings.
 */
export class FakeParam {
  /** Automation calls across every param (a steady frame should schedule none). */
  static calls = 0;
  private held = 0;
  targets: number[] = [];
  constructor(value = 0) {
    this.value = value;
  }
  get value(): number {
    return this.held;
  }
  /** As in a browser: a number that is not finite throws (#310). */
  set value(v: number) {
    FakeParam.check(v);
    this.held = v;
  }
  private static check(...numbers: number[]): void {
    for (const n of numbers)
      if (!Number.isFinite(n)) throw new TypeError('The provided float value is non-finite.');
  }
  setTargetAtTime(v: number): this {
    // Tests read the settled value: apply at once.
    FakeParam.check(v);
    FakeParam.calls++;
    this.targets.push(v);
    this.value = v;
    return this;
  }
  setValueAtTime(v: number): this {
    this.value = v;
    return this;
  }
  /** Where it is on its way to, and when it gets there. */
  ramp: [number, number] | null = null;
  linearRampToValueAtTime(v: number, at: number): this {
    FakeParam.check(v, at);
    this.ramp = [v, at];
    return this;
  }
  cancelScheduledValues(): this {
    this.ramp = null;
    return this;
  }
}

export class FakeNode {
  /** Nodes created so far (a steady frame should create none). */
  static created = 0;
  connections: FakeNode[] = [];
  readonly kind: string;
  constructor(kind: string) {
    FakeNode.created++;
    this.kind = kind;
  }
  connect<T extends FakeNode>(node: T): T {
    this.connections.push(node);
    return node;
  }
  disconnect(): void {
    this.connections = [];
  }
}

export class FakeGain extends FakeNode {
  gain = new FakeParam(1);
  constructor() {
    super('gain');
  }
}

export class FakeFilter extends FakeNode {
  type = 'lowpass';
  frequency = new FakeParam(350);
  Q = new FakeParam(1);
  constructor() {
    super('filter');
  }
}

export class FakePanner extends FakeNode {
  panningModel = 'equalpower';
  distanceModel = 'inverse';
  refDistance = 1;
  maxDistance = 10000;
  rolloffFactor = 1;
  positionX = new FakeParam();
  positionY = new FakeParam();
  positionZ = new FakeParam();
  constructor() {
    super('panner');
  }
}

export class FakeSource extends FakeNode {
  buffer: { duration: number } | null = null;
  loop = false;
  loopStart = 0;
  loopEnd = 0;
  playbackRate = new FakeParam(1);
  started: number[] | null = null;
  stopped = false;
  onended: (() => void) | null = null;
  constructor(ctx: FakeAudioContext) {
    super('source');
    ctx.sources.push(this);
  }
  start(when = 0, offset = 0): void {
    this.started = [when, offset];
  }
  stop(): void {
    this.stopped = true;
  }
  /** Test helper: a one-shot finishes. */
  end(): void {
    this.onended?.();
  }
}

export class FakeListener {
  positionX = new FakeParam();
  positionY = new FakeParam();
  positionZ = new FakeParam();
  forwardX = new FakeParam();
  forwardY = new FakeParam();
  forwardZ = new FakeParam(-1);
  upX = new FakeParam();
  upY = new FakeParam(1);
  upZ = new FakeParam();
}

export class FakeAudioContext {
  state: 'suspended' | 'running' | 'closed' | 'interrupted' = 'suspended';
  currentTime = 0;
  readonly destination = new FakeNode('destination');
  readonly listener = new FakeListener();
  readonly sources: FakeSource[] = [];
  decoded: string[] = [];
  /** Refs (by URL substring) whose decode fails. */
  failDecode: (bytes: ArrayBuffer) => boolean = () => false;
  /** How long a recording is, by its URL (s). */
  lasts: (url: string) => number = () => 30.02;
  private listeners = new Set<() => void>();
  resumeCalls = 0;
  /** Whether `resume()` succeeds (iOS: only inside a gesture; the test decides). */
  allowResume = true;

  createGain() {
    return new FakeGain();
  }
  createWaveShaper() {
    return new FakeNode('shaper');
  }
  createBiquadFilter() {
    return new FakeFilter();
  }
  createPanner() {
    return new FakePanner();
  }
  createBufferSource() {
    return new FakeSource(this);
  }
  createBuffer(_c: number, length: number, rate: number) {
    return { duration: length / rate };
  }
  async decodeAudioData(bytes: ArrayBuffer): Promise<{ duration: number; url: string }> {
    if (this.failDecode(bytes)) throw new Error('decode failed');
    const url = new TextDecoder().decode(bytes);
    this.decoded.push(url);
    return { duration: this.lasts(url), url };
  }
  async resume(): Promise<void> {
    this.resumeCalls++;
    if (this.allowResume) this.setState('running');
  }
  async close(): Promise<void> {
    this.setState('closed');
  }
  setState(state: FakeAudioContext['state']): void {
    this.state = state;
    for (const l of this.listeners) l();
  }
  addEventListener(_t: 'statechange', l: () => void): void {
    this.listeners.add(l);
  }
  removeEventListener(_t: 'statechange', l: () => void): void {
    this.listeners.delete(l);
  }
  /** Sources that are playing (started, not stopped). */
  playing(): FakeSource[] {
    return this.sources.filter((s) => s.started && !s.stopped);
  }
}

/** Bytes whose text is the URL, so tests can see which file was decoded. */
export const fetchUrlBytes = async (url: string): Promise<ArrayBuffer> =>
  new TextEncoder().encode(url).buffer as ArrayBuffer;

/** Let pending promise callbacks (loads, decodes) run. */
export const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
};
