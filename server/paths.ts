import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Root of the Project Tracker application itself. */
export const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** All dashboard-owned state lives here. Nothing outside this folder is ever written by the
 *  dashboard, except an explicit, previewed, user-confirmed Markdown write-back. */
export const DATA_DIR = process.env.TRACKER_DATA_DIR
  ? path.resolve(process.env.TRACKER_DATA_DIR)
  : path.join(APP_DIR, 'data');

export const DIST_DIR = path.join(APP_DIR, 'dist');
