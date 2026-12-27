import { handleChatRequest } from '../src/server/chatHandler.ts'

export default {
  fetch(request: Request): Promise<Response> {
    return handleChatRequest(request, {
      apiKey: process.env.GEMINI_API_KEY,
    })
  },
}
