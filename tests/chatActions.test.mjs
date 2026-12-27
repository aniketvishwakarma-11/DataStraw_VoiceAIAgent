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
  })
})

test('does not mark a follow-up question as resolved without verified details', () => {
  const result = replyToAgentMessage(
    {
      reply: 'Please share your order ID and phone digits?',
      intent: 'ORDER_STATUS',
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
  assert.match(result.assistantText, /Would you like me to cancel it/)
  assert.match(result.assistantText, /Yes, please cancel it/)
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
