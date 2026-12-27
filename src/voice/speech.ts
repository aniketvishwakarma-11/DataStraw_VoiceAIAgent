import { hasDevanagari, toWords } from '../domain/language.ts'
import type {
  ReplyLanguage,
  VoiceLanguagePreference,
} from '../domain/types.ts'

export type SpeechInputLanguage = VoiceLanguagePreference

export function getSpeechRecognitionLocale(
  language: SpeechInputLanguage,
): 'en-IN' | 'hi-IN' {
  return language === 'Hindi' ? 'hi-IN' : 'en-IN'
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

/** Uses the manager's voice unless it cannot read the script of the reply. */
export function pickVoice<T extends { lang: string }>(
  voices: readonly T[],
  selectedVoice: T | undefined,
  text: string,
  locale: 'en-IN' | 'hi-IN',
): T | null {
  const isHindiVoice = (voice: T) => /^hi\b/i.test(voice.lang.replace('_', '-'))
  if (selectedVoice && (!hasDevanagari(text) || isHindiVoice(selectedVoice))) {
    return selectedVoice
  }
  return locale === 'hi-IN' ? (voices.find(isHindiVoice) ?? null) : null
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

function normalizeSpeechText(text: string): string {
  return toWords(text).join(' ')
}

export function shouldInterruptSpeech(
  recognizedText: string,
  currentSpokenText: string,
  confidence: number,
): boolean {
  const recognized = normalizeSpeechText(recognizedText)
  if (recognized === '' || confidence < 0.6) {
    return false
  }

  const recognizedWords = recognized.split(' ')
  if (recognizedWords.length === 1) {
    return (
      confidence >= 0.8 &&
      [
        'no', 'stop', 'wait', 'hold', 'nahi', 'nahin', 'ruko', 'rukiye',
        'नहीं', 'रुको', 'रुकिए',
      ].includes(recognizedWords[0])
    )
  }

  const spoken = normalizeSpeechText(currentSpokenText)
  const spokenWords = new Set(spoken.split(' '))
  const matchingWords = recognizedWords.filter((word) => spokenWords.has(word))
  const overlap = matchingWords.length / recognizedWords.length

  if (spoken.includes(recognized) || overlap >= 0.7) {
    return false
  }

  return true
}

/**
 * Recognition results arrive a moment after Aria stops, so her last words can
 * still come back through the microphone.
 */
export function isTrailingEcho(
  recognizedText: string,
  lastSpokenText: string,
): boolean {
  const recognized = normalizeSpeechText(recognizedText)
  const spoken = normalizeSpeechText(lastSpokenText)
  if (recognized === '' || spoken === '') {
    return false
  }
  if (` ${spoken}`.endsWith(` ${recognized}`)) {
    return true
  }
  const words = recognized.split(' ')
  const spokenWords = new Set(spoken.split(' '))
  const overlap =
    words.filter((word) => spokenWords.has(word)).length / words.length
  return words.length >= 4 && overlap >= 0.8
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
