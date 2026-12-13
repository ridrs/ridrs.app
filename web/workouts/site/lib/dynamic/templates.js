// SPDX-License-Identifier: AGPL-3.0-or-later
// The built-in templates, compiled (ADR 0174): the files are the app's, in plugins/library-ridrs.
import { compileTemplate, TEMPLATE_FILES } from '../template.js';

export { TEMPLATE_FILES };

/** The compiled templates; a built-in file with a problem stops the site loudly. */
export const TEMPLATES = TEMPLATE_FILES.map((file) => {
  const { template, errors } = compileTemplate(file);
  if (errors.length) throw new Error(`${file.id}: ${errors.map((e) => `${e.path}: ${e.message}`).join('; ')}`);
  return template;
});
