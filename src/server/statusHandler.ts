export function handleStatusRequest(
  request: Request,
  apiKey?: string,
): Response {
  if (request.method !== 'GET') {
    return Response.json(
      {
        success: false,
        error: {
          code: 'METHOD_NOT_ALLOWED',
          message: 'Use GET to check AI service configuration.',
        },
      },
      { status: 405, headers: { Allow: 'GET', 'Cache-Control': 'no-store' } },
    )
  }

  return Response.json(
    {
      success: true,
      data: {
        provider: 'Gemini',
        configured: Boolean(apiKey?.trim()),
      },
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
