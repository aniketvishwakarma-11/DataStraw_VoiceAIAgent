# Aura Skincare Voice Support Demo

## Section 4 feature: Manager dashboard

The manager dashboard gives Aura's support team a quick view of recent calls, resolution rate, common reasons for calling, and calls that still need attention. It uses the call records already saved by the app, so it does not require a separate analytics service or extra customer data. We chose this option because it makes existing call history actionable while keeping the demo focused and easy to explain.

## AI service status

The app checks whether the server has `GEMINI_API_KEY` configured through `/api/status`. That endpoint returns only a configured/not-configured value; the key itself is never sent to the browser. Vite's standard development server does not run the Vercel API routes, so local API testing requires the Vercel development runtime.
