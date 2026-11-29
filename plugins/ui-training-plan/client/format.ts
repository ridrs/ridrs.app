// SPDX-License-Identifier: AGPL-3.0-or-later

import type { TrainingAccount } from '@ridrs/contracts';
import type { Messages } from './i18n/index.ts';

/** Why the account is not connected, in the rider's language; none while it is. */
export function accountMessage(account: TrainingAccount, text: Messages): string | undefined {
  return account.reason === undefined ? undefined : text.accountReasons[account.reason];
}
