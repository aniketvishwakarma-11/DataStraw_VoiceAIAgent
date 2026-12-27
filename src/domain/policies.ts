export const AURA_POLICIES = {
  shipping: {
    freeAtOrAboveRupees: 499,
    feeBelowRupees: 50,
    deliveryBusinessDays: { minimum: 3, maximum: 5 },
  },
  returns: {
    windowDays: 7,
    unopenedOnly: true,
    unusedOnly: true,
    requiresOriginalPackaging: true,
  },
  damagedOrDefective: {
    reportWindowHours: 48,
    requiresPhotos: true,
    remedy: 'replacement',
  },
  cancellation: {
    allowedOrderStatus: 'Processing',
    shippedOrOutForDeliveryMayBeRefusedAtDoor: true,
  },
  cashOnDelivery: {
    maximumOrderValueRupees: 2500,
    paymentMethods: ['Cash', 'UPI'],
  },
  discounts: {
    requiresManagerCustomInstruction: true,
  },
  healthQuestions: {
    medicalAdviceAllowed: false,
    referTo: 'doctor',
  },
} as const

export type PolicyTopic =
  | 'shipping'
  | 'returns'
  | 'damaged-or-defective'
  | 'cancellation'
  | 'cash-on-delivery'
  | 'discounts'
  | 'medical-advice'

type KnownPolicyAnswer = {
  kind: 'answer' | 'refusal'
  text: string
}

const POLICY_ANSWERS: Record<PolicyTopic, KnownPolicyAnswer> = {
  shipping: {
    kind: 'answer',
    text: 'Orders of Rs. 499 or more ship free. Orders below Rs. 499 have a Rs. 50 shipping fee. Delivery takes 3 to 5 business days.',
  },
  returns: {
    kind: 'answer',
    text: 'Returns are accepted within 7 days of delivery for items that are unopened, unused, and in their original packaging.',
  },
  'damaged-or-defective': {
    kind: 'answer',
    text: 'Report a damaged or defective item within 48 hours of delivery and provide photos to request a replacement.',
  },
  cancellation: {
    kind: 'answer',
    text: 'An order can be cancelled only while it is Processing. Shipped or Out for Delivery orders cannot be cancelled, but the customer may refuse delivery at the door.',
  },
  'cash-on-delivery': {
    kind: 'answer',
    text: 'Cash on Delivery is available for orders up to Rs. 2,500. Payment can be made by cash or UPI at the door.',
  },
  discounts: {
    kind: 'answer',
    text: 'An offer can be mentioned only if the manager has added it in custom instructions.',
  },
  'medical-advice': {
    kind: 'refusal',
    text: 'I cannot provide medical advice. Please speak with a doctor.',
  },
}

export type PolicyLookupResult =
  | { status: 'known'; topic: PolicyTopic; kind: KnownPolicyAnswer['kind']; text: string }
  | { status: 'unknown'; requestedTopic: string }

function isPolicyTopic(topic: string): topic is PolicyTopic {
  return Object.prototype.hasOwnProperty.call(POLICY_ANSWERS, topic)
}

export function lookupPolicy(topic: string): PolicyLookupResult {
  if (!isPolicyTopic(topic)) {
    return { status: 'unknown', requestedTopic: topic }
  }

  const policyAnswer = POLICY_ANSWERS[topic]
  return {
    status: 'known',
    topic,
    kind: policyAnswer.kind,
    text: policyAnswer.text,
  }
}

export function getShippingFeeRupees(orderValueRupees: number): number {
  if (!Number.isFinite(orderValueRupees) || orderValueRupees < 0) {
    throw new RangeError('Order value must be a non-negative finite number.')
  }

  return orderValueRupees >= AURA_POLICIES.shipping.freeAtOrAboveRupees
    ? 0
    : AURA_POLICIES.shipping.feeBelowRupees
}

export interface ReturnRequest {
  daysSinceDelivery: number
  itemIsOpened: boolean
  itemIsUsed: boolean
  inOriginalPackaging: boolean
}

export function isReturnEligible(request: ReturnRequest): boolean {
  return (
    Number.isFinite(request.daysSinceDelivery) &&
    request.daysSinceDelivery >= 0 &&
    request.daysSinceDelivery <= AURA_POLICIES.returns.windowDays &&
    (!AURA_POLICIES.returns.unopenedOnly || !request.itemIsOpened) &&
    (!AURA_POLICIES.returns.unusedOnly || !request.itemIsUsed) &&
    (!AURA_POLICIES.returns.requiresOriginalPackaging ||
      request.inOriginalPackaging)
  )
}

export function isDamageReportEligible(
  hoursSinceDelivery: number,
  photosProvided: boolean,
): boolean {
  return (
    Number.isFinite(hoursSinceDelivery) &&
    hoursSinceDelivery >= 0 &&
    hoursSinceDelivery <= AURA_POLICIES.damagedOrDefective.reportWindowHours &&
    (!AURA_POLICIES.damagedOrDefective.requiresPhotos || photosProvided)
  )
}

export function isCodAvailable(orderValueRupees: number): boolean {
  return (
    Number.isFinite(orderValueRupees) &&
    orderValueRupees >= 0 &&
    orderValueRupees <= AURA_POLICIES.cashOnDelivery.maximumOrderValueRupees
  )
}

export function canCancelOrder(status: string): boolean {
  return status === AURA_POLICIES.cancellation.allowedOrderStatus
}
