import assert from 'node:assert/strict'
import test from 'node:test'
import {
  getSpeechRecognitionErrorMessage,
  getSpeechRecognitionConstructor,
  getSpeechRecognitionLocale,
  getSpeechOutputLocale,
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
  assert.equal(getSpeechOutputLocale('नमस्ते', 'Auto-detect'), 'hi-IN')
  assert.equal(getSpeechOutputLocale('Hello there', 'Auto-detect'), 'en-IN')
  assert.equal(getSpeechOutputLocale('Hello there', 'Hindi'), 'hi-IN')
  assert.equal(getSpeechOutputLocale('नमस्ते', 'English'), 'en-IN')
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
