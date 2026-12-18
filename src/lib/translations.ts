// Translation / recitation editions served by the AlQuran Cloud API
// (https://alquran.cloud/api). These are free, public, no-key edition
// identifiers — swapped in from the old Quran.com numeric resource IDs.

export interface TranslationOption {
  id: string; // AlQuran Cloud edition identifier, e.g. "en.sahih"
  name: string;
}

export const TRANSLATION_OPTIONS: TranslationOption[] = [
  { id: 'en.sahih', name: 'English — Saheeh International' },
  { id: 'en.pickthall', name: 'English — Pickthall' },
  { id: 'en.yusufali', name: 'English — Yusuf Ali' },
  { id: 'en.asad', name: 'English — Muhammad Asad' },
  { id: 'fr.hamidullah', name: 'French — Hamidullah' },
  { id: 'de.aburida', name: 'German — Abu Rida' },
  { id: 'ur.jalandhry', name: 'Urdu — Jalandhry' },
  { id: 'hi.hindi', name: 'Hindi — Farooq Khan & Nadwi' },
  { id: 'ar.muyassar', name: 'Arabic — Tafsir al-Muyassar' },
  { id: 'fa.makarem', name: 'Persian — Makarem Shirazi' },
  { id: 'bn.bengali', name: 'Bengali — Muhiuddin Khan' },
  { id: 'es.cortes', name: 'Spanish — Cortés' },
  { id: 'id.indonesian', name: 'Indonesian — Bahasa' },
  { id: 'ru.kuliev', name: 'Russian — Kuliev' },
  { id: 'tr.diyanet', name: 'Turkish — Diyanet' },
];

/** Default English translation shown until the user changes it. */
export const DEFAULT_TRANSLATION_ID = 'en.sahih';

/** Fixed editions used for Arabic text and the pronunciation guide. */
export const ARABIC_EDITION = 'quran-uthmani';
export const TRANSLITERATION_EDITION = 'en.transliteration';
