import {
  cancel_order,
  get_order_details,
  transfer_to_human,
} from './orderTools.ts'
import type { AgentReply, ProposedAction } from './chat.ts'
import type {
  CustomerIntent,
  HandoffRecord,
  Order,
  ToolName,
} from './types.ts'

export interface ChatActionMetadata {
  intent: CustomerIntent
  toolUsed: ToolName | null
  orderId?: string
  customerVerified: boolean
  resolved: boolean
}

export interface ChatActionResult {
  assistantText: string
  orders: Order[]
  ordersChanged: boolean
  handoff: HandoffRecord | null
  callMetadata: ChatActionMetadata
}

function isDirectReplyResolved(
  intent: CustomerIntent,
  reply: string,
): boolean {
  if (
    intent === 'ORDER_STATUS' ||
    intent === 'CANCEL_ORDER' ||
    intent === 'OTHER' ||
    intent === 'UNKNOWN' ||
    /[?？]\s*$/u.test(reply.trim())
  ) {
    return false
  }
  return true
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
): ChatActionResult {
  const orders = copyOrders(currentOrders)

  switch (action.toolName) {
    case 'get_order_details': {
      const result = get_order_details(action.arguments, orders)
      if (!result.success) {
        return unchangedActionResult(result.error.message, orders, {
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
            `I verified ${order.id}, but its status is ${order.status}. Only Processing orders can be cancelled.`,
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
          `I verified ${order.id}. Its status is Processing. Would you like me to cancel it? Please confirm by replying, "Yes, please cancel it."`,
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
        `I verified ${order.id}. Item: ${order.item}. Status: ${order.status}. Order value: Rs. ${order.valueRupees.toLocaleString('en-IN')}. ${order.notes}`,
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
        return unchangedActionResult(result.error.message, orders, {
          intent,
          toolUsed: 'cancel_order',
          customerVerified: false,
          resolved: false,
        })
      }

      return {
        assistantText: `Order ${result.data.id} has been cancelled. Its current status is ${result.data.status}.`,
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
      const result = transfer_to_human(action.arguments)
      if (!result.success) {
        return unchangedActionResult(result.error.message, orders, {
          intent,
          toolUsed: 'transfer_to_human',
          customerVerified: false,
          resolved: false,
        })
      }

      return {
        assistantText:
          'I am preparing a simulated connection to a support teammate. This demo does not connect you to a live person.',
        orders,
        ordersChanged: false,
        handoff: result.data,
        callMetadata: {
          intent,
          toolUsed: 'transfer_to_human',
          ...(result.data.orderId ? { orderId: result.data.orderId } : {}),
          customerVerified: false,
          resolved: false,
        },
      }
    }
  }
}

export function replyToAgentMessage(
  agentReply: AgentReply,
  currentOrders: readonly Order[],
): ChatActionResult {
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
        resolved: isDirectReplyResolved(agentReply.intent, agentReply.reply),
      },
    }
  }

  return executeChatAction(
    agentReply.action,
    agentReply.intent,
    currentOrders,
  )
}
