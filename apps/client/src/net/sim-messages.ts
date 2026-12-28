/**
 * The speed test's hold on the sim worker's messages (#412): the main thread's time spent taking
 * them in (outside any frame, so the frame's own timing misses it), and a switch that drops the
 * state messages unread while the worker keeps ticking.
 */
export const simMessages = { drop: false, busyMs: 0 };
