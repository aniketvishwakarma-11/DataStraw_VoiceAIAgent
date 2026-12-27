import {
  cancel_order,
  get_order_details,
  transfer_to_human,
} from './orderTools.ts'
import type { AgentReply, ProposedAction } from './chat.ts'
import {
  cancellationBlockedReply,
  cancelledReply,
  confirmCancellationReply,
  DEFAULT_REPLY_STYLE,
  handoffReply,
  orderDetailsReply,
  returnReply,
  toolErrorReply,
} from './replies.ts'
import type { ReplyStyle } from './replies.ts'
import type {
  CustomerIntent,
  CustomerSentiment,
  HandoffRecord,
  Order,
  ReplyLanguage,
  ToolName,
} from './types.ts'

export interface ChatActionMetadata {
  intent: CustomerIntent
  toolUsed: ToolName | null
  orderId?: string
  customerVerified: boolean
  resolved: boolean
  language?: ReplyLanguage
  sentiment?: CustomerSentiment
}

export interface ChatActionResult {
  assistantText: string
  orders: Order[]
  ordersChanged: boolean
  handoff: HandoffRecord | null
  callMetadata: ChatActionMetadata
}

function isDirectReplyResolved({ intent, answered }: AgentReply): boolean {
  return (
    answered &&
    intent !== 'ORDER_STATUS' &&
    intent !== 'OTHER' &&
    intent !== 'UNKNOWN'
  )
}

function copyOrders(orders: readonly Order[]): Order[] {
  return orders.map((order) => ({ ...order }))
}

function unchangedActionResult(
  message: string,
  orders: Order[],
  callMetadata: ChatActionMetadata,
): ChatActionResult {
  return {
    assistantText: message,
    orders,
    ordersChanged: false,
    handoff: null,
    callMetadata,
  }
}

export function executeChatAction(
  action: ProposedAction,
  intent: CustomerIntent,
  currentOrders: readonly Order[],
  style: ReplyStyle = DEFAULT_REPLY_STYLE,
  verifiedOrderId?: string,
): ChatActionResult {
  const orders = copyOrders(currentOrders)

  switch (action.toolName) {
    case 'get_order_details': {
      const result = get_order_details(action.arguments, orders)
      if (!result.success) {
        return unchangedActionResult(toolErrorReply(result.error.code, style), orders, {
          intent,
          toolUsed: 'get_order_details',
          customerVerified: false,
          resolved: false,
        })
      }

      const order = result.data
      if (intent === 'CANCEL_ORDER') {
        if (order.status !== 'Processing') {
          return unchangedActionResult(
            cancellationBlockedReply(order, style),
            orders,
            {
              intent,
              toolUsed: 'get_order_details',
              orderId: order.id,
              customerVerified: true,
              resolved: true,
            },
          )
        }
        return unchangedActionResult(
          confirmCancellationReply(order, style),
          orders,
          {
            intent,
            toolUsed: 'get_order_details',
            orderId: order.id,
            customerVerified: true,
            resolved: false,
          },
        )
      }

      return unchangedActionResult(
        intent === 'RETURN'
          ? returnReply(order, style)
          : orderDetailsReply(order, style),
        orders,
        {
          intent,
          toolUsed: 'get_order_details',
          orderId: order.id,
          customerVerified: true,
          resolved: true,
        },
      )
    }
    case 'cancel_order': {
      const result = cancel_order(action.arguments, orders)
      if (!result.success) {
        return unchangedActionResult(toolErrorReply(result.error.code, style), orders, {
          intent,
          toolUsed: 'cancel_order',
          customerVerified: false,
          resolved: false,
        })
      }

      return {
        assistantText: cancelledReply(result.data, style),
        orders,
        ordersChanged: true,
        handoff: null,
        callMetadata: {
          intent,
          toolUsed: 'cancel_order',
          orderId: result.data.id,
          customerVerified: true,
          resolved: true,
        },
      }
    }
    case 'transfer_to_human': {
      // Only name the customer once their order ID and digits have matched.
      const { phoneLastFour, ...handoff } = action.arguments
      const lookup = phoneLastFour
        ? get_order_details({ orderId: handoff.orderId, phoneLastFour }, orders)
        : null
      const verifiedOrder = lookup?.success
        ? lookup.data
        : orders.find((order) => order.id === verifiedOrderId)
      const isAboutVerifiedOrder =
        verifiedOrder !== undefined &&
        (handoff.orderId === undefined || handoff.orderId === verifiedOrder.id)
      const result = transfer_to_human(
        isAboutVerifiedOrder
          ? {
              ...handoff,
              customerName: verifiedOrder.customerName,
              orderId: verifiedOrder.id,
            }
          : handoff,
      )
      if (!result.success) {
        return unchangedActionResult(toolErrorReply(result.error.code, style), orders, {
          intent,
          toolUsed: 'transfer_to_human',
          customerVerified: false,
          resolved: false,
        })
      }

      return {
        assistantText: handoffReply(
          style,
          intent === 'DAMAGED_ITEM'
            ? 'complaint'
            : intent === 'UNKNOWN'
              ? 'not-covered'
              : 'request',
        ),
        orders,
        ordersChanged: false,
        handoff: result.data,
        callMetadata: {
          intent,
          toolUsed: 'transfer_to_human',
          ...(result.data.orderId ? { orderId: result.data.orderId } : {}),
          customerVerified: isAboutVerifiedOrder,
          resolved: false,
        },
      }
    }
  }
}

export function replyToAgentMessage(
  agentReply: AgentReply,
  currentOrders: readonly Order[],
  style: Omit<ReplyStyle, 'language'> = DEFAULT_REPLY_STYLE,
  verifiedOrderId?: string,
): ChatActionResult {
  const { language, sentiment } = agentReply
  if (agentReply.action === null) {
    return {
      assistantText: agentReply.reply,
      orders: copyOrders(currentOrders),
      ordersChanged: false,
      handoff: null,
      callMetadata: {
        intent: agentReply.intent,
        toolUsed: null,
        customerVerified: false,
        resolved: isDirectReplyResolved(agentReply),
        language,
        sentiment,
      },
    }
  }

  const result = executeChatAction(
    agentReply.action,
    agentReply.intent,
    currentOrders,
    { ...style, language },
    verifiedOrderId,
  )
  return {
    ...result,
    callMetadata: { ...result.callMetadata, language, sentiment },
  }
}
