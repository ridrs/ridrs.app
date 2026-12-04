// SPDX-License-Identifier: AGPL-3.0-or-later
// Link check of the documentation (ADR 0146): relative links and heading anchors in Markdown.
import remarkValidateLinks from 'remark-validate-links';

export default {
  plugins: [[remarkValidateLinks, { repository: false }]],
};
