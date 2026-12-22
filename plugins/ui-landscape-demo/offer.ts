// SPDX-License-Identifier: AGPL-3.0-or-later

import type { RouteOffer } from '@ridrs/contracts';
import {
  type CourseSegment,
  DEMO_COURSE,
  gradientAt,
  TRAINER_TEST_COURSE,
  TRAINER_TEST_ROUTE,
} from './client/landscape-model.ts';

/** The landscape of both courses: the trainer test course is a route of it. */
const LANDSCAPE = 'ui-landscape-demo/landscape';

/** Samples of the course's small profile: every 250 m up to where it stays flat for ever. */
const SPARKLINE_SPACING = 250;

/** The elevation (m above the start) at `distance`: the gradients integrated along the course. */
function elevationAt(course: readonly CourseSegment[], distance: number): number {
  let elevation = 0;
  for (const [i, segment] of course.entries()) {
    const end = Math.min(distance, course[i + 1]?.from ?? Number.POSITIVE_INFINITY);
    if (end <= segment.from) {
      break;
    }
    elevation += (end - segment.from) * gradientAt(course, segment.from);
  }
  return elevation;
}

/** A course as the ride page lists it: its profile up to the last change of gradient. */
function courseOffer(
  course: readonly CourseSegment[],
  { id, title, route }: { readonly id: string; readonly title: string; readonly route?: string },
): RouteOffer {
  const length = course.at(-1)?.from ?? 0;
  const sparkline: number[] = [];
  for (let distance = 0; distance <= length; distance += SPARKLINE_SPACING) {
    sparkline.push(Math.round(elevationAt(course, distance) * 10) / 10);
  }
  const ascent = sparkline
    .slice(1)
    .reduce((sum, elevation, i) => sum + Math.max(0, elevation - (sparkline[i] ?? 0)), 0);
  return {
    id,
    kind: 'world',
    title,
    distance: length,
    ascent,
    sparkline,
    tags: {},
    availability: { state: 'ready' },
    world: { landscape: LANDSCAPE, ...(route === undefined ? {} : { route }) },
  };
}

/** The demo course as the ride page lists it. */
export function demoCourseOffer(course: readonly CourseSegment[] = DEMO_COURSE): RouteOffer {
  return courseOffer(course, {
    id: 'ui-landscape-demo/demo-course',
    title: 'Demo course',
  });
}

/** The trainer test course (ADR 0135, ADR 0136) as the ride page lists it. */
export function trainerTestCourseOffer(): RouteOffer {
  return courseOffer(TRAINER_TEST_COURSE, {
    id: 'ui-landscape-demo/trainer-test-course',
    title: 'Trainer test course',
    route: TRAINER_TEST_ROUTE,
  });
}
