import type {
  CallRecord,
  CallTranscriptEntry,
  CallLanguage,
  CustomerIntent,
  CustomerSentiment,
  HandoffRecord,
  ResolutionStatus,
  ToolName,
} from '../domain/types.ts'
import { isVoiceSettings } from './voiceSettingsStore.ts'

export const CALL_HISTORY_STORAGE_KEY = 'aura-call-history'
export const MAX_SAVED_CALLS = 50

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
const RESOLUTION_STATUSES: readonly Exclude<
  ResolutionStatus,
  'IN_PROGRESS'
>[] = ['RESOLVED', 'UNRESOLVED', 'HANDED_OFF']
const CALL_LANGUAGES: readonly CallLanguage[] = [
  'English',
  'Hindi',
  'Hinglish',
  'Unknown',
]
const CUSTOMER_SENTIMENTS: readonly CustomerSentiment[] = [
  'POSITIVE',
  'NEUTRAL',
  'NEGATIVE',
  'UNKNOWN',
]
const TOOL_NAMES: readonly ToolName[] = [
  'get_order_details',
  'cancel_order',
  'transfer_to_human',
]
const TRANSCRIPT_SPEAKERS = ['customer', 'aria'] as const
const CALL_RECORD_KEYS = [
  'callId',
  'customerIntent',
  'orderId',
  'customerVerified',
  'resolutionStatus',
  'toolsUsed',
  'handedOffToHuman',
  'handoff',
  'language',
  'customerSentiment',
  'voiceSettings',
  'callSummary',
  'transcript',
  'startedAt',
  'endedAt',
]

export const CALL_HISTORY_ERRORS = {
  storageUnavailable: {
    code: 'STORAGE_UNAVAILABLE',
    message:
      'Browser storage is unavailable. Completed calls cannot be saved on this device.',
  },
  readFailed: {
    code: 'STORAGE_READ_FAILED',
    message: 'Saved call history could not be read.',
  },
  invalidData: {
    code: 'INVALID_SAVED_DATA',
    message:
      'Saved call history is invalid. No history was loaded; a new saved call can replace it.',
  },
  invalidRecord: {
    code: 'INVALID_CALL_RECORD',
    message: 'The completed call record is invalid and was not saved.',
  },
  writeFailed: {
    code: 'STORAGE_WRITE_FAILED',
    message:
      'Call history could not be saved. This call is shown only until the page closes.',
  },
} as const

export type CallHistoryErrorCode =
  (typeof CALL_HISTORY_ERRORS)[keyof typeof CALL_HISTORY_ERRORS]['code']

export interface CallHistoryError {
  code: CallHistoryErrorCode
  message: string
}

export interface CallHistoryStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export interface CallHistoryState {
  records: CallRecord[]
  error: CallHistoryError | null
}

export type CallHistorySaveResult =
  | { success: true; records: CallRecord[] }
  | { success: false; error: CallHistoryError }

function resolveStorage(
  storage: CallHistoryStorage | null | undefined,
): CallHistoryStorage | null {
  if (storage !== undefined) {
    return storage
  }
  if (typeof window === 'undefined') {
    return null
  }

  try {
    return window.localStorage
  } catch {
    return null
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isOneOf<T extends string>(
  value: unknown,
  options: readonly T[],
): value is T {
  return typeof value === 'string' && options.some((option) => option === value)
}

function isTimestamp(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
}

function isTranscriptEntry(value: unknown): value is CallTranscriptEntry {
  if (
    !isRecord(value) ||
    Object.keys(value).length !== 4 ||
    !Object.keys(value).every((key) =>
      ['id', 'speaker', 'text', 'timestamp'].includes(key),
    )
  ) {
    return false
  }

  return (
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    value.id.length <= 180 &&
    isOneOf(value.speaker, TRANSCRIPT_SPEAKERS) &&
    typeof value.text === 'string' &&
    value.text.trim() !== '' &&
    value.text.length <= 2000 &&
    isTimestamp(value.timestamp)
  )
}

function isHandoffRecord(value: unknown): value is HandoffRecord {
  return (
    isRecord(value) &&
    Object.keys(value).every((key) =>
      ['customerName', 'orderId', 'reason', 'summary', 'createdAt'].includes(key),
    ) &&
    (value.customerName === undefined ||
      typeof value.customerName === 'string') &&
    (value.orderId === undefined || typeof value.orderId === 'string') &&
    typeof value.reason === 'string' &&
    typeof value.summary === 'string' &&
    isTimestamp(value.createdAt)
  )
}

function isCompletedCallRecord(value: unknown): value is CallRecord {
  if (
    !isRecord(value) ||
    !Object.keys(value).every((key) => CALL_RECORD_KEYS.includes(key)) ||
    !CALL_RECORD_KEYS.filter(
      (key) => key !== 'orderId' && key !== 'handoff',
    ).every((key) =>
      Object.keys(value).includes(key),
    )
  ) {
    return false
  }

  const transcript = value.transcript
  const toolsUsed = value.toolsUsed
  if (
    typeof value.callId !== 'string' ||
    value.callId.length === 0 ||
    value.callId.length > 150 ||
    !isOneOf(value.customerIntent, CUSTOMER_INTENTS) ||
    (value.orderId !== undefined &&
      (typeof value.orderId !== 'string' ||
        !/^ORD-\d{3}$/.test(value.orderId))) ||
    typeof value.customerVerified !== 'boolean' ||
    !isOneOf(value.resolutionStatus, RESOLUTION_STATUSES) ||
    !Array.isArray(toolsUsed) ||
    toolsUsed.length > TOOL_NAMES.length ||
    !toolsUsed.every((tool) => isOneOf(tool, TOOL_NAMES)) ||
    new Set(toolsUsed).size !== toolsUsed.length ||
    typeof value.handedOffToHuman !== 'boolean' ||
    (value.handoff !== undefined && !isHandoffRecord(value.handoff)) ||
    !isOneOf(value.language, CALL_LANGUAGES) ||
    !isOneOf(value.customerSentiment, CUSTOMER_SENTIMENTS) ||
    !isVoiceSettings(value.voiceSettings) ||
    typeof value.callSummary !== 'string' ||
    value.callSummary.trim() === '' ||
    value.callSummary.length > 1000 ||
    !Array.isArray(transcript) ||
    transcript.length === 0 ||
    !transcript.every(isTranscriptEntry) ||
    !transcript.some((entry) => entry.speaker === 'customer') ||
    !isTimestamp(value.startedAt) ||
    !isTimestamp(value.endedAt) ||
    Date.parse(value.endedAt) < Date.parse(value.startedAt)
  ) {
    return false
  }

  return true
}

function isCompletedCallList(value: unknown): value is CallRecord[] {
  if (!Array.isArray(value)) {
    return false
  }

  const retained = value.slice(0, MAX_SAVED_CALLS)
  if (!retained.every(isCompletedCallRecord)) {
    return false
  }

  return new Set(retained.map((record) => record.callId)).size ===
    retained.length
}

function emptyState(error: CallHistoryError | null = null): CallHistoryState {
  return { records: [], error }
}

export function loadCallHistory(
  storage?: CallHistoryStorage | null,
): CallHistoryState {
  const resolvedStorage = resolveStorage(storage)
  if (!resolvedStorage) {
    return emptyState(CALL_HISTORY_ERRORS.storageUnavailable)
  }

  let serialized: string | null
  try {
    serialized = resolvedStorage.getItem(CALL_HISTORY_STORAGE_KEY)
  } catch {
    return emptyState(CALL_HISTORY_ERRORS.readFailed)
  }

  if (serialized === null) {
    return emptyState()
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(serialized)
  } catch {
    return emptyState(CALL_HISTORY_ERRORS.invalidData)
  }

  if (!isCompletedCallList(parsed)) {
    return emptyState(CALL_HISTORY_ERRORS.invalidData)
  }

  return { records: parsed.slice(0, MAX_SAVED_CALLS), error: null }
}

export function persistCallHistory(
  records: readonly CallRecord[],
  storage?: CallHistoryStorage | null,
): CallHistorySaveResult {
  const resolvedStorage = resolveStorage(storage)
  if (!resolvedStorage) {
    return {
      success: false,
      error: CALL_HISTORY_ERRORS.storageUnavailable,
    }
  }

  const retained = records.slice(0, MAX_SAVED_CALLS)
  if (!isCompletedCallList(retained)) {
    return {
      success: false,
      error: CALL_HISTORY_ERRORS.invalidRecord,
    }
  }

  try {
    resolvedStorage.setItem(
      CALL_HISTORY_STORAGE_KEY,
      JSON.stringify(retained),
    )
  } catch {
    return {
      success: false,
      error: CALL_HISTORY_ERRORS.writeFailed,
    }
  }

  return { success: true, records: retained }
}
