import type { VoiceLanguagePreference } from '../domain/types.ts'

export type SpeechInputLanguage = VoiceLanguagePreference

export function getSpeechRecognitionLocale(
  language: SpeechInputLanguage,
): 'en-IN' | 'hi-IN' {
  return language === 'Hindi' ? 'hi-IN' : 'en-IN'
}

export function getSpeechOutputLocale(
  text: string,
  language: SpeechInputLanguage,
): 'en-IN' | 'hi-IN' {
  if (language === 'Hindi') {
    return 'hi-IN'
  }
  if (language !== 'Auto-detect') {
    return 'en-IN'
  }
  return /[\u0900-\u097f]/u.test(text) ? 'hi-IN' : 'en-IN'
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
  return text.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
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
      ['no', 'stop', 'wait', 'hold'].includes(recognizedWords[0])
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
