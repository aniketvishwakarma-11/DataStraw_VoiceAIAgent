import assert from 'node:assert/strict'
import test from 'node:test'
import { getManagerDashboardMetrics } from '../src/domain/dashboardMetrics.ts'
import { DEFAULT_VOICE_SETTINGS } from '../src/data/voiceSettingsStore.ts'

function callRecord(callId, customerIntent, resolutionStatus) {
  return {
    callId,
    customerIntent,
    customerVerified: false,
    resolutionStatus,
    toolsUsed: [],
    handedOffToHuman: resolutionStatus === 'HANDED_OFF',
    language: 'English',
    customerSentiment: 'UNKNOWN',
    voiceSettings: { ...DEFAULT_VOICE_SETTINGS },
    callSummary: `${callId} summary`,
    transcript: [],
    startedAt: '2026-03-01T10:00:00.000Z',
    endedAt: '2026-03-01T10:01:00.000Z',
  }
}

test('summarizes resolutions, top call reasons, and calls needing follow-up', () => {
  const records = [
    callRecord('CALL-1', 'ORDER_STATUS', 'RESOLVED'),
    callRecord('CALL-2', 'ORDER_STATUS', 'UNRESOLVED'),
    callRecord('CALL-3', 'DAMAGED_ITEM', 'HANDED_OFF'),
    callRecord('CALL-4', 'CANCEL_ORDER', 'RESOLVED'),
    callRecord('CALL-5', 'SHIPPING', 'RESOLVED'),
  ]

  const metrics = getManagerDashboardMetrics(records)

  assert.equal(metrics.callsHandled, 5)
  assert.equal(metrics.resolvedCalls, 3)
  assert.equal(metrics.resolutionRatePercent, 60)
  assert.deepEqual(metrics.topReasons, [
    { intent: 'ORDER_STATUS', count: 2 },
    { intent: 'CANCEL_ORDER', count: 1 },
    { intent: 'DAMAGED_ITEM', count: 1 },
  ])
  assert.deepEqual(
    metrics.followUpCalls.map(({ callId }) => callId),
    ['CALL-2', 'CALL-3'],
  )
})

test('returns an explicit no-data resolution rate for an empty history', () => {
  assert.deepEqual(getManagerDashboardMetrics([]), {
    callsHandled: 0,
    resolvedCalls: 0,
    resolutionRatePercent: null,
    topReasons: [],
    followUpCalls: [],
  })
})
