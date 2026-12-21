// SPDX-License-Identifier: AGPL-3.0-or-later

// ridrs recording v1 (docs/formats/ridrs-recording-v1.md): file names, the writer, the reader,
// recovery of open recordings and gzip. Runtime-neutral: contracts and Web streams only.
export { gunzip, gzip, isGzip } from './compression.ts';
export {
  dataScreenshotPath,
  FIT_EXTENSION,
  fileNameOf,
  fitPathFor,
  isRidePicturePath,
  OPEN_RECORDING_EXTENSION,
  openRecordingPath,
  RECORDING_EXTENSION,
  RECORDINGS_DIRECTORY,
  recordingName,
  rideScreenshotsOf,
  SCREENSHOT_EXTENSION,
  screenshotPath,
} from './files.ts';
export { type CommittedJournal, committedJournal } from './journal.ts';
export {
  lastRecordTime,
  parseRecording,
  type ReadRecordingOptions,
  type Recording,
  readRecording,
} from './reader.ts';
export { type RecoveredRecording, recoverRecording } from './recovery.ts';
export {
  parseRideName,
  type RideSummary,
  rideName,
  ridePath,
  summaryOfText,
  worldsOfText,
} from './ride-name.ts';
export { buildConfigSnapshot } from './snapshot.ts';
export { RecordingWriter, type SerializedEnvelope, serializeEnvelope } from './writer.ts';

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}
