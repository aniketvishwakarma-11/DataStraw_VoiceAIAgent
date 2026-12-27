import assert from 'node:assert/strict'
import test from 'node:test'
import { SAMPLE_ORDERS } from '../src/data/sampleOrders.ts'
import { isClearYes } from '../src/domain/cancellationConfirmation.ts'
import { confirmCancellationReply } from '../src/domain/replies.ts'
import {
  getNextRecognitionLocale,
  getSpeechRecognitionErrorMessage,
  getSpeechRecognitionConstructor,
  getSpeechRecognitionLocale,
  getSpeechOutputLocale,
  isCustomersYes,
  pickVoice,
  shouldInterruptSpeech,
  shouldPauseForInterim,
  sortVoices,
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

test('listens in English for Auto-detect and English, in Hindi for Hinglish', () => {
  assert.equal(getSpeechRecognitionLocale('Auto-detect'), 'en-IN')
  assert.equal(getSpeechRecognitionLocale('English'), 'en-IN')
  assert.equal(getSpeechRecognitionLocale('Hinglish'), 'hi-IN')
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

test('single Hindi stop words can interrupt Aria', () => {
  assert.equal(shouldInterruptSpeech('रुको', 'आपका ऑर्डर', 0.9), true)
  assert.equal(shouldInterruptSpeech('ruko', 'Your order', 0.9), true)
})

const order = SAMPLE_ORDERS.find(({ id }) => id === 'ORD-103')
const questions = ['English', 'Hindi', 'Hinglish'].flatMap((language) =>
  ['Friendly', 'Formal', 'Empathetic'].flatMap((tone) =>
    ['Short', 'Detailed'].map((replyLength) =>
      confirmCancellationReply(order, { language, tone, replyLength }),
    ),
  ),
)

test('no part of a cancellation question can confirm it as an echo', () => {
  for (const question of questions) {
    const words = question.replaceAll('?', '').split(' ')
    for (let start = 0; start < words.length; start += 1) {
      for (let end = start + 1; end <= words.length; end += 1) {
        const echo = words.slice(start, end).join(' ')
        assert.equal(isClearYes(echo, 'ORD-103'), false, echo)
      }
    }
  }
  assert.equal(isCustomersYes('confirm', 'Please say yes to confirm.'), false)
  assert.equal(isCustomersYes('yes', questions[0]), true)
  assert.equal(isCustomersYes('हाँ', questions[0]), true)
})

test('stops for a customer talking over her, not for echo or noise', () => {
  const spoken = 'Your order is currently processing and should arrive soon.'
  assert.equal(shouldPauseForInterim('no wait I meant', spoken), true)
  assert.equal(shouldPauseForInterim('wait', spoken), true)
  assert.equal(shouldPauseForInterim('mera order cancel', spoken), true)
  assert.equal(shouldPauseForInterim('currently processing', spoken), false)
  assert.equal(shouldPauseForInterim('hmm', spoken), false)
  assert.equal(shouldPauseForInterim('', spoken), false)
})

test('takes a one-word answer to a question but not an early yes to cancelling', () => {
  assert.equal(shouldInterruptSpeech('yes', 'Is the box still sealed?', 0.9), true)
  assert.equal(shouldInterruptSpeech('yes', 'Shipping is free.', 0.9), false)
  assert.equal(shouldInterruptSpeech('cancel', 'Shipping is free.', 0.9), true)
  for (const question of questions) {
    assert.equal(shouldInterruptSpeech('haan', question, 0.95), false)
    assert.equal(shouldPauseForInterim('haan ji', question), false)
  }
})

test('chooses a natural female voice for Aria by default', () => {
  const voice = (name, lang) => ({ name, lang })
  const david = voice('Microsoft David', 'en-US')
  const ravi = voice('Microsoft Ravi', 'en-IN')
  const heera = voice('Microsoft Heera', 'en-IN')
  const google = voice('Google UK English Female', 'en-GB')
  const german = voice('Google Deutsch', 'de-DE')

  assert.equal(pickVoice([david, ravi, heera], undefined, 'Hi', 'en-IN'), heera)
  assert.equal(pickVoice([david, heera, google], undefined, 'Hi', 'en-IN'), google)
  assert.equal(pickVoice([david, heera], undefined, 'Namaste ji', 'hi-IN'), heera)
  assert.equal(pickVoice([david, heera], david, 'Hi', 'en-IN'), david)
  assert.equal(sortVoices([german, david, heera]).at(-1), german)
})
