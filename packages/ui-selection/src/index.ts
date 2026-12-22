// SPDX-License-Identifier: AGPL-3.0-or-later

export { AreaSearch, areaMessages, useAreaSearch } from './area/area.tsx';
export {
  type Course,
  courses,
  type Filters as AreaFilters,
  findTraining,
  type Session,
  session,
} from './area/training.ts';
export {
  durationText,
  searchNames,
  usefulFilters,
  workoutDetails,
  workoutFilters,
} from './catalogue.ts';
/**
 * Shared training search (ADR 0238). The briefing and ride menu additionally use the
 * selection list with a draft and explicit confirmation (ADR 0130, ADR 0147).
 */
export { SelectionIcon } from './icons.tsx';
export { TrainingPreview } from './preview.tsx';
export { type DownloadChoice, RouteDownload, routeDownload } from './route-download.ts';
export { SearchField } from './search.tsx';
export {
  type ItemContent,
  type SelectionFilter,
  type SelectionItem,
  type SelectionMessages,
  SelectionView,
  useNear,
} from './selection.tsx';
export { SELECTION_CSS } from './style.ts';
