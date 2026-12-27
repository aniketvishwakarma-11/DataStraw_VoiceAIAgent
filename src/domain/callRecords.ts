import type { ChatActionMetadata } from './chatActions.ts'
import type {
  CallLanguage,
  CallRecord,
  CallTranscriptEntry,
  HandoffRecord,
  VoiceSettings,
} from './types.ts'

export function createCallRecordDraft(
  callId: string,
  startedAt: string,
  voiceSettings: VoiceSettings,
): CallRecord {
  return {
    callId,
    customerIntent: 'UNKNOWN',
    customerVerified: false,
    resolutionStatus: 'IN_PROGRESS',
    toolsUsed: [],
    handedOffToHuman: false,
    language: voiceSettings.language === 'Auto-detect'
      ? 'Unknown'
      : voiceSettings.language,
    customerSentiment: 'UNKNOWN',
    voiceSettings: { ...voiceSettings },
    callSummary: '',
    transcript: [],
    startedAt,
  }
}

export function appendCallTranscriptEntry(
  record: CallRecord,
  speaker: CallTranscriptEntry['speaker'],
  text: string,
  timestamp: string,
): CallRecord {
  const entryText = text.trim()
  if (entryText === '') {
    return record
  }

  const transcript = [
    ...record.transcript,
    {
      id: `${record.callId}-entry-${record.transcript.length + 1}`,
      speaker,
      text: entryText,
      timestamp,
    },
  ]

  return {
    ...record,
    transcript,
    language: inferCallLanguage(record.language, transcript),
  }
}

export function applyCallActionMetadata(
  record: CallRecord,
  metadata: ChatActionMetadata,
  handoff: HandoffRecord | null,
): CallRecord {
  const toolsUsed =
    metadata.toolUsed && !record.toolsUsed.includes(metadata.toolUsed)
      ? [...record.toolsUsed, metadata.toolUsed]
      : record.toolsUsed
  const usedTool = metadata.toolUsed !== null
  const isSameTopic = metadata.intent === record.customerIntent
  // A handoff stays open for the manager whatever is discussed after it, and
  // a side question does not settle an order request that is still open.
  const resolutionStatus = handoff || record.handedOffToHuman
    ? 'HANDED_OFF'
    : metadata.resolved &&
        (usedTool || isSameTopic || record.resolutionStatus !== 'UNRESOLVED')
      ? 'RESOLVED'
      : metadata.toolUsed
        ? 'UNRESOLVED'
        : record.resolutionStatus
  const orderId =
    metadata.orderId ?? handoff?.orderId ?? record.orderId

  return {
    ...record,
    ...(orderId ? { orderId } : {}),
    customerIntent: chooseIntent(record, metadata),
    customerVerified:
      record.customerVerified || metadata.customerVerified,
    resolutionStatus,
    toolsUsed,
    handedOffToHuman: record.handedOffToHuman || handoff !== null,
    ...(handoff ? { handoff } : {}),
    language: metadata.language ?? record.language,
    customerSentiment:
      metadata.sentiment && metadata.sentiment !== 'UNKNOWN'
        ? metadata.sentiment
        : record.customerSentiment,
  }
}

/** The reason for the call: small talk never replaces it, a tool turn wins. */
function chooseIntent(
  record: CallRecord,
  { intent, toolUsed }: ChatActionMetadata,
): CallRecord['customerIntent'] {
  if (intent === 'UNKNOWN') {
    return record.customerIntent
  }
  if (record.customerIntent === 'UNKNOWN' || record.customerIntent === 'OTHER') {
    return intent
  }
  const isWeaker =
    intent === 'OTHER' || (toolUsed === null && record.toolsUsed.length > 0)
  return isWeaker ? record.customerIntent : intent
}

export function finalizeCallRecord(
  record: CallRecord,
  endedAt: string,
  voiceSettings: VoiceSettings,
): CallRecord {
  const lastTranscriptTimestamp = record.transcript.at(-1)?.timestamp
  const finalEndedAt =
    lastTranscriptTimestamp &&
    Date.parse(lastTranscriptTimestamp) > Date.parse(endedAt)
      ? lastTranscriptTimestamp
      : endedAt
  const completedRecord: CallRecord = {
    ...record,
    resolutionStatus:
      record.resolutionStatus === 'IN_PROGRESS'
        ? 'UNRESOLVED'
        : record.resolutionStatus,
    language: inferCallLanguage(record.language, record.transcript),
    voiceSettings: { ...voiceSettings },
    endedAt: finalEndedAt,
    callSummary: '',
  }

  return {
    ...completedRecord,
    callSummary: summarizeCall(completedRecord),
  }
}

function inferCallLanguage(
  currentLanguage: CallLanguage,
  transcript: readonly CallTranscriptEntry[],
): CallLanguage {
  if (currentLanguage !== 'Unknown') {
    return currentLanguage
  }
  return transcript.some((entry) => /[\u0900-\u097f]/u.test(entry.text))
    ? 'Hindi'
    : 'Unknown'
}

function truncateSummaryPart(text: string): string {
  const trimmed = text.trim()
  return trimmed.length > 180 ? `${trimmed.slice(0, 177)}...` : trimmed
}

function summarizeCall(record: CallRecord): string {
  const customerRequest = record.transcript.find(
    (entry) => entry.speaker === 'customer',
  )?.text
  // Skip silence check-ins and goodbyes, which follow the real answer.
  const lastCustomerIndex = record.transcript.findLastIndex(
    (entry) => entry.speaker === 'customer',
  )
  const lastReply = record.transcript
    .slice(lastCustomerIndex + 1)
    .find((entry) => entry.speaker === 'aria')?.text
  const requestSummary = customerRequest
    ? `Customer asked: "${truncateSummaryPart(customerRequest)}".`
    : 'No customer message was captured.'
  const replySummary = lastReply
    ? `Aria replied: "${truncateSummaryPart(lastReply)}".`
    : 'Aria did not provide a reply.'
  const outcome =
    record.resolutionStatus === 'HANDED_OFF'
      ? 'A simulated handoff was prepared.'
      : record.resolutionStatus === 'RESOLVED'
        ? record.toolsUsed.includes('cancel_order')
          ? 'The verified order action was completed.'
          : record.toolsUsed.includes('get_order_details')
            ? 'Verified order details were shared.'
            : 'The support question was answered.'
        : 'No completed resolution was recorded.'
  const order = record.orderId ? ` Order: ${record.orderId}.` : ''

  return `${requestSummary} ${replySummary}${order} ${outcome}`
}
