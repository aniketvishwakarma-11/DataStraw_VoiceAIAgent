import assert from 'node:assert/strict'
import test from 'node:test'
import {
  applyCallActionMetadata,
  appendCallTranscriptEntry,
  createCallRecordDraft,
  finalizeCallRecord,
} from '../src/domain/callRecords.ts'
import { DEFAULT_VOICE_SETTINGS } from '../src/data/voiceSettingsStore.ts'

const startTime = '2026-03-01T10:00:00.000Z'
const endTime = '2026-03-01T10:02:00.000Z'

function createDraft(language = 'English') {
  return createCallRecordDraft('CALL-test', startTime, {
    ...DEFAULT_VOICE_SETTINGS,
    language,
  })
}

test('records timestamped customer and Aria entries and infers Hindi script', () => {
  let record = createDraft('Auto-detect')
  record = appendCallTranscriptEntry(
    record,
    'customer',
    'मेरा ऑर्डर कहाँ है?',
    startTime,
  )
  record = appendCallTranscriptEntry(
    record,
    'aria',
    'कृपया ऑर्डर आईडी बताएं।',
    endTime,
  )

  assert.equal(record.language, 'Hindi')
  assert.deepEqual(
    record.transcript.map(({ speaker, timestamp }) => ({ speaker, timestamp })),
    [
      { speaker: 'customer', timestamp: startTime },
      { speaker: 'aria', timestamp: endTime },
    ],
  )
})

test('tracks a verified lookup, then finalizes a resolved structured record', () => {
  let record = createDraft()
  record = appendCallTranscriptEntry(
    record,
    'customer',
    'Where is order ORD-103?',
    startTime,
  )
  record = applyCallActionMetadata(
    record,
    {
      intent: 'ORDER_STATUS',
      toolUsed: 'get_order_details',
      orderId: 'ORD-103',
      customerVerified: true,
      resolved: true,
    },
    null,
  )
  record = appendCallTranscriptEntry(
    record,
    'aria',
    'I verified ORD-103. It is Processing.',
    endTime,
  )

  const completed = finalizeCallRecord(
    record,
    endTime,
    { ...DEFAULT_VOICE_SETTINGS, speed: 1.2 },
  )

  assert.equal(completed.customerIntent, 'ORDER_STATUS')
  assert.equal(completed.orderId, 'ORD-103')
  assert.equal(completed.customerVerified, true)
  assert.equal(completed.resolutionStatus, 'RESOLVED')
  assert.deepEqual(completed.toolsUsed, ['get_order_details'])
  assert.equal(completed.language, 'English')
  assert.equal(completed.voiceSettings.speed, 1.2)
  assert.match(completed.callSummary, /Order: ORD-103/)
  assert.equal(completed.endedAt, endTime)
})

test('records a verified cancellation only after the completed action', () => {
  let record = appendCallTranscriptEntry(
    createDraft(),
    'customer',
    'Please cancel ORD-103.',
    startTime,
  )
  record = applyCallActionMetadata(
    record,
    {
      intent: 'CANCEL_ORDER',
      toolUsed: 'get_order_details',
      orderId: 'ORD-103',
      customerVerified: true,
      resolved: false,
    },
    null,
  )
  record = appendCallTranscriptEntry(
    record,
    'aria',
    'The order is Processing. Please confirm cancellation.',
    endTime,
  )
  record = applyCallActionMetadata(
    record,
    {
      intent: 'CANCEL_ORDER',
      toolUsed: 'cancel_order',
      orderId: 'ORD-103',
      customerVerified: true,
      resolved: true,
    },
    null,
  )
  record = appendCallTranscriptEntry(
    record,
    'aria',
    'Order ORD-103 has been cancelled.',
    endTime,
  )

  const completed = finalizeCallRecord(
    record,
    endTime,
    DEFAULT_VOICE_SETTINGS,
  )

  assert.equal(completed.resolutionStatus, 'RESOLVED')
  assert.equal(completed.customerVerified, true)
  assert.deepEqual(completed.toolsUsed, [
    'get_order_details',
    'cancel_order',
  ])
})

test('records handoff as handed off and does not claim verification', () => {
  let record = appendCallTranscriptEntry(
    createDraft(),
    'customer',
    'Please connect me to a person.',
    startTime,
  )
  record = applyCallActionMetadata(
    record,
    {
      intent: 'UNKNOWN',
      toolUsed: 'transfer_to_human',
      customerVerified: false,
      resolved: false,
    },
    {
      reason: 'Customer requested a human',
      summary: 'Customer needs a support teammate.',
      createdAt: endTime,
    },
  )

  const completed = finalizeCallRecord(
    record,
    endTime,
    DEFAULT_VOICE_SETTINGS,
  )

  assert.equal(completed.resolutionStatus, 'HANDED_OFF')
  assert.equal(completed.handedOffToHuman, true)
  assert.equal(completed.customerVerified, false)
  assert.deepEqual(completed.toolsUsed, ['transfer_to_human'])
  assert.match(completed.callSummary, /simulated handoff/)
})

test('leaves interrupted, unanswered calls unresolved and deduplicates tools', () => {
  let record = appendCallTranscriptEntry(
    createDraft(),
    'customer',
    'Please cancel my order.',
    startTime,
  )
  const lookupMetadata = {
    intent: 'CANCEL_ORDER',
    toolUsed: 'get_order_details',
    orderId: 'ORD-103',
    customerVerified: true,
    resolved: false,
  }
  record = applyCallActionMetadata(record, lookupMetadata, null)
  record = applyCallActionMetadata(record, lookupMetadata, null)

  const completed = finalizeCallRecord(
    record,
    endTime,
    DEFAULT_VOICE_SETTINGS,
  )

  assert.equal(completed.resolutionStatus, 'UNRESOLVED')
  assert.deepEqual(completed.toolsUsed, ['get_order_details'])
  assert.match(completed.callSummary, /No completed resolution/)
})

test('keeps the recorded end time after a reply that finishes during hangup', () => {
  const replyTime = '2026-03-01T10:00:02.000Z'
  const record = appendCallTranscriptEntry(
    appendCallTranscriptEntry(
      createDraft(),
      'customer',
      'Where is my order?',
      startTime,
    ),
    'aria',
    'Please share your order details.',
    replyTime,
  )

  const completed = finalizeCallRecord(
    record,
    '2026-03-01T10:00:01.000Z',
    DEFAULT_VOICE_SETTINGS,
  )

  assert.equal(completed.endedAt, replyTime)
})

const turn = (intent, extra = {}) => ({
  intent,
  toolUsed: null,
  customerVerified: false,
  resolved: false,
  ...extra,
})
const handoffRecord = {
  customerName: 'Ananya Patel',
  orderId: 'ORD-103',
  reason: 'Customer reported a damaged or defective product.',
  summary: 'Bottle arrived broken.',
  createdAt: startTime,
}

test('small talk and side questions do not replace the reason for the call', () => {
  let record = applyCallActionMetadata(
    createDraft(),
    turn('CANCEL_ORDER', { toolUsed: 'cancel_order', resolved: true }),
    null,
  )
  record = applyCallActionMetadata(record, turn('OTHER'), null)
  record = applyCallActionMetadata(record, turn('SHIPPING', { resolved: true }), null)
  assert.equal(record.customerIntent, 'CANCEL_ORDER')
  assert.equal(record.resolutionStatus, 'RESOLVED')
})

test('a handoff stays open and keeps its details for the manager', () => {
  let record = applyCallActionMetadata(
    createDraft(),
    turn('DAMAGED_ITEM', { toolUsed: 'transfer_to_human' }),
    handoffRecord,
  )
  record = applyCallActionMetadata(record, turn('SHIPPING', { resolved: true }), null)
  assert.equal(record.resolutionStatus, 'HANDED_OFF')
  assert.equal(record.customerIntent, 'DAMAGED_ITEM')
  assert.deepEqual(record.handoff, handoffRecord)
})

test('a side answer does not settle an open order request, keeping the order does', () => {
  const open = applyCallActionMetadata(
    createDraft(),
    turn('CANCEL_ORDER', { toolUsed: 'get_order_details' }),
    null,
  )
  const side = applyCallActionMetadata(open, turn('SHIPPING', { resolved: true }), null)
  const declined = applyCallActionMetadata(open, turn('CANCEL_ORDER', { resolved: true }), null)
  assert.equal(side.resolutionStatus, 'UNRESOLVED')
  assert.equal(declined.resolutionStatus, 'RESOLVED')
})
