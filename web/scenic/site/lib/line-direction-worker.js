// SPDX-License-Identifier: AGPL-3.0-or-later
// Runs arrowRuns (line-direction.js) off the main thread: over all lines of lines.json it takes about a second.
import { arrowRuns } from './line-direction.js';

self.onmessage = ({ data }) => self.postMessage(arrowRuns(data));
