// SPDX-License-Identifier: AGPL-3.0-or-later
// ridrs Workouts: static site under ridrs.app/workouts (reached through the WORKOUTS Service Binding of ridrs-app).
// Only adds the trailing slash; everything else is a static asset from dist/workouts/.
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/workouts' || url.pathname === '/') return Response.redirect(`${url.origin}/workouts/${url.search}`, 301);
    return env.ASSETS.fetch(request);
  },
};
