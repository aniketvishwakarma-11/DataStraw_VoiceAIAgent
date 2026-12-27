import type {
  AgentReply,
  ChatMessage,
  ChatSettings,
  ProposedAction,
} from '../domain/chat.ts'
import type { CustomerIntent } from '../domain/types.ts'
import {
  CUSTOMER_SENTIMENTS,
  MAX_CHAT_MESSAGES,
  REPLY_LANGUAGES,
} from '../domain/chat.ts'

export const CHAT_REQUEST_TIMEOUT_MS = 30_000
const STATUS_REQUEST_TIMEOUT_MS = 15_000

export interface ChatApiErrorDetails {
  code: string
  message: string
}

export class ChatApiError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'ChatApiError'
    this.code = code
  }
}

export interface ChatServiceStatus {
  state: 'checking' | 'configured' | 'missing' | 'unavailable'
  message: string
}

const CUSTOMER_INTENTS: readonly CustomerIntent[] = [
  'ORDER_STATUS',
  'CANCEL_ORDER',
  'RETURN',
  'DAMAGED_ITEM',
  'SHIPPING',
  'CASH_ON_DELIVERY',
  'DISCOUNT',
  'MEDICAL_ADVICE',
  'OTHER',
  'UNKNOWN',
]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasOnlyKeys(
  value: Record<string, unknown>,
  allowedKeys: readonly string[],
): boolean {
  return Object.keys(value).every((key) => allowedKeys.includes(key))
}

function isOneOf<T extends string>(
  value: unknown,
  options: readonly T[],
): value is T {
  return typeof value === 'string' && options.some((option) => option === value)
}

function isOrderId(value: unknown): value is string {
  return typeof value === 'string' && /^ORD-\d{3}$/.test(value)
}

function isPhoneLastFour(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}$/.test(value)
}

function parseProposedAction(
  value: unknown,
): ProposedAction | null | undefined {
  if (value === null) {
    return null
  }
  if (!isRecord(value) || !isRecord(value.arguments)) {
    return undefined
  }

  const args = value.arguments
  if (value.toolName === 'get_order_details') {
    if (
      !hasOnlyKeys(value, ['toolName', 'arguments']) ||
      !hasOnlyKeys(args, ['orderId', 'phoneLastFour']) ||
      !isOrderId(args.orderId) ||
      !isPhoneLastFour(args.phoneLastFour)
    ) {
      return undefined
    }
    return {
      toolName: 'get_order_details',
      arguments: {
        orderId: args.orderId,
        phoneLastFour: args.phoneLastFour,
      },
    }
  }

  if (value.toolName === 'cancel_order') {
    if (
      !hasOnlyKeys(value, ['toolName', 'arguments']) ||
      !hasOnlyKeys(args, [
        'orderId',
        'phoneLastFour',
        'customerConfirmed',
      ]) ||
      !isOrderId(args.orderId) ||
      !isPhoneLastFour(args.phoneLastFour) ||
      args.customerConfirmed !== true
    ) {
      return undefined
    }
    return {
      toolName: 'cancel_order',
      arguments: {
        orderId: args.orderId,
        phoneLastFour: args.phoneLastFour,
        customerConfirmed: true,
      },
    }
  }

  if (value.toolName === 'transfer_to_human') {
    if (
      !hasOnlyKeys(value, ['toolName', 'arguments']) ||
      !hasOnlyKeys(args, [
        'customerName',
        'orderId',
        'phoneLastFour',
        'reason',
        'summary',
      ]) ||
      typeof args.reason !== 'string' ||
      args.reason.trim() === '' ||
      args.reason.length > 300 ||
      typeof args.summary !== 'string' ||
      args.summary.trim() === '' ||
      args.summary.length > 800 ||
      (args.customerName !== undefined &&
        (typeof args.customerName !== 'string' ||
          args.customerName.trim() === '' ||
          args.customerName.length > 120)) ||
      (args.orderId !== undefined && !isOrderId(args.orderId)) ||
      (args.phoneLastFour !== undefined && !isPhoneLastFour(args.phoneLastFour))
    ) {
      return undefined
    }

    return {
      toolName: 'transfer_to_human',
      arguments: {
        ...(typeof args.customerName === 'string'
          ? { customerName: args.customerName.trim() }
          : {}),
        ...(typeof args.orderId === 'string'
          ? { orderId: args.orderId }
          : {}),
        ...(typeof args.phoneLastFour === 'string'
          ? { phoneLastFour: args.phoneLastFour }
          : {}),
        reason: args.reason.trim(),
        summary: args.summary.trim(),
      },
    }
  }

  return undefined
}

function parseAgentReply(value: unknown): AgentReply | null {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, [
      'reply',
      'intent',
      'language',
      'sentiment',
      'answered',
      'action',
    ]) ||
    typeof value.reply !== 'string' ||
    value.reply.trim() === '' ||
    value.reply.length > 1200 ||
    !isOneOf(value.intent, CUSTOMER_INTENTS) ||
    !isOneOf(value.language, REPLY_LANGUAGES) ||
    !isOneOf(value.sentiment, CUSTOMER_SENTIMENTS) ||
    typeof value.answered !== 'boolean'
  ) {
    return null
  }

  const action = parseProposedAction(value.action)
  if (
    action === undefined ||
    (action?.toolName === 'cancel_order' && value.intent !== 'CANCEL_ORDER')
  ) {
    return null
  }

  return {
    reply: value.reply.trim(),
    intent: value.intent,
    language: value.language,
    sentiment: value.sentiment,
    answered: value.answered,
    action,
  }
}

function getApiErrorDetails(value: unknown): ChatApiErrorDetails | null {
  if (
    !isRecord(value) ||
    !isRecord(value.error) ||
    typeof value.error.code !== 'string' ||
    typeof value.error.message !== 'string' ||
    value.error.message.trim() === ''
  ) {
    return null
  }
  return { code: value.error.code, message: value.error.message }
}

async function fetchWithTimeout<T>(
  fetcher: typeof fetch,
  url: string,
  options: RequestInit,
  timeoutMs: number,
  timeoutMessage: string,
  readResponse: (response: Response) => Promise<T>,
): Promise<T> {
  const controller = new AbortController()
  let timeoutId: ReturnType<typeof setTimeout> | undefined
  const request = Promise.resolve().then(async () =>
    readResponse(
      await fetcher(url, { ...options, signal: controller.signal }),
    ),
  )
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      controller.abort()
      reject(new ChatApiError('REQUEST_TIMEOUT', timeoutMessage))
    }, timeoutMs)
  })

  try {
    return await Promise.race([request, timeout])
  } finally {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId)
    }
  }
}

export async function checkChatServiceStatus(
  fetcher: typeof fetch = globalThis.fetch,
): Promise<ChatServiceStatus> {
  try {
    const result = await fetchWithTimeout(
      fetcher,
      '/api/status',
      { method: 'GET', headers: { Accept: 'application/json' } },
      STATUS_REQUEST_TIMEOUT_MS,
      'The AI service status check timed out.',
      async (response) => {
        if (
          !response.ok ||
          !response.headers
            .get('content-type')
            ?.toLowerCase()
            .includes('application/json')
        ) {
          return { response, body: null, bodyUnreadable: false }
        }
        try {
          return {
            response,
            body: await response.json(),
            bodyUnreadable: false,
          }
        } catch {
          return { response, body: null, bodyUnreadable: true }
        }
      },
    )
    const { response, body, bodyUnreadable } = result

    if (response.status === 404) {
      return {
        state: 'unavailable',
        message:
          'The status endpoint is unavailable here. Vite does not serve Vercel API functions locally.',
      }
    }

    if (!response.ok) {
      return {
        state: 'unavailable',
        message: `The AI service status could not be checked (${response.status}).`,
      }
    }

    if (bodyUnreadable) {
      return {
        state: 'unavailable',
        message: 'The AI service returned an unreadable status response.',
      }
    }

    if (body === null) {
      return {
        state: 'unavailable',
        message:
          'The status endpoint did not return JSON. Vite does not serve Vercel API functions locally.',
      }
    }

    if (
      !isRecord(body) ||
      body.success !== true ||
      !hasOnlyKeys(body, ['success', 'data']) ||
      !isRecord(body.data) ||
      !hasOnlyKeys(body.data, ['provider', 'configured']) ||
      body.data.provider !== 'Gemini' ||
      typeof body.data.configured !== 'boolean'
    ) {
      return {
        state: 'unavailable',
        message: 'The AI service returned an invalid status response.',
      }
    }

    return body.data.configured
      ? {
          state: 'configured',
          message: 'Gemini is configured on the server.',
        }
      : {
          state: 'missing',
          message:
            'Gemini is not configured. Add GEMINI_API_KEY to the server environment.',
        }
  } catch (error) {
    return {
      state: 'unavailable',
      message:
        error instanceof ChatApiError
          ? error.message
          : 'The AI service status could not be checked. Check the connection and retry.',
    }
  }
}

export async function sendChatMessage(
  messages: ChatMessage[],
  settings: ChatSettings,
  fetcher: typeof fetch = globalThis.fetch,
  timeoutMs = CHAT_REQUEST_TIMEOUT_MS,
): Promise<AgentReply> {
  let result: {
    response: Response
    body: unknown
    bodyUnreadable: boolean
  }
  try {
    result = await fetchWithTimeout(
      fetcher,
      '/api/chat',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: messages.slice(-MAX_CHAT_MESSAGES),
          settings,
        }),
      },
      timeoutMs,
      'The chat service took too long to respond. Check the connection and retry your message.',
      async (response) => {
        if (response.status === 404) {
          return { response, body: null, bodyUnreadable: false }
        }
        try {
          return {
            response,
            body: await response.json(),
            bodyUnreadable: false,
          }
        } catch {
          return { response, body: null, bodyUnreadable: true }
        }
      },
    )
  } catch (error) {
    if (error instanceof ChatApiError) {
      throw error
    }
    throw new ChatApiError(
      'NETWORK_UNAVAILABLE',
      'Could not reach the chat service. Check the connection and try again.',
    )
  }

  const { response, body: responseBody, bodyUnreadable } = result

  if (response.status === 404) {
    throw new ChatApiError(
      'API_UNAVAILABLE',
      'The chat API is not running. Vite does not serve the Vercel function locally.',
    )
  }

  if (!response.ok) {
    const error = getApiErrorDetails(responseBody)
    throw new ChatApiError(
      error?.code ?? 'HTTP_ERROR',
      error?.message ?? `The chat service returned an error (${response.status}).`,
    )
  }

  if (bodyUnreadable) {
    throw new ChatApiError(
      'INVALID_RESPONSE',
      'The chat service returned an unreadable response.',
    )
  }

  if (
    !isRecord(responseBody) ||
    responseBody.success !== true ||
    !hasOnlyKeys(responseBody, ['success', 'data'])
  ) {
    throw new ChatApiError(
      'INVALID_RESPONSE',
      'The chat service returned an invalid response.',
    )
  }

  const agentReply = parseAgentReply(responseBody.data)
  if (!agentReply) {
    throw new ChatApiError(
      'INVALID_AGENT_REPLY',
      'The chat service returned an invalid agent reply.',
    )
  }

  return agentReply
}
