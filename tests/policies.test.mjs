import assert from 'node:assert/strict'
import test from 'node:test'
import { SAMPLE_ORDERS } from '../src/data/sampleOrders.ts'
import {
  canCancelOrder,
  getShippingFeeRupees,
  isCodAvailable,
  isDamageReportEligible,
  isReturnEligible,
  lookupPolicy,
} from '../src/domain/policies.ts'
import {
  cancel_order,
  get_order_details,
  transfer_to_human,
} from '../src/domain/orderTools.ts'

function createMutableOrders() {
  return SAMPLE_ORDERS.map((order) => ({ ...order }))
}

test('all sample order data matches the assessment', () => {
  assert.deepEqual(SAMPLE_ORDERS, [
    {
      id: 'ORD-101',
      customerName: 'Priya Sharma',
      phoneLastFour: '4321',
      item: 'Vitamin C Serum (30ml)',
      valueRupees: 699,
      paymentMethod: 'Prepaid',
      status: 'Out for Delivery',
      notes: 'BlueDart BD-982103. Expected by 6 PM today.',
    },
    {
      id: 'ORD-102',
      customerName: 'Rahul Verma',
      phoneLastFour: '8890',
      item: 'Hydrating Sunscreen SPF 50',
      valueRupees: 499,
      paymentMethod: 'Prepaid',
      status: 'Delivered',
      notes: 'Delhivery DL-441029. Delivered 14 days ago.',
      daysSinceDelivery: 14,
    },
    {
      id: 'ORD-103',
      customerName: 'Ananya Patel',
      phoneLastFour: '1177',
      item: 'Green Tea Face Wash + Toner',
      valueRupees: 850,
      paymentMethod: 'COD',
      status: 'Processing',
      notes: 'Ordered 3 hours ago.',
    },
    {
      id: 'ORD-104',
      customerName: 'Karan Mehta',
      phoneLastFour: '5602',
      item: 'Night Repair Cream',
      valueRupees: 1250,
      paymentMethod: 'Prepaid',
      status: 'Delivered',
      notes: 'BlueDart BD-982377. Delivered 3 days ago.',
      daysSinceDelivery: 3,
    },
    {
      id: 'ORD-105',
      customerName: 'Sneha Iyer',
      phoneLastFour: '7345',
      item: 'Skincare Gift Box',
      valueRupees: 2799,
      paymentMethod: 'Prepaid',
      status: 'Shipped',
      notes: 'Delhivery DL-441506. Expected in 2 days.',
    },
    {
      id: 'ORD-106',
      customerName: 'Imran Khan',
      phoneLastFour: '2468',
      item: 'Rose Toner (glass bottle)',
      valueRupees: 450,
      paymentMethod: 'COD',
      status: 'Delivered',
      notes: 'BlueDart BD-982410. Delivered yesterday.',
      daysSinceDelivery: 1,
    },
  ])
})

test('shipping is free at Rs. 499 and costs Rs. 50 below the threshold', () => {
  assert.equal(getShippingFeeRupees(499), 0)
  assert.equal(getShippingFeeRupees(498), 50)
  assert.throws(() => getShippingFeeRupees(-1), RangeError)
})

test('returns require an eligible delivery window and product condition', () => {
  const eligibleRequest = {
    daysSinceDelivery: 7,
    itemIsOpened: false,
    itemIsUsed: false,
    inOriginalPackaging: true,
  }

  assert.equal(isReturnEligible(eligibleRequest), true)
  assert.equal(
    isReturnEligible({ ...eligibleRequest, daysSinceDelivery: 7.1 }),
    false,
  )
  assert.equal(
    isReturnEligible({ ...eligibleRequest, itemIsOpened: true }),
    false,
  )
  assert.equal(
    isReturnEligible({ ...eligibleRequest, itemIsUsed: true }),
    false,
  )
  assert.equal(
    isReturnEligible({ ...eligibleRequest, inOriginalPackaging: false }),
    false,
  )
})

test('damage reports need photos and must be within 48 hours', () => {
  assert.equal(isDamageReportEligible(48, true), true)
  assert.equal(isDamageReportEligible(48.1, true), false)
  assert.equal(isDamageReportEligible(24, false), false)
})

test('COD is available up to and including Rs. 2,500', () => {
  assert.equal(isCodAvailable(2500), true)
  assert.equal(isCodAvailable(2500.01), false)
})

test('only Processing orders can be cancelled', () => {
  assert.equal(canCancelOrder('Processing'), true)
  assert.equal(canCancelOrder('Shipped'), false)
  assert.equal(canCancelOrder('Out for Delivery'), false)
  assert.equal(canCancelOrder('Delivered'), false)
  assert.equal(canCancelOrder('Cancelled'), false)
})

test('medical questions return a refusal and unsupported topics remain unknown', () => {
  assert.deepEqual(lookupPolicy('medical-advice'), {
    status: 'known',
    topic: 'medical-advice',
    kind: 'refusal',
    text: 'I cannot provide medical advice. Please speak with a doctor.',
  })
  assert.deepEqual(lookupPolicy('unlisted-policy'), {
    status: 'unknown',
    requestedTopic: 'unlisted-policy',
  })
})

test('order details are returned only after both verification values match', () => {
  const orders = createMutableOrders()
  const result = get_order_details(
    { orderId: 'ORD-103', phoneLastFour: '1177' },
    orders,
  )

  assert.equal(result.success, true)
  if (!result.success) {
    return
  }
  assert.equal(result.data.customerName, 'Ananya Patel')
  assert.equal(result.data.status, 'Processing')
  assert.equal('phoneLastFour' in result.data, false)

  const wrongDigits = get_order_details(
    { orderId: 'ORD-103', phoneLastFour: '0000' },
    orders,
  )
  const wrongId = get_order_details(
    { orderId: 'ORD-999', phoneLastFour: '1177' },
    orders,
  )
  assert.deepEqual(wrongDigits, wrongId)
  assert.equal(wrongDigits.success, false)
})

test('missing or malformed lookup input returns an explicit failure', () => {
  const orders = createMutableOrders()

  assert.equal(get_order_details(null, orders).success, false)
  assert.deepEqual(
    get_order_details({ phoneLastFour: '1177' }, orders),
    {
      success: false,
      error: {
        code: 'MISSING_ORDER_ID',
        message: 'Please provide your order ID.',
      },
    },
  )
  assert.deepEqual(
    get_order_details({ orderId: 'ORD-103' }, orders),
    {
      success: false,
      error: {
        code: 'MISSING_PHONE_LAST_FOUR',
        message: 'Please provide the last four digits of your phone number.',
      },
    },
  )
  assert.equal(
    get_order_details(
      { orderId: 'ORD-103', phoneLastFour: '11x7' },
      orders,
    ).success,
    false,
  )
})

test('confirmed cancellation changes a verified Processing order', () => {
  const orders = createMutableOrders()
  const result = cancel_order(
    {
      orderId: 'ORD-103',
      phoneLastFour: '1177',
      customerConfirmed: true,
    },
    orders,
  )

  assert.equal(result.success, true)
  assert.equal(orders.find((order) => order.id === 'ORD-103')?.status, 'Cancelled')
  if (result.success) {
    assert.equal(result.data.status, 'Cancelled')
  }
})

test('cancellation requires explicit confirmation and leaves order unchanged', () => {
  const orders = createMutableOrders()
  const result = cancel_order(
    {
      orderId: 'ORD-103',
      phoneLastFour: '1177',
      customerConfirmed: false,
    },
    orders,
  )

  assert.deepEqual(result, {
    success: false,
    error: {
      code: 'CONFIRMATION_REQUIRED',
      message: 'The customer must clearly confirm the cancellation first.',
    },
  })
  assert.equal(orders.find((order) => order.id === 'ORD-103')?.status, 'Processing')
})

test('ineligible or unverified cancellations do not change order status', () => {
  const orders = createMutableOrders()
  const shipped = cancel_order(
    {
      orderId: 'ORD-105',
      phoneLastFour: '7345',
      customerConfirmed: true,
    },
    orders,
  )
  const invalidOrder = cancel_order(
    {
      orderId: 'ORD-999',
      phoneLastFour: '0000',
      customerConfirmed: true,
    },
    orders,
  )

  assert.equal(shipped.success, false)
  if (!shipped.success) {
    assert.equal(shipped.error.code, 'CANCELLATION_NOT_ALLOWED')
  }
  assert.equal(invalidOrder.success, false)
  assert.equal(orders.find((order) => order.id === 'ORD-105')?.status, 'Shipped')
  assert.equal(orders.find((order) => order.id === 'ORD-103')?.status, 'Processing')
})

test('handoff records supplied context and allows unknown customer or order', () => {
  const complete = transfer_to_human({
    customerName: 'Ananya Patel',
    orderId: 'ORD-103',
    reason: 'Customer requested a person',
    summary: 'Customer verified the order and asked for an agent.',
  })
  const withoutIdentity = transfer_to_human({
    reason: 'Policy does not cover the question',
    summary: 'The customer asked about an unsupported topic.',
  })

  assert.equal(complete.success, true)
  if (complete.success) {
    assert.equal(complete.data.customerName, 'Ananya Patel')
    assert.equal(complete.data.orderId, 'ORD-103')
    assert.ok(Number.isFinite(Date.parse(complete.data.createdAt)))
  }
  assert.deepEqual(withoutIdentity.success && withoutIdentity.data, {
    reason: 'Policy does not cover the question',
    summary: 'The customer asked about an unsupported topic.',
    createdAt: withoutIdentity.success ? withoutIdentity.data.createdAt : '',
  })
  assert.equal(transfer_to_human(null).success, false)
})
