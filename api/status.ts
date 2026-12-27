import { handleStatusRequest } from '../src/server/statusHandler.ts'

export default {
  fetch(request: Request): Response {
    return handleStatusRequest(request, process.env.GEMINI_API_KEY)
  },
}
