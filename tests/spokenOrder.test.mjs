import assert from 'node:assert/strict'
import test from 'node:test'
import { isClearYes } from '../src/domain/cancellationConfirmation.ts'
import { findOrderDetails, findOrderId } from '../src/domain/spokenOrder.ts'

test('understands the ways an order ID is spoken', () => {
  for (const text of [
    'ORD-103',
    'my order 103 arrived broken',
    'order number is 103',
    'O R D one zero three',
    'order ek sau teen',
    'ऑर्डर आईडी है 103',
    'ऑर्डर आईडी १०३',
    'ओआरडी 103',
    'order 103 1177',
  ]) {
    assert.equal(findOrderId(text), 'ORD-103', text)
  }
  for (const text of ['orders above 499', 'order 499 rupees', 'my digits are 1177', '103']) {
    assert.equal(findOrderId(text), undefined, text)
  }
})

test('collects the order ID and phone digits across turns', () => {
  const user = (text) => ({ role: 'user', text })
  const aria = (text) => ({ role: 'assistant', text })
  assert.deepEqual(
    findOrderDetails([user('मेरा ऑर्डर'), aria('अपना ऑर्डर आईडी बताइए'), user('103'), aria('अंक?'), user('one one double seven')]),
    { orderId: 'ORD-103', phoneLastFour: '1177' },
  )
  assert.deepEqual(findOrderDetails([user('order 103, 1177')]), {
    orderId: 'ORD-103',
    phoneLastFour: '1177',
  })
  for (const text of ['ORD-103,1177', 'order 103, digits 1177, thanks', 'order 1 0 3 and 1 1 7 7']) {
    assert.equal(findOrderDetails([user(text)]).phoneLastFour, '1177', text)
  }
  assert.deepEqual(findOrderDetails([user('order of 2,500 rupees')]), {})
  assert.deepEqual(findOrderDetails([aria('ORD-103 1177')]), {})
})

test('accepts a natural yes and refuses any doubt', () => {
  for (const text of [
    'haan cancel karo',
    'हाँ कैंसिल करो',
    'हाँ कर दो',
    'yes cancel order 103',
    'yes one zero three',
    'yes I want to cancel it',
    'yes I am sure',
    'yes you can cancel it',
    'haan bhai cancel kar do',
    'ji haan',
    'yes thank you',
    'go ahead',
  ]) {
    assert.equal(isClearYes(text, 'ORD-103'), true, text)
  }
  for (const text of [
    'yes but wait',
    'haan cancel mat karo',
    'हाँ लेकिन कैंसिल मत करो',
    "yes don't cancel it",
    'yes cancel order 101',
    'ok tell me the shipping fee',
    'yes what is the cancellation policy',
    'cancel?',
    'no',
    'yes wait',
    'cancel',
  ]) {
    assert.equal(isClearYes(text, 'ORD-103'), false, text)
  }
})
