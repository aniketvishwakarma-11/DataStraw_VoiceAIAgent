export type OrderStatus =
  | 'Processing'
  | 'Shipped'
  | 'Out for Delivery'
  | 'Delivered'
  | 'Cancelled'

export type PaymentMethod = 'Prepaid' | 'COD'

export interface Order {
  id: string
  customerName: string
  phoneLastFour: string
  item: string
  valueRupees: number
  paymentMethod: PaymentMethod
  status: OrderStatus
  notes: string
  daysSinceDelivery?: number
}

export type TranscriptSpeaker = 'customer' | 'aria'

export interface CallTranscriptEntry {
  id: string
  speaker: TranscriptSpeaker
  text: string
  timestamp: string
}

export type CustomerIntent =
  | 'ORDER_STATUS'
  | 'CANCEL_ORDER'
  | 'RETURN'
  | 'DAMAGED_ITEM'
  | 'SHIPPING'
  | 'CASH_ON_DELIVERY'
  | 'DISCOUNT'
  | 'MEDICAL_ADVICE'
  | 'OTHER'
  | 'UNKNOWN'

export type ResolutionStatus =
  | 'IN_PROGRESS'
  | 'RESOLVED'
  | 'UNRESOLVED'
  | 'HANDED_OFF'

export type ReplyLanguage = 'English' | 'Hindi' | 'Hinglish'

export type CallLanguage = 'English' | 'Hindi' | 'Hinglish' | 'Unknown'

export type CustomerSentiment = 'POSITIVE' | 'NEUTRAL' | 'NEGATIVE' | 'UNKNOWN'

export type VoiceTone = 'Friendly' | 'Formal' | 'Empathetic'

export type ReplyLength = 'Short' | 'Detailed'

export type LanguagePreference = 'Auto-detect' | CallLanguage

export type VoiceLanguagePreference =
  | 'Auto-detect'
  | 'English'
  | 'Hindi'
  | 'Hinglish'

export interface VoiceSettings {
  speed: number
  tone: VoiceTone
  voiceId: string
  language: VoiceLanguagePreference
  replyLength: ReplyLength
  customInstructions: string
}

export type ToolName =
  | 'get_order_details'
  | 'cancel_order'
  | 'transfer_to_human'

export type ToolErrorCode =
  | 'INVALID_INPUT'
  | 'MISSING_ORDER_ID'
  | 'MISSING_PHONE_LAST_FOUR'
  | 'ORDER_LOOKUP_FAILED'
  | 'CONFIRMATION_REQUIRED'
  | 'CANCELLATION_NOT_ALLOWED'
  | 'MISSING_HANDOFF_REASON'
  | 'MISSING_HANDOFF_SUMMARY'

export interface ToolError {
  code: ToolErrorCode
  message: string
}

export type ToolResult<T> =
  | { success: true; data: T }
  | { success: false; error: ToolError }

export type OrderDetails = Omit<Order, 'phoneLastFour'>

export interface OrderVerificationInput {
  orderId: string
  phoneLastFour: string
}

export interface CancelOrderInput extends OrderVerificationInput {
  customerConfirmed: boolean
}

export interface TransferToHumanInput {
  customerName?: string
  orderId?: string
  reason: string
  summary: string
}

export interface HandoffRecord {
  customerName?: string
  orderId?: string
  reason: string
  summary: string
  createdAt: string
}

export interface CallRecord {
  callId: string
  customerIntent: CustomerIntent
  orderId?: string
  customerVerified: boolean
  resolutionStatus: ResolutionStatus
  toolsUsed: ToolName[]
  handedOffToHuman: boolean
  handoff?: HandoffRecord
  language: CallLanguage
  customerSentiment: CustomerSentiment
  voiceSettings: VoiceSettings
  callSummary: string
  transcript: CallTranscriptEntry[]
  startedAt: string
  endedAt?: string
}
