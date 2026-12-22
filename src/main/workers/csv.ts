/**
 * The CSV worker thread: reads the file's bytes it was started with into rows
 * and posts them back, then exits. lib/csvWorker.ts starts it.
 */
import { parentPort, workerData } from 'worker_threads';

import { readCsv } from '@/main/lib/csv';

if (!(workerData instanceof Uint8Array)) throw new TypeError('The CSV worker was started without the file bytes');
parentPort?.postMessage(readCsv(workerData));
