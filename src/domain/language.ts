import type { ReplyLanguage, VoiceLanguagePreference } from './types.ts'

const DEVANAGARI = /[\u0900-\u097f]/u

// Romanised Hindi words that are not also common English words.
const HINGLISH_WORDS = new Set([
  'aap', 'aapka', 'aaya', 'aayi', 'abhi', 'bata', 'batao', 'bataiye',
  'bhai', 'chahiye', 'gaya', 'gayi', 'hai', 'hain', 'haan', 'hoga', 'hua',
  'hui', 'kab', 'kahan', 'kaise', 'kar', 'karna', 'karni', 'karo', 'karu',
  'kardo', 'kitna', 'kitne', 'kya', 'kyun', 'mera', 'mere', 'meri', 'mila',
  'mujhe', 'nahi', 'nahin', 'raha', 'rahi', 'sakta', 'sakte', 'sakti',
  'theek', 'thik', 'toota', 'tuta', 'wapas',
])

export function hasDevanagari(text: string): boolean {
  return DEVANAGARI.test(text)
}

/** Splits text into lowercase words, keeping Hindi vowel signs attached. */
export function toWords(text: string): string[] {
  return text
    .normalize('NFC')
    .toLocaleLowerCase('en-IN')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
}

/** Returns null when the text says nothing about language, e.g. "ORD-103 1177". */
function detectTextLanguage(text: string): ReplyLanguage | null {
  if (hasDevanagari(text)) {
    return 'Hindi'
  }
  const words = toWords(text).filter((word) => /^[a-z]+$/.test(word))
  if (words.some((word) => HINGLISH_WORDS.has(word))) {
    return 'Hinglish'
  }
  return words.filter((word) => word !== 'ord').length >= 2 ? 'English' : null
}

const ENGLISH_WORDS = new Set([
  'a', 'an', 'any', 'are', 'can', 'could', 'did', 'do', 'does', 'have', 'how',
  'i', 'is', 'it', 'my', 'of', 'the', 'there', 'what', 'when', 'where',
  'which', 'why', 'will', 'with', 'would', 'you', 'your',
])

/** True only for plain English; "mera order cancel" and "ORD-103" are not. */
export function isClearlyEnglish(text: string): boolean {
  return (
    detectTextLanguage(text) === 'English' &&
    toWords(text).some((word) => ENGLISH_WORDS.has(word))
  )
}

/** The manager's fixed choice wins; otherwise use the latest clear customer turn. */
export function resolveReplyLanguage(
  preference: VoiceLanguagePreference | 'Unknown',
  customerTexts: readonly string[],
): ReplyLanguage {
  if (preference !== 'Auto-detect' && preference !== 'Unknown') {
    return preference
  }
  for (const text of [...customerTexts].reverse()) {
    const language = detectTextLanguage(text)
    if (language) {
      return language
    }
  }
  return 'English'
}
