/**
 * The worldgen worker thread (#149): generates room worlds so the thread that ticks every room
 * never stalls on it. One request at a time; the reply transfers the world's typed arrays.
 */
import { parentPort, threadId } from 'node:worker_threads';
import { roomWorld, worldgenContent } from '../world';
import { transferablesOf, type WorkerReply, type WorkerRequest } from './messages';

if (!parentPort) throw new Error('worldgen worker: must run in a worker thread');
const port = parentPort;

// Validate the content now, so the first room does not pay for it.
worldgenContent();
port.postMessage({ type: 'READY', threadId } satisfies WorkerReply);

port.on('message', (request: WorkerRequest) => {
  try {
    const world = roomWorld(request.seed, request.options);
    const reply: WorkerReply = { type: 'WORLD', id: request.id, world, threadId };
    port.postMessage(reply, transferablesOf(world));
  } catch (error) {
    const message = error instanceof Error ? (error.stack ?? error.message) : String(error);
    port.postMessage({ type: 'FAILED', id: request.id, message } satisfies WorkerReply);
  }
});
