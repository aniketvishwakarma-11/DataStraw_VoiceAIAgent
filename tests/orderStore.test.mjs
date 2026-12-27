import assert from 'node:assert/strict'
import test from 'node:test'
import { SAMPLE_ORDERS } from '../src/data/sampleOrders.ts'
import {
  ORDER_STORAGE_KEY,
  loadDemoOrders,
  persistDemoOrders,
  resetDemoOrders,
} from '../src/data/orderStore.ts'
import { cancel_order } from '../src/domain/orderTools.ts'

class MemoryStorage {
  values = new Map()
  failRead = false
  failWrite = false
  failReset = false

  getItem(key) {
    if (this.failRead) {
      throw new Error('Read failed')
    }
    return this.values.get(key) ?? null
  }

  setItem(key, value) {
    if (this.failWrite) {
      throw new Error('Write failed')
    }
    this.values.set(key, value)
  }

  removeItem(key) {
    if (this.failReset) {
      throw new Error('Reset failed')
    }
    this.values.delete(key)
  }
}

test('first visit loads a fresh copy of the original sample orders', () => {
  const state = loadDemoOrders(new MemoryStorage())

  assert.equal(state.error, null)
  assert.deepEqual(state.orders, SAMPLE_ORDERS)
  assert.notEqual(state.orders, SAMPLE_ORDERS)
  assert.notEqual(state.orders[0], SAMPLE_ORDERS[0])
})

test('a cancelled order is restored from storage after reloading', () => {
  const storage = new MemoryStorage()
  const state = loadDemoOrders(storage)
  const cancellation = cancel_order(
    {
      orderId: 'ORD-103',
      phoneLastFour: '1177',
      customerConfirmed: true,
    },
    state.orders,
  )

  assert.equal(cancellation.success, true)
  assert.deepEqual(persistDemoOrders(state.orders, storage), { success: true })

  const reloaded = loadDemoOrders(storage)
  assert.equal(reloaded.error, null)
  assert.equal(
    reloaded.orders.find((order) => order.id === 'ORD-103')?.status,
    'Cancelled',
  )
})

test('reset clears saved changes and restores the original order statuses', () => {
  const storage = new MemoryStorage()
  const changedOrders = SAMPLE_ORDERS.map((order) => ({
    ...order,
    status: order.id === 'ORD-103' ? 'Cancelled' : order.status,
  }))
  assert.equal(persistDemoOrders(changedOrders, storage).success, true)

  const reset = resetDemoOrders(storage)
  assert.equal(reset.error, null)
  assert.deepEqual(reset.orders, SAMPLE_ORDERS)
  assert.equal(loadDemoOrders(storage).orders[2].status, 'Processing')
  assert.equal(storage.getItem(ORDER_STORAGE_KEY), null)
})

test('invalid saved JSON or statuses fall back to original orders with an error', () => {
  const storage = new MemoryStorage()
  storage.setItem(ORDER_STORAGE_KEY, '{not json')

  const invalidJson = loadDemoOrders(storage)
  assert.equal(invalidJson.error?.code, 'INVALID_SAVED_DATA')
  assert.deepEqual(invalidJson.orders, SAMPLE_ORDERS)

  storage.setItem(
    ORDER_STORAGE_KEY,
    JSON.stringify({ 'ORD-103': 'In Transit' }),
  )
  const invalidStatus = loadDemoOrders(storage)
  assert.equal(invalidStatus.error?.code, 'INVALID_SAVED_DATA')
  assert.deepEqual(invalidStatus.orders, SAMPLE_ORDERS)
})

test('storage read and write failures are returned explicitly', () => {
  const unreadableStorage = new MemoryStorage()
  unreadableStorage.failRead = true
  const loadFailure = loadDemoOrders(unreadableStorage)
  assert.equal(loadFailure.error?.code, 'STORAGE_READ_FAILED')
  assert.deepEqual(loadFailure.orders, SAMPLE_ORDERS)

  const unwritableStorage = new MemoryStorage()
  unwritableStorage.failWrite = true
  const saveFailure = persistDemoOrders(SAMPLE_ORDERS, unwritableStorage)
  assert.equal(saveFailure.success, false)
  if (!saveFailure.success) {
    assert.equal(saveFailure.error.code, 'STORAGE_WRITE_FAILED')
  }
})

test('unavailable storage and failed resets never claim persistence succeeded', () => {
  assert.equal(loadDemoOrders(null).error?.code, 'STORAGE_UNAVAILABLE')
  assert.equal(persistDemoOrders(SAMPLE_ORDERS, null).success, false)

  const storage = new MemoryStorage()
  storage.failReset = true
  const resetFailure = resetDemoOrders(storage)
  assert.equal(resetFailure.error?.code, 'STORAGE_RESET_FAILED')
  assert.deepEqual(resetFailure.orders, SAMPLE_ORDERS)
})

test('incomplete order data is not persisted', () => {
  const result = persistDemoOrders(SAMPLE_ORDERS.slice(1), new MemoryStorage())

  assert.equal(result.success, false)
  if (!result.success) {
    assert.equal(result.error.code, 'INVALID_ORDER_DATA')
  }
})
