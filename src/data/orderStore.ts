import { SAMPLE_ORDERS } from './sampleOrders.ts'
import type { Order, OrderStatus } from '../domain/types.ts'

export const ORDER_STORAGE_KEY = 'aura-demo-order-statuses'

const ORDER_STATUSES: readonly OrderStatus[] = [
  'Processing',
  'Shipped',
  'Out for Delivery',
  'Delivered',
  'Cancelled',
]

export type OrderStorageErrorCode =
  | 'STORAGE_UNAVAILABLE'
  | 'STORAGE_READ_FAILED'
  | 'INVALID_SAVED_DATA'
  | 'INVALID_ORDER_DATA'
  | 'STORAGE_WRITE_FAILED'
  | 'STORAGE_RESET_FAILED'

export interface OrderStorageError {
  code: OrderStorageErrorCode
  message: string
}

export interface OrderStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export interface OrderStoreState {
  orders: Order[]
  error: OrderStorageError | null
}

export type OrderStorageResult =
  | { success: true }
  | { success: false; error: OrderStorageError }

function originalOrders(): Order[] {
  return SAMPLE_ORDERS.map((order) => ({ ...order }))
}

function resolveStorage(
  storage: OrderStorage | null | undefined,
): OrderStorage | null {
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

function isOrderStatus(value: unknown): value is OrderStatus {
  return (
    typeof value === 'string' &&
    ORDER_STATUSES.some((status) => status === value)
  )
}

function isSavedStatusMap(value: unknown): value is Record<string, OrderStatus> {
  if (!isRecord(value)) {
    return false
  }

  return Object.entries(value).every(
    ([orderId, status]) =>
      SAMPLE_ORDERS.some((order) => order.id === orderId) &&
      isOrderStatus(status),
  )
}

function errorState(
  error: OrderStorageError,
): OrderStoreState {
  return { orders: originalOrders(), error }
}

export function loadDemoOrders(
  storage?: OrderStorage | null,
): OrderStoreState {
  const resolvedStorage = resolveStorage(storage)
  if (!resolvedStorage) {
    return errorState({
      code: 'STORAGE_UNAVAILABLE',
      message:
        'Browser storage is unavailable. Original sample orders are shown; changes may not survive a refresh.',
    })
  }

  let serialized: string | null
  try {
    serialized = resolvedStorage.getItem(ORDER_STORAGE_KEY)
  } catch {
    return errorState({
      code: 'STORAGE_READ_FAILED',
      message:
        'Saved demo orders could not be read. Original orders are shown; use Reset demo data to clear the saved copy.',
    })
  }

  if (serialized === null) {
    return { orders: originalOrders(), error: null }
  }

  let savedStatuses: unknown
  try {
    savedStatuses = JSON.parse(serialized)
  } catch {
    return errorState({
      code: 'INVALID_SAVED_DATA',
      message:
        'Saved demo order data is unreadable. Original orders are shown; use Reset demo data to start fresh.',
    })
  }

  if (!isSavedStatusMap(savedStatuses)) {
    return errorState({
      code: 'INVALID_SAVED_DATA',
      message:
        'Saved demo order data is invalid. Original orders are shown; use Reset demo data to start fresh.',
    })
  }

  const orders = originalOrders().map((order) => ({
    ...order,
    status: savedStatuses[order.id] ?? order.status,
  }))

  return { orders, error: null }
}

export function persistDemoOrders(
  orders: readonly Order[],
  storage?: OrderStorage | null,
): OrderStorageResult {
  const resolvedStorage = resolveStorage(storage)
  if (!resolvedStorage) {
    return {
      success: false,
      error: {
        code: 'STORAGE_UNAVAILABLE',
        message:
          'Browser storage is unavailable. Order changes cannot be saved.',
      },
    }
  }

  const uniqueIds = new Set(orders.map((order) => order.id))
  const hasValidOrders =
    orders.length === SAMPLE_ORDERS.length &&
    uniqueIds.size === SAMPLE_ORDERS.length &&
    SAMPLE_ORDERS.every((sample) =>
      orders.some(
        (order) => order.id === sample.id && isOrderStatus(order.status),
      ),
    )

  if (!hasValidOrders) {
    return {
      success: false,
      error: {
        code: 'INVALID_ORDER_DATA',
        message: 'The current demo orders are incomplete or invalid.',
      },
    }
  }

  const statuses = Object.fromEntries(
    orders.map((order) => [order.id, order.status]),
  )

  try {
    resolvedStorage.setItem(ORDER_STORAGE_KEY, JSON.stringify(statuses))
  } catch {
    return {
      success: false,
      error: {
        code: 'STORAGE_WRITE_FAILED',
        message:
          'Demo orders could not be saved. Changes may be lost after a refresh.',
      },
    }
  }

  return { success: true }
}

export function resetDemoOrders(
  storage?: OrderStorage | null,
): OrderStoreState {
  const resolvedStorage = resolveStorage(storage)
  if (!resolvedStorage) {
    return errorState({
      code: 'STORAGE_UNAVAILABLE',
      message:
        'Browser storage is unavailable. Original orders are shown for this session only.',
    })
  }

  try {
    resolvedStorage.removeItem(ORDER_STORAGE_KEY)
  } catch {
    return errorState({
      code: 'STORAGE_RESET_FAILED',
      message:
        'Saved demo orders could not be cleared. Original orders are shown for this session only.',
    })
  }

  return { orders: originalOrders(), error: null }
}
