import {
  isCancellationQuestion,
  isClearYes,
} from '../domain/cancellationConfirmation.ts'
import { hasDevanagari, toWords } from '../domain/language.ts'
import type {
  ReplyLanguage,
  VoiceLanguagePreference,
} from '../domain/types.ts'
import { getNewWords } from './echo.ts'

export type SpeechInputLanguage = VoiceLanguagePreference

export function getSpeechRecognitionLocale(
  language: SpeechInputLanguage,
): 'en-IN' | 'hi-IN' {
  // Hindi recognition also understands the English words used in Hinglish.
  return language === 'Hindi' || language === 'Hinglish' ? 'hi-IN' : 'en-IN'
}

/**
 * Browser recognition handles one locale at a time. On Auto-detect a call
 * starts in English (India), then follows the language the customer uses.
 */
export function getNextRecognitionLocale(
  preference: SpeechInputLanguage,
  customerLanguage: ReplyLanguage,
): 'en-IN' | 'hi-IN' {
  if (preference !== 'Auto-detect') {
    return getSpeechRecognitionLocale(preference)
  }
  return customerLanguage === 'English' ? 'en-IN' : 'hi-IN'
}

/** Hindi voices also read romanised Hinglish more naturally. */
export function getSpeechOutputLocale(
  text: string,
  language: ReplyLanguage,
): 'en-IN' | 'hi-IN' {
  return language !== 'English' || hasDevanagari(text) ? 'hi-IN' : 'en-IN'
}

type VoiceLike = { name: string; lang: string }

// Browsers do not report a voice's gender, so known names are listed here.
const FEMALE_VOICE =
  /female|neerja|heera|kalpana|swara|aditi|raveena|veena|lekha|zira|aria|jenny|samantha|susan|hazel|google (?:us english|हिन्दी)/i
const MALE_VOICE =
  /\bmale|ravi|hemant|madhur|prabhat|david|mark|george|james|guy|rishi|daniel/i
const NATURAL_VOICE = /natural|neural|online|google|premium|enhanced/i

function isHindiVoice(voice: VoiceLike): boolean {
  return /^hi\b/i.test(voice.lang.replace('_', '-'))
}

function scoreVoice(voice: VoiceLike): number {
  return (
    (/^(?:en|hi)[-_]IN$/i.test(voice.lang) ? 2 : 0) +
    (NATURAL_VOICE.test(voice.name) ? 3 : 0) +
    (FEMALE_VOICE.test(voice.name) ? 4 : MALE_VOICE.test(voice.name) ? -4 : 0)
  )
}

/** Best voices for Aria first: Indian, natural and female; others last. */
export function sortVoices<T extends VoiceLike>(voices: readonly T[]): T[] {
  const rank = (voice: T) =>
    scoreVoice(voice) + (/^(?:en|hi)\b/i.test(voice.lang) ? 100 : 0)
  return [...voices].sort((left, right) => rank(right) - rank(left))
}

export function hasHindiVoice(voices: readonly VoiceLike[]): boolean {
  return voices.some(isHindiVoice)
}

/** Uses the manager's voice unless it cannot read the script of the reply. */
export function pickVoice<T extends VoiceLike>(
  voices: readonly T[],
  selectedVoice: T | undefined,
  text: string,
  locale: 'en-IN' | 'hi-IN',
): T | null {
  if (selectedVoice && (!hasDevanagari(text) || isHindiVoice(selectedVoice))) {
    return selectedVoice
  }
  const sorted = sortVoices(voices)
  const hindiVoice = sorted.find(isHindiVoice)
  if (locale === 'hi-IN' && (hindiVoice || hasDevanagari(text))) {
    return hindiVoice ?? null
  }
  return sorted.find((voice) => /^en\b/i.test(voice.lang)) ?? null
}

/** Generous upper bound, used only if the browser never reports the end. */
export function getSpeechTimeoutMs(text: string, speed: number): number {
  return 8_000 + (text.length * 150) / speed
}

export function getSpeechRecognitionErrorMessage(
  error: string,
): string | null {
  if (error === 'no-speech' || error === 'aborted') {
    return null
  }

  const errorMessages: Record<string, string> = {
    'not-allowed':
      'Microphone access was denied. Allow microphone permission in your browser and start the call again.',
    'service-not-allowed':
      'The browser speech service is blocked. Check browser permissions or continue with text chat.',
    'audio-capture':
      'No microphone was found. Connect a microphone or continue with text chat.',
    network:
      'The browser speech service could not connect. Check your connection and try again.',
  }

  return (
    errorMessages[error] ??
    'Speech recognition failed. Check microphone permissions or continue with text chat.'
  )
}

const STOP_WORDS = new Set(
  toWords(
    'no stop wait hold cancel hello nahi nahin ruko rukiye नहीं रुको रुकिए कैंसल कैंसिल हेलो हैलो',
  ),
)

/** "Haan" said before Aria has finished asking is not yet an answer. */
function isTooEarlyToConfirm(heardText: string, spokenText: string): boolean {
  return (
    isCancellationQuestion(spokenText) &&
    isClearYes(heardText) &&
    !/cancel|कैंसल|कैंसिल|रद्द/iu.test(heardText)
  )
}

/** Decides from words still being recognised, so Aria stops mid-sentence. */
export function shouldPauseForInterim(
  heardText: string,
  spokenText: string,
): boolean {
  const newWords = getNewWords(heardText, spokenText)
  if (newWords.length === 0 || isTooEarlyToConfirm(heardText, spokenText)) {
    return false
  }
  return newWords.length === 1
    ? toWords(heardText).length === 1 && STOP_WORDS.has(newWords[0])
    : newWords.length / toWords(heardText).length >= 0.5
}

export function shouldInterruptSpeech(
  recognizedText: string,
  currentSpokenText: string,
  confidence: number,
): boolean {
  const words = toWords(recognizedText)
  if (
    words.length === 0 ||
    confidence < 0.6 ||
    isTooEarlyToConfirm(recognizedText, currentSpokenText)
  ) {
    return false
  }

  const newWords = getNewWords(recognizedText, currentSpokenText)
  if (words.length === 1) {
    // A lone "yes" is an answer only if Aria is asking something.
    const isAnswer =
      isClearYes(recognizedText) && /[?？]\s*$/u.test(currentSpokenText)
    return (
      confidence >= 0.7 &&
      newWords.length === 1 &&
      (STOP_WORDS.has(words[0]) || isAnswer)
    )
  }
  return newWords.length / words.length > 0.3
}

/** True when the agreeing word itself is the customer's, not Aria's echo. */
export function isCustomersYes(heardText: string, spokenText: string): boolean {
  return (
    isClearYes(heardText) &&
    getNewWords(heardText, spokenText).some((word) => isClearYes(word))
  )
}

export interface SpeechRecognitionAlternativeLike {
  transcript: string
  confidence: number
}

export interface SpeechRecognitionResultLike
  extends ArrayLike<SpeechRecognitionAlternativeLike> {
  isFinal: boolean
}

export interface SpeechRecognitionEventLike extends Event {
  resultIndex: number
  results: ArrayLike<SpeechRecognitionResultLike>
}

export interface SpeechRecognitionErrorEventLike extends Event {
  error: string
}

export interface SpeechRecognitionLike {
  continuous: boolean
  interimResults: boolean
  lang: string
  maxAlternatives: number
  onstart: ((event: Event) => void) | null
  onresult: ((event: SpeechRecognitionEventLike) => void) | null
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null
  onend: ((event: Event) => void) | null
  start(): void
  stop(): void
}

export interface SpeechRecognitionConstructor {
  new (): SpeechRecognitionLike
}

export function getSpeechRecognitionConstructor(
  browserWindow: Window,
): SpeechRecognitionConstructor | null {
  const speechWindow = browserWindow as Window & {
    SpeechRecognition?: SpeechRecognitionConstructor
    webkitSpeechRecognition?: SpeechRecognitionConstructor
  }

  return (
    speechWindow.SpeechRecognition ??
    speechWindow.webkitSpeechRecognition ??
    null
  )
}
