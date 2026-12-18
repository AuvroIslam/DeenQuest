// Registry of the extra UI languages. Each file (hi, ur, id, ar, fa) exports
// STRINGS (every key of the English dictionary), PRAYERS and UNITS; i18n.ts
// looks languages up here and falls back to English for anything missing.
// The files are machine-translated and need a native speaker's review.

import type { AlarmTarget } from '../../services/prayer-api';
import type { StringKey } from '../i18n';
import * as ar from './ar';
import * as fa from './fa';
import * as hi from './hi';
import * as id from './id';
import * as ur from './ur';

export interface LocalePack {
  strings: Record<StringKey, string>;
  prayers: Record<AlarmTarget, string>;
  units: [hours: string, minutes: string];
}

const pack = (m: { STRINGS: LocalePack['strings']; PRAYERS: LocalePack['prayers']; UNITS: LocalePack['units'] }): LocalePack => ({
  strings: m.STRINGS,
  prayers: m.PRAYERS,
  units: m.UNITS,
});

export const LOCALE_PACKS: Partial<Record<'hi' | 'ur' | 'id' | 'ar' | 'fa', LocalePack>> = {
  hi: pack(hi),
  ur: pack(ur),
  id: pack(id),
  ar: pack(ar),
  fa: pack(fa),
};
