import assert from 'node:assert/strict'
import test from 'node:test'
import {
  checkChatServiceStatus,
  sendChatMessage,
} from '../src/data/chatApi.ts'

const messages = [
  { role: 'assistant', text: 'Hello from Aria.' },
  { role: 'user', text: 'Where is my order?' },
]

const settings = {
  tone: 'Friendly',
  language: 'Auto-detect',
  replyLength: 'Short',
  customInstructions: '',
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

test('posts the conversation and returns a validated Aria reply', async () => {
  let requestUrl
  let requestOptions
  const expectedReply = {
    reply: 'Please share your order ID and phone digits.',
    intent: 'ORDER_STATUS',
    language: 'English',
    sentiment: 'NEUTRAL',
    answered: true,
    action: null,
  }

  const reply = await sendChatMessage(
    messages,
    settings,
    async (url, options) => {
      requestUrl = url
      requestOptions = options
      return jsonResponse({ success: true, data: expectedReply })
    },
  )

  assert.equal(requestUrl, '/api/chat')
  assert.equal(requestOptions.method, 'POST')
  assert.equal(requestOptions.headers['Content-Type'], 'application/json')
  assert.deepEqual(JSON.parse(requestOptions.body), { messages, settings })
  assert.deepEqual(reply, expectedReply)
})

test('limits provider context to the most recent 16 chat turns', async () => {
  const longHistory = Array.from({ length: 20 }, (_, index) => ({
    role: index % 2 === 0 ? 'assistant' : 'user',
    text: `message ${index}`,
  }))
  let sentMessages

  await sendChatMessage(longHistory, settings, async (_url, options) => {
    sentMessages = JSON.parse(options.body).messages
    return jsonResponse({
      success: true,
      data: {
        reply: 'How else can I help?',
        intent: 'OTHER',
        language: 'English',
        sentiment: 'NEUTRAL',
        answered: true,
        action: null,
      },
    })
  })

  assert.equal(sentMessages.length, 16)
  assert.equal(sentMessages[0].text, 'message 4')
  assert.equal(sentMessages[15].text, 'message 19')
})

test('rejects invalid returned action arguments before they reach tool dispatch', async () => {
  const response = jsonResponse({
    success: true,
    data: {
      reply: 'Checking that order.',
      intent: 'ORDER_STATUS',
      language: 'English',
      sentiment: 'NEUTRAL',
      answered: true,
      action: {
        toolName: 'get_order_details',
        arguments: { orderId: 'ORD-103', phoneLastFour: 'not-digits' },
      },
    },
  })

  await assert.rejects(
    sendChatMessage(messages, settings, async () => response),
    /invalid agent reply/,
  )
})

test('shows provider errors and explains when the Vercel function is unavailable', async () => {
  await assert.rejects(
    sendChatMessage(messages, settings, async () =>
      jsonResponse(
        {
          success: false,
          error: {
            code: 'MISSING_API_KEY',
            message: 'The AI service is not configured.',
          },
        },
        503,
      ),
    ),
    /The AI service is not configured/,
  )

  await assert.rejects(
    sendChatMessage(
      messages,
      settings,
      async () => new Response('Not found', { status: 404 }),
    ),
    /Vite does not serve the Vercel function locally/,
  )
})

test('reports network and unreadable response failures without hiding them', async () => {
  await assert.rejects(
    sendChatMessage(messages, settings, async () => {
      throw new Error('offline')
    }),
    /Could not reach the chat service/,
  )

  await assert.rejects(
    sendChatMessage(
      messages,
      settings,
      async () => new Response('not json', { status: 200 }),
    ),
    /unreadable response/,
  )
})

test('times out stalled chat requests and aborts the pending fetch', async () => {
  let requestAborted = false
  await assert.rejects(
    sendChatMessage(
      messages,
      settings,
      async (_url, options) =>
        new Promise((_resolve, reject) => {
          options.signal.addEventListener(
            'abort',
            () => {
              requestAborted = true
              reject(new DOMException('Aborted', 'AbortError'))
            },
            { once: true },
          )
        }),
      10,
    ),
    /took too long to respond/,
  )
  assert.equal(requestAborted, true)
})

test('also times out when a chat response starts but its body stalls', async () => {
  await assert.rejects(
    sendChatMessage(
      messages,
      settings,
      async () =>
        new Response(
          new ReadableStream({
            start() {},
          }),
          {
            status: 200,
            headers: { 'content-type': 'application/json' },
          },
        ),
      10,
    ),
    /took too long to respond/,
  )
})

test('reports configured, missing, and unavailable provider status explicitly', async () => {
  const configured = await checkChatServiceStatus(async () =>
    jsonResponse({
      success: true,
      data: { provider: 'Gemini', configured: true },
    }),
  )
  const missing = await checkChatServiceStatus(async () =>
    jsonResponse({
      success: true,
      data: { provider: 'Gemini', configured: false },
    }),
  )
  const unavailable = await checkChatServiceStatus(async () =>
    new Response('<html>Vite</html>', {
      status: 200,
      headers: { 'content-type': 'text/html' },
    }),
  )

  assert.equal(configured.state, 'configured')
  assert.equal(missing.state, 'missing')
  assert.match(missing.message, /GEMINI_API_KEY/)
  assert.equal(unavailable.state, 'unavailable')
  assert.match(unavailable.message, /Vite does not serve/)
})

test('allows a slow local status endpoint to finish during function startup', async () => {
  const status = await checkChatServiceStatus(async () => {
    await new Promise((resolve) => setTimeout(resolve, 5_100))
    return jsonResponse({
      success: true,
      data: { provider: 'Gemini', configured: true },
    })
  })

  assert.equal(status.state, 'configured')
})
