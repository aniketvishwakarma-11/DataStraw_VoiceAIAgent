import type { CallRecord, CustomerIntent } from './types.ts'

export interface CallReasonCount {
  intent: CustomerIntent
  count: number
}

export interface ManagerDashboardMetrics {
  callsHandled: number
  resolvedCalls: number
  resolutionRatePercent: number | null
  topReasons: CallReasonCount[]
  followUpCalls: CallRecord[]
}

const FOLLOW_UP_STATUSES = new Set(['UNRESOLVED', 'HANDED_OFF'])

export function getManagerDashboardMetrics(
  records: readonly CallRecord[],
): ManagerDashboardMetrics {
  const reasons = new Map<CustomerIntent, number>()
  let resolvedCalls = 0
  const followUpCalls: CallRecord[] = []

  for (const record of records) {
    reasons.set(
      record.customerIntent,
      (reasons.get(record.customerIntent) ?? 0) + 1,
    )
    if (record.resolutionStatus === 'RESOLVED') {
      resolvedCalls += 1
    }
    if (FOLLOW_UP_STATUSES.has(record.resolutionStatus)) {
      followUpCalls.push(record)
    }
  }

  const topReasons = [...reasons.entries()]
    .map(([intent, count]) => ({ intent, count }))
    .sort(
      (left, right) =>
        right.count - left.count || left.intent.localeCompare(right.intent),
    )
    .slice(0, 3)

  return {
    callsHandled: records.length,
    resolvedCalls,
    resolutionRatePercent:
      records.length === 0
        ? null
        : Math.round((resolvedCalls / records.length) * 100),
    topReasons,
    followUpCalls,
  }
}
