import assert from 'node:assert/strict'
import test from 'node:test'
import { handleStatusRequest } from '../src/server/statusHandler.ts'

test('reports only whether the Gemini key is configured', async () => {
  const response = handleStatusRequest(
    new Request('https://example.test/api/status'),
    'server-only-test-secret',
  )

  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const body = await response.json()
  assert.deepEqual(body, {
    success: true,
    data: { provider: 'Gemini', configured: true },
  })
  assert.equal(JSON.stringify(body).includes('server-only-test-secret'), false)
})

test('reports missing server configuration without exposing the key', async () => {
  const response = handleStatusRequest(
    new Request('https://example.test/api/status'),
    '  ',
  )

  assert.deepEqual(await response.json(), {
    success: true,
    data: { provider: 'Gemini', configured: false },
  })
})

test('allows only GET requests', async () => {
  const response = handleStatusRequest(
    new Request('https://example.test/api/status', { method: 'POST' }),
    'server-only-test-secret',
  )

  assert.equal(response.status, 405)
  assert.equal(response.headers.get('allow'), 'GET')
})
