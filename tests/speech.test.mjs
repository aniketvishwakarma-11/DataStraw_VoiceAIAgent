import assert from 'node:assert/strict'
import test from 'node:test'
import {
  getNextRecognitionLocale,
  getSpeechRecognitionErrorMessage,
  getSpeechRecognitionConstructor,
  getSpeechRecognitionLocale,
  getSpeechOutputLocale,
  isTrailingEcho,
  pickVoice,
  shouldInterruptSpeech,
} from '../src/voice/speech.ts'

test('gives recovery steps for denied microphone permission and ignores normal stop errors', () => {
  assert.match(
    getSpeechRecognitionErrorMessage('not-allowed'),
    /Allow microphone permission/,
  )
  assert.match(
    getSpeechRecognitionErrorMessage('audio-capture'),
    /continue with text chat/,
  )
  assert.equal(getSpeechRecognitionErrorMessage('no-speech'), null)
  assert.equal(getSpeechRecognitionErrorMessage('aborted'), null)
})

test('resolves standard and WebKit-prefixed browser recognition constructors', () => {
  class StandardRecognition {}
  class WebKitRecognition {}

  assert.equal(
    getSpeechRecognitionConstructor({
      SpeechRecognition: StandardRecognition,
      webkitSpeechRecognition: WebKitRecognition,
    }),
    StandardRecognition,
  )
  assert.equal(
    getSpeechRecognitionConstructor({
      webkitSpeechRecognition: WebKitRecognition,
    }),
    WebKitRecognition,
  )
  assert.equal(getSpeechRecognitionConstructor({}), null)
})

test('maps Auto-detect, English, and Hinglish recognition to English (India)', () => {
  assert.equal(getSpeechRecognitionLocale('Auto-detect'), 'en-IN')
  assert.equal(getSpeechRecognitionLocale('English'), 'en-IN')
  assert.equal(getSpeechRecognitionLocale('Hinglish'), 'en-IN')
})

test('maps Hindi recognition and spoken output language preferences', () => {
  assert.equal(getSpeechRecognitionLocale('Hindi'), 'hi-IN')
  assert.equal(getSpeechOutputLocale('नमस्ते', 'Hindi'), 'hi-IN')
  assert.equal(getSpeechOutputLocale('Hello there', 'English'), 'en-IN')
  assert.equal(getSpeechOutputLocale('Namaste, kaise hain', 'Hinglish'), 'hi-IN')
  assert.equal(getSpeechOutputLocale('नमस्ते', 'English'), 'hi-IN')
})

test('ignores low-confidence and one-word recognition noise while Aria speaks', () => {
  assert.equal(shouldInterruptSpeech('please help me', 'I can help with that', 0.4), false)
  assert.equal(shouldInterruptSpeech('maybe', 'I can help with that', 0.95), false)
  assert.equal(shouldInterruptSpeech('stop', 'I can help with that', 0.9), true)
})

test('ignores likely speech echo but accepts a distinct final customer utterance', () => {
  assert.equal(
    shouldInterruptSpeech(
      'I can help with that order',
      'I can help with that order. What is your order number?',
      0.95,
    ),
    false,
  )
  assert.equal(
    shouldInterruptSpeech(
      'No, please wait I have another question',
      'Your order is currently processing and should arrive soon.',
      0.88,
    ),
    true,
  )
})

test('Auto-detect follows the customer language, a fixed language does not move', () => {
  assert.equal(getNextRecognitionLocale('Auto-detect', 'English'), 'en-IN')
  assert.equal(getNextRecognitionLocale('Auto-detect', 'Hindi'), 'hi-IN')
  assert.equal(getNextRecognitionLocale('Auto-detect', 'Hinglish'), 'hi-IN')
  assert.equal(getNextRecognitionLocale('Hindi', 'English'), 'hi-IN')
  assert.equal(getNextRecognitionLocale('English', 'Hindi'), 'en-IN')
})

test('keeps the chosen voice unless it cannot read Hindi script', () => {
  const english = { lang: 'en-US' }
  const hindi = { lang: 'hi_IN' }
  const voices = [english, hindi]

  assert.equal(pickVoice(voices, english, 'Hello', 'en-IN'), english)
  assert.equal(pickVoice(voices, english, 'नमस्ते', 'hi-IN'), hindi)
  assert.equal(pickVoice(voices, undefined, 'Namaste', 'hi-IN'), hindi)
  assert.equal(pickVoice([english], undefined, 'नमस्ते', 'hi-IN'), null)
})

test('drops the tail of Aria\'s own speech but keeps a real answer', () => {
  const spoken = 'Please tell me the order ID and the last four phone digits.'
  assert.equal(isTrailingEcho('last four phone digits', spoken), true)
  assert.equal(isTrailingEcho('order ID and last four digits', spoken), true)
  assert.equal(isTrailingEcho('ORD-103 1177', spoken), false)
  assert.equal(isTrailingEcho('क्या आप लाइन पर हैं', 'क्या आप लाइन पर हैं?'), true)
})

test('single Hindi stop words can interrupt Aria', () => {
  assert.equal(shouldInterruptSpeech('रुको', 'आपका ऑर्डर', 0.9), true)
  assert.equal(shouldInterruptSpeech('ruko', 'Your order', 0.9), true)
})
