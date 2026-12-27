import { canCancelOrder } from './policies.ts'
import type {
  HandoffRecord,
  Order,
  OrderDetails,
  ToolError,
  ToolResult,
} from './types.ts'

type VerificationResult =
  | { success: true; order: Order }
  | { success: false; error: ToolError }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function findVerifiedOrder(
  input: unknown,
  orders: readonly Order[],
): VerificationResult {
  if (!isRecord(input)) {
    return {
      success: false,
      error: {
        code: 'INVALID_INPUT',
        message: 'Order details must include an order ID and phone digits.',
      },
    }
  }

  if (typeof input.orderId !== 'string' || input.orderId.trim() === '') {
    return {
      success: false,
      error: {
        code: 'MISSING_ORDER_ID',
        message: 'Please provide your order ID.',
      },
    }
  }

  if (
    typeof input.phoneLastFour !== 'string' ||
    input.phoneLastFour.trim() === ''
  ) {
    return {
      success: false,
      error: {
        code: 'MISSING_PHONE_LAST_FOUR',
        message: 'Please provide the last four digits of your phone number.',
      },
    }
  }

  const orderId = input.orderId.trim()
  const phoneLastFour = input.phoneLastFour.trim()

  if (!/^\d{4}$/.test(phoneLastFour)) {
    return {
      success: false,
      error: {
        code: 'INVALID_INPUT',
        message: 'Phone verification must contain exactly four digits.',
      },
    }
  }

  const order = orders.find((candidate) => candidate.id === orderId)
  if (!order || order.phoneLastFour !== phoneLastFour) {
    return {
      success: false,
      error: {
        code: 'ORDER_LOOKUP_FAILED',
        message:
          'I could not verify those order details. Please check the order ID and phone digits.',
      },
    }
  }

  return { success: true, order }
}

function toOrderDetails(order: Order): OrderDetails {
  return {
    id: order.id,
    customerName: order.customerName,
    item: order.item,
    valueRupees: order.valueRupees,
    paymentMethod: order.paymentMethod,
    status: order.status,
    notes: order.notes,
    ...(order.daysSinceDelivery !== undefined
      ? { daysSinceDelivery: order.daysSinceDelivery }
      : {}),
  }
}

export function get_order_details(
  input: unknown,
  orders: readonly Order[],
): ToolResult<OrderDetails> {
  const verification = findVerifiedOrder(input, orders)
  if (!verification.success) {
    return verification
  }

  return { success: true, data: toOrderDetails(verification.order) }
}

export function cancel_order(
  input: unknown,
  orders: Order[],
): ToolResult<OrderDetails> {
  const verification = findVerifiedOrder(input, orders)
  if (!verification.success) {
    return verification
  }

  if (!isRecord(input) || input.customerConfirmed !== true) {
    return {
      success: false,
      error: {
        code: 'CONFIRMATION_REQUIRED',
        message: 'The customer must clearly confirm the cancellation first.',
      },
    }
  }

  const { order } = verification
  if (!canCancelOrder(order.status)) {
    return {
      success: false,
      error: {
        code: 'CANCELLATION_NOT_ALLOWED',
        message: 'Only orders in Processing can be cancelled.',
      },
    }
  }

  order.status = 'Cancelled'
  return { success: true, data: toOrderDetails(order) }
}

export function transfer_to_human(input: unknown): ToolResult<HandoffRecord> {
  if (!isRecord(input)) {
    return {
      success: false,
      error: {
        code: 'INVALID_INPUT',
        message: 'Handoff details must include a reason and summary.',
      },
    }
  }

  const reason = typeof input.reason === 'string' ? input.reason.trim() : ''
  const summary = typeof input.summary === 'string' ? input.summary.trim() : ''
  if (reason === '') {
    return {
      success: false,
      error: {
        code: 'MISSING_HANDOFF_REASON',
        message: 'A reason is required to prepare the handoff.',
      },
    }
  }

  if (summary === '') {
    return {
      success: false,
      error: {
        code: 'MISSING_HANDOFF_SUMMARY',
        message: 'A short summary is required to prepare the handoff.',
      },
    }
  }

  if (
    (input.customerName !== undefined &&
      typeof input.customerName !== 'string') ||
    (input.orderId !== undefined && typeof input.orderId !== 'string')
  ) {
    return {
      success: false,
      error: {
        code: 'INVALID_INPUT',
        message: 'Customer name and order ID must be text when provided.',
      },
    }
  }

  const customerName =
    typeof input.customerName === 'string'
      ? input.customerName.trim()
      : undefined
  const orderId =
    typeof input.orderId === 'string' ? input.orderId.trim() : undefined

  return {
    success: true,
    data: {
      ...(customerName ? { customerName } : {}),
      ...(orderId ? { orderId } : {}),
      reason,
      summary,
      createdAt: new Date().toISOString(),
    },
  }
}
