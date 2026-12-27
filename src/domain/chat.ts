import type {
  CallLanguage,
  CustomerIntent,
  CustomerSentiment,
  ReplyLanguage,
  ReplyLength,
  VoiceTone,
} from './types.ts'

export const MAX_CHAT_MESSAGES = 16
export const MAX_CHAT_MESSAGE_LENGTH = 2000

export const REPLY_LANGUAGES: readonly ReplyLanguage[] = [
  'English',
  'Hindi',
  'Hinglish',
]
export const CUSTOMER_SENTIMENTS: readonly CustomerSentiment[] = [
  'POSITIVE',
  'NEUTRAL',
  'NEGATIVE',
  'UNKNOWN',
]

export interface ChatMessage {
  role: 'user' | 'assistant'
  text: string
}

export interface ChatSettings {
  tone: VoiceTone
  language: CallLanguage | 'Auto-detect'
  replyLength: ReplyLength
  customInstructions: string
}

export interface ChatInput {
  messages: ChatMessage[]
  settings: ChatSettings
}

export type ProposedAction =
  | {
      toolName: 'get_order_details'
      arguments: { orderId: string; phoneLastFour: string }
    }
  | {
      toolName: 'cancel_order'
      arguments: {
        orderId: string
        phoneLastFour: string
        customerConfirmed: true
      }
    }
  | {
      toolName: 'transfer_to_human'
      arguments: {
        customerName?: string
        orderId?: string
        phoneLastFour?: string
        reason: string
        summary: string
      }
    }

export interface AgentReply {
  reply: string
  intent: CustomerIntent
  language: ReplyLanguage
  sentiment: CustomerSentiment
  /** False when the reply only asks for something or could not help. */
  answered: boolean
  action: ProposedAction | null
}
