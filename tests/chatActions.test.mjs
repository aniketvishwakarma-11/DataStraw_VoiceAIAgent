import assert from 'node:assert/strict'
import test from 'node:test'
import {
  executeChatAction,
  replyToAgentMessage,
} from '../src/domain/chatActions.ts'
import { SAMPLE_ORDERS } from '../src/data/sampleOrders.ts'

function freshOrders() {
  return SAMPLE_ORDERS.map((order) => ({ ...order }))
}

test('displays ordinary agent replies without running a tool', () => {
  const result = replyToAgentMessage(
    {
      reply: 'Orders over Rs. 499 ship free.',
      intent: 'SHIPPING',
      language: 'English',
      sentiment: 'NEUTRAL',
      answered: true,
      action: null,
    },
    freshOrders(),
  )

  assert.equal(result.assistantText, 'Orders over Rs. 499 ship free.')
  assert.equal(result.ordersChanged, false)
  assert.equal(result.handoff, null)
  assert.deepEqual(result.callMetadata, {
    intent: 'SHIPPING',
    toolUsed: null,
    customerVerified: false,
    resolved: true,
    language: 'English',
    sentiment: 'NEUTRAL',
  })
})

test('does not mark a follow-up question as resolved without verified details', () => {
  const result = replyToAgentMessage(
    {
      reply: 'Please share your order ID and phone digits?',
      intent: 'ORDER_STATUS',
      language: 'English',
      sentiment: 'NEUTRAL',
      answered: true,
      action: null,
    },
    freshOrders(),
  )

  assert.equal(result.callMetadata.resolved, false)
  assert.equal(result.callMetadata.customerVerified, false)
})

test('verified order lookup reveals details and asks before cancellation', () => {
  const orders = freshOrders()
  const result = executeChatAction(
    {
      toolName: 'get_order_details',
      arguments: { orderId: 'ORD-103', phoneLastFour: '1177' },
    },
    'CANCEL_ORDER',
    orders,
  )

  assert.match(result.assistantText, /I verified ORD-103/)
  assert.match(result.assistantText, /Would you like me to cancel ORD-103/)
  assert.equal(result.ordersChanged, false)
  assert.equal(result.orders.find((order) => order.id === 'ORD-103').status, 'Processing')
  assert.equal(orders.find((order) => order.id === 'ORD-103').status, 'Processing')
  assert.deepEqual(result.callMetadata, {
    intent: 'CANCEL_ORDER',
    toolUsed: 'get_order_details',
    orderId: 'ORD-103',
    customerVerified: true,
    resolved: false,
  })
})

test('lookup does not reveal order data when phone verification fails', () => {
  const result = executeChatAction(
    {
      toolName: 'get_order_details',
      arguments: { orderId: 'ORD-103', phoneLastFour: '0000' },
    },
    'ORDER_STATUS',
    freshOrders(),
  )

  assert.match(result.assistantText, /could not verify/)
  assert.equal(result.assistantText.includes('Green Tea Face Wash'), false)
  assert.equal(result.ordersChanged, false)
})

test('verified shipped orders are not offered for cancellation', () => {
  const result = executeChatAction(
    {
      toolName: 'get_order_details',
      arguments: { orderId: 'ORD-105', phoneLastFour: '7345' },
    },
    'CANCEL_ORDER',
    freshOrders(),
  )

  assert.match(result.assistantText, /status is Shipped/)
  assert.match(result.assistantText, /Only Processing orders/)
  assert.doesNotMatch(result.assistantText, /Would you like me to cancel/)
  assert.equal(result.ordersChanged, false)
})

test('cancel action updates only the cloned, eligible sample order', () => {
  const originalOrders = freshOrders()
  const result = executeChatAction(
    {
      toolName: 'cancel_order',
      arguments: {
        orderId: 'ORD-103',
        phoneLastFour: '1177',
        customerConfirmed: true,
      },
    },
    'CANCEL_ORDER',
    originalOrders,
  )

  assert.equal(result.ordersChanged, true)
  assert.match(result.assistantText, /has been cancelled/)
  assert.equal(result.orders.find((order) => order.id === 'ORD-103').status, 'Cancelled')
  assert.equal(originalOrders.find((order) => order.id === 'ORD-103').status, 'Processing')
  assert.deepEqual(result.callMetadata, {
    intent: 'CANCEL_ORDER',
    toolUsed: 'cancel_order',
    orderId: 'ORD-103',
    customerVerified: true,
    resolved: true,
  })
})

test('cancellation of a non-Processing order is rejected without changing it', () => {
  const orders = freshOrders()
  const result = executeChatAction(
    {
      toolName: 'cancel_order',
      arguments: {
        orderId: 'ORD-105',
        phoneLastFour: '7345',
        customerConfirmed: true,
      },
    },
    'CANCEL_ORDER',
    orders,
  )

  assert.equal(result.ordersChanged, false)
  assert.match(result.assistantText, /Only orders in Processing can be cancelled/)
  assert.equal(result.orders.find((order) => order.id === 'ORD-105').status, 'Shipped')
})

test('human handoff is labeled as simulated and retains its reason and summary', () => {
  const result = executeChatAction(
    {
      toolName: 'transfer_to_human',
      arguments: {
        reason: 'Unsupported policy question',
        summary: 'Customer needs help with an unlisted offer.',
      },
    },
    'UNKNOWN',
    freshOrders(),
  )

  assert.match(result.assistantText, /simulated connection/)
  assert.match(result.assistantText, /does not connect you to a live person/)
  assert.equal(result.handoff.reason, 'Unsupported policy question')
  assert.equal(result.ordersChanged, false)
  assert.equal(result.callMetadata.toolUsed, 'transfer_to_human')
  assert.equal(result.callMetadata.resolved, false)
})

test('names the verified customer in a handoff, and only for their own order', () => {
  const handoffFor = (orderId, verifiedOrderId) =>
    executeChatAction(
      {
        toolName: 'transfer_to_human',
        arguments: {
          ...(orderId ? { orderId } : {}),
          reason: 'Customer asked for a person',
          summary: 'Needs help.',
        },
      },
      'UNKNOWN',
      freshOrders(),
      undefined,
      verifiedOrderId,
    ).handoff

  assert.equal(handoffFor(undefined, 'ORD-103').customerName, 'Ananya Patel')
  assert.equal(handoffFor('ORD-103', 'ORD-103').customerName, 'Ananya Patel')
  assert.equal(handoffFor('ORD-101', 'ORD-103').customerName, undefined)
  assert.equal(handoffFor('ORD-103', undefined).customerName, undefined)
})

test('tool replies follow the language, tone and reply length', () => {
  const reply = (style) =>
    replyToAgentMessage(
      {
        reply: 'Checking.',
        intent: 'ORDER_STATUS',
        language: style.language,
        sentiment: 'NEUTRAL',
        answered: true,
        action: {
          toolName: 'get_order_details',
          arguments: { orderId: 'ORD-101', phoneLastFour: '4321' },
        },
      },
      freshOrders(),
      { tone: style.tone, replyLength: style.replyLength },
    ).assistantText
  const base = { language: 'English', tone: 'Friendly', replyLength: 'Short' }

  assert.match(reply({ ...base, language: 'Hindi' }), /आज 6 PM तक/)
  assert.match(reply({ ...base, language: 'Hinglish' }), /Aaj 6 PM tak/)
  assert.equal(
    new Set(
      ['Friendly', 'Formal', 'Empathetic'].map((tone) => reply({ ...base, tone })),
    ).size,
    3,
  )
  assert.ok(reply({ ...base, replyLength: 'Detailed' }).length > reply(base).length)
})

test('a handoff says when Aria lacks the information, but not on a simple request', () => {
  const textFor = (intent) =>
    executeChatAction(
      {
        toolName: 'transfer_to_human',
        arguments: { reason: 'Needs help', summary: 'Needs help' },
      },
      intent,
      freshOrders(),
    ).assistantText

  assert.match(textFor('UNKNOWN'), /don't have that information/)
  assert.doesNotMatch(textFor('OTHER'), /don't have that information|sorry/)
  assert.match(textFor('DAMAGED_ITEM'), /sorry/)
})

test('answers a return request with the window of that order', () => {
  const textFor = (orderId, phoneLastFour, language = 'English') =>
    executeChatAction(
      { toolName: 'get_order_details', arguments: { orderId, phoneLastFour } },
      'RETURN',
      freshOrders(),
      { language, tone: 'Friendly', replyLength: 'Short' },
    ).assistantText

  assert.match(textFor('ORD-102', '8890'), /14 days ago.*no longer be returned/)
  assert.match(textFor('ORD-104', '5602'), /3 days ago.*can be returned if it is unopened/)
  assert.match(textFor('ORD-103', '1177'), /Processing, so it cannot be returned now/)
  assert.match(textFor('ORD-102', '8890', 'Hindi'), /14 दिन पहले.*नहीं हो सकता/)
  assert.doesNotMatch(textFor('ORD-102', '0000'), /14 days|Sunscreen/)
})

test('names the customer in a handoff only when the digits match', () => {
  const handoffFor = (phoneLastFour) =>
    executeChatAction(
      {
        toolName: 'transfer_to_human',
        arguments: { orderId: 'ORD-103', phoneLastFour, reason: 'Damaged', summary: 'Broken' },
      },
      'DAMAGED_ITEM',
      freshOrders(),
    )
  assert.equal(handoffFor('1177').handoff.customerName, 'Ananya Patel')
  assert.equal(handoffFor('1177').callMetadata.customerVerified, true)
  assert.equal(handoffFor('0000').handoff.customerName, undefined)
  assert.equal(handoffFor('0000').callMetadata.customerVerified, false)
  assert.equal('phoneLastFour' in handoffFor('1177').handoff, false)
})

test('counts an answer as resolved even when it ends with a polite question', () => {
  const resolved = (reply, answered) =>
    replyToAgentMessage(
      { reply, intent: 'SHIPPING', language: 'English', sentiment: 'NEUTRAL', answered, action: null },
      freshOrders(),
    ).callMetadata.resolved
  assert.equal(resolved('Shipping is free above 499. Anything else?', true), true)
  assert.equal(resolved('Please tell me when it was delivered.', false), false)
})
