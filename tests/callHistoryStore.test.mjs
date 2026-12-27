import assert from 'node:assert/strict'
import test from 'node:test'
import {
  CALL_HISTORY_STORAGE_KEY,
  MAX_SAVED_CALLS,
  loadCallHistory,
  persistCallHistory,
} from '../src/data/callHistoryStore.ts'
import { DEFAULT_VOICE_SETTINGS } from '../src/data/voiceSettingsStore.ts'

function createStorage(initialValues = {}) {
  const values = new Map(Object.entries(initialValues))
  return {
    getItem(key) {
      return values.get(key) ?? null
    },
    setItem(key, value) {
      values.set(key, value)
    },
  }
}

function createCallRecord(index = 1) {
  const startedAt = `2026-01-01T00:00:${String(index % 60).padStart(2, '0')}.000Z`
  const endedAt = new Date(Date.parse(startedAt) + 10_000).toISOString()
  return {
    callId: `CALL-${index}`,
    customerIntent: 'SHIPPING',
    customerVerified: false,
    resolutionStatus: 'UNRESOLVED',
    toolsUsed: [],
    handedOffToHuman: false,
    language: 'English',
    customerSentiment: 'UNKNOWN',
    voiceSettings: { ...DEFAULT_VOICE_SETTINGS },
    callSummary: 'Customer asked about shipping. No order action was required.',
    transcript: [
      {
        id: `CALL-${index}-entry-1`,
        speaker: 'customer',
        text: 'How does shipping work?',
        timestamp: startedAt,
      },
      {
        id: `CALL-${index}-entry-2`,
        speaker: 'aria',
        text: 'Orders over Rs. 499 ship free.',
        timestamp: endedAt,
      },
    ],
    startedAt,
    endedAt,
  }
}

test('loads empty history when no completed calls are saved', () => {
  assert.deepEqual(loadCallHistory(createStorage()), {
    records: [],
    error: null,
  })
})

test('persists validated call records and reloads them', () => {
  const storage = createStorage()
  const records = [createCallRecord(1), createCallRecord(2)]

  assert.deepEqual(persistCallHistory(records, storage), {
    success: true,
    records,
  })
  assert.deepEqual(loadCallHistory(storage), { records, error: null })
})

test('keeps only the 50 newest records', () => {
  const storage = createStorage()
  const records = Array.from({ length: MAX_SAVED_CALLS + 1 }, (_, index) =>
    createCallRecord(index + 1),
  )

  const saveResult = persistCallHistory(records, storage)

  assert.equal(saveResult.success, true)
  assert.equal(saveResult.records.length, MAX_SAVED_CALLS)
  assert.equal(saveResult.records[0].callId, 'CALL-1')
  assert.equal(
    JSON.parse(storage.getItem(CALL_HISTORY_STORAGE_KEY)).length,
    MAX_SAVED_CALLS,
  )
})

test('rejects malformed or in-progress data instead of presenting it as history', () => {
  const storage = createStorage({
    [CALL_HISTORY_STORAGE_KEY]: JSON.stringify([
      {
        ...createCallRecord(),
        resolutionStatus: 'IN_PROGRESS',
      },
    ]),
  })

  assert.deepEqual(loadCallHistory(storage), {
    records: [],
    error: {
      code: 'INVALID_SAVED_DATA',
      message:
        'Saved call history is invalid. No history was loaded; a new saved call can replace it.',
    },
  })
  assert.equal(
    persistCallHistory(
      [{ ...createCallRecord(), transcript: [] }],
      createStorage(),
    ).success,
    false,
  )
})

test('reports storage read, write, and unavailable errors explicitly', () => {
  const readFailure = {
    getItem() {
      throw new Error('read denied')
    },
    setItem() {},
  }
  const writeFailure = {
    getItem() {
      return null
    },
    setItem() {
      throw new Error('quota exceeded')
    },
  }

  assert.equal(loadCallHistory(readFailure).error?.code, 'STORAGE_READ_FAILED')
  assert.equal(
    persistCallHistory([createCallRecord()], writeFailure).error?.code,
    'STORAGE_WRITE_FAILED',
  )
  assert.equal(
    loadCallHistory(null).error?.code,
    'STORAGE_UNAVAILABLE',
  )
})

test('keeps handoff details and rejects a malformed handoff', () => {
  const storage = createStorage()
  const handoff = {
    orderId: 'ORD-103',
    reason: 'Damaged product.',
    summary: 'Bottle arrived broken.',
    createdAt: '2026-01-01T00:00:05.000Z',
  }
  const record = { ...createCallRecord(1), handedOffToHuman: true, handoff }
  assert.equal(persistCallHistory([record], storage).success, true)
  assert.deepEqual(loadCallHistory(storage).records[0].handoff, handoff)

  const malformed = { ...record, handoff: { reason: 5 } }
  assert.equal(persistCallHistory([malformed], storage).success, false)
})
