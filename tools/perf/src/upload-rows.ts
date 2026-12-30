/**
 * The benchmark path's upload rows (#412, #439, #444), for one run of the path.
 *
 * The path is flown twice (#444 follow-up). First as the software renderer it runs on (SwiftShader):
 * the game skips its shader warm-up there, so whatever the warm-up would have handed over up front
 * arrives in the frames that first see it. Then with a phone's GPU name, which takes the path every
 * phone takes: the warm-up runs. Both runs gate against the same budgets. The software rows keep
 * their ids (and so their recorded debt); the phone rows have ids of their own.
 */
import { GLOBAL_BUDGETS } from '../../../apps/client/src/engine/perf/budgets';
import type { BenchResult } from '../../../apps/client/src/engine/perf/bench-results';
import type { Measurement } from './budget-check';

export interface UploadRun {
  /** Id prefix: `path` for the software run, `pathPhone` for the phone's. */
  id: 'path' | 'pathPhone';
  /** Appended to every label ('' for the software run). */
  suffix: string;
}

export const SOFTWARE_RUN: UploadRun = { id: 'path', suffix: '' };
export const PHONE_RUN: UploadRun = { id: 'pathPhone', suffix: " (phone's GPU name: warm-up on)" };

export function uploadRows(path: BenchResult | null, run: UploadRun): Measurement[] {
  const out: Measurement[] = [];
  const limit = GLOBAL_BUDGETS.pathUploads;
  // Uploads on the path (#412), per frame: most of them recur every frame, so totals would grow
  // with the frame rate.
  const uploads = path?.uploads;
  if (uploads) {
    const over = `over ${uploads.frames} frames of the flight`;
    out.push(
      {
        id: `${run.id}.uploads.callsMean`,
        label: `Path uploads: calls per frame, mean ${over}${run.suffix}`,
        value: uploads.calls.mean,
        budget: limit.callsMean,
        unit: 'count',
      },
      {
        id: `${run.id}.uploads.callsWorst`,
        label: `Path uploads: calls in the worst frame${run.suffix}`,
        value: uploads.calls.worst,
        budget: limit.callsWorst,
        unit: 'count',
      },
      {
        id: `${run.id}.uploads.bytesMean`,
        label: `Path uploads: bytes per frame, mean ${over}${run.suffix}`,
        value: uploads.bytes.mean,
        budget: limit.bytesMean,
        unit: 'bytes',
      },
      {
        id: `${run.id}.uploads.bytesWorst`,
        label: `Path uploads: bytes in the worst frame${run.suffix}`,
        value: uploads.bytes.worst,
        budget: limit.bytesWorst,
        unit: 'bytes',
      },
    );
  }
  // The circle round the camp: every step comes on much that is new, so its mean says little beside
  // the flight's, but a frame there may upload no more than any other.
  const atCamp = path?.uploadsAtCamp;
  if (atCamp) {
    out.push(
      {
        id: `${run.id}.uploadsAtCamp.callsWorst`,
        label: `Uploads round the camp: calls in the worst of ${atCamp.frames} frames${run.suffix}`,
        value: atCamp.calls.worst,
        budget: limit.callsWorst,
        unit: 'count',
      },
      {
        id: `${run.id}.uploadsAtCamp.bytesWorst`,
        label: `Uploads round the camp: bytes in the worst of ${atCamp.frames} frames${run.suffix}`,
        value: atCamp.bytes.worst,
        budget: limit.bytesWorst,
        unit: 'bytes',
      },
    );
  }
  return out;
}
