import assert from 'node:assert/strict'
import test from 'node:test'
import { isClearYes } from '../src/domain/cancellationConfirmation.ts'
import { isClearlyEnglish, resolveReplyLanguage } from '../src/domain/language.ts'

test('accepts clear agreement in English, Hindi and Hinglish', () => {
  for (const text of [
    'Yes, please cancel it.',
    'yes go ahead',
    'yes I confirm',
    'Yes, cancel ORD-103',
    'okay do it',
    'haan',
    'haan cancel kar do',
    'ji haan',
    'हाँ',
    'हां जी',
    'हाँ, कैंसल कर दो',
    'जी, रद्द कर दीजिए',
  ]) {
    assert.equal(isClearYes(text, 'ORD-103'), true, text)
  }
})

test('rejects refusals, doubts, questions and other orders', () => {
  for (const text of [
    'no',
    "yes, don't cancel it",
    'yes but wait',
    'okay, what is the refund?',
    'yes?',
    'Yes, cancel ORD-101',
    'please',
    'nahi',
    'haan cancel mat karo',
    'ji nahi',
    'नहीं',
    'हाँ, लेकिन रुको',
    'कैंसल मत करो',
    '',
  ]) {
    assert.equal(isClearYes(text, 'ORD-103'), false, text)
  }
})

test('uses the manager language, or the latest clear customer language', () => {
  assert.equal(resolveReplyLanguage('Hindi', ['Where is my order']), 'Hindi')
  assert.equal(resolveReplyLanguage('Auto-detect', ['मेरा ऑर्डर कहाँ है']), 'Hindi')
  assert.equal(
    resolveReplyLanguage('Auto-detect', ['mera order kahan hai', 'ORD-103 1177']),
    'Hinglish',
  )
  assert.equal(
    resolveReplyLanguage('Auto-detect', ['mera order kahan hai', 'where is my order']),
    'English',
  )
  assert.equal(resolveReplyLanguage('Auto-detect', []), 'English')
})

test('spots plain English without claiming Hinglish or bare details', () => {
  for (const text of ['any discount?', 'Where is my order', 'Do you have offers']) {
    assert.equal(isClearlyEnglish(text), true, text)
  }
  for (const text of ['mera order kahan hai', 'order cancel karwana', 'ORD-103 1177', 'डिस्काउंट']) {
    assert.equal(isClearlyEnglish(text), false, text)
  }
})
