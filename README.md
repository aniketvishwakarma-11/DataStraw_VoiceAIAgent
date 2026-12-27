# Aria: voice support for Aura Skincare

Aria is a browser voice agent that answers customer calls for a mock skincare brand. She looks up orders, cancels them when the policy allows, and hands over to a person when needed. A support manager controls how she sounds and reviews every call.

## Setup

You need Node.js 22.18 or newer, Chrome, and a free Gemini API key from [Google AI Studio](https://aistudio.google.com/).

1. Install the packages: `npm install`
2. Copy `.env.example` to `.env` and add your key as `GEMINI_API_KEY`.
3. Start the app with its API: `npx vercel dev`
4. Open the address it prints, click **Start call**, and allow the microphone.

`npm run dev` starts only the screen. The API routes in `api/` need the Vercel runtime.

Checks: `npm test`, `npm run lint`, `npm run build`.

To deploy, import the repository in Vercel and add `GEMINI_API_KEY` as an environment variable.

## Architecture

```mermaid
flowchart LR
  Mic[Microphone] --> STT[Chrome speech recognition]
  STT --> App[React app]
  App -->|conversation and settings| API[/api/chat on Vercel/]
  API -->|policies and rules| Gemini[Gemini]
  Gemini -->|reply and proposed action| API
  API -->|checked reply and action| App
  App --> Tools[Order tools in code]
  Tools --> App
  App --> TTS[Chrome speech synthesis] --> Speaker[Speaker]
  App --> Store[(localStorage: orders, settings, calls)]
  Store --> Dash[Manager dashboard and call history]
```

The model only proposes an action. The server checks it, and the order tools decide:

- `get_order_details` shares nothing until the order ID and phone digits match.
- `cancel_order` refuses any order that is not in Processing. It runs only after Aria named that order and the customer gave a clear yes, in English, Hindi or Hinglish.
- `transfer_to_human` prepares a simulated handoff with the customer, order, reason and summary. The details are saved with the call. For a damaged product Aria first asks once for the order ID and digits.

The server also replaces a reply that claims a cancellation, refund or order status that no tool produced, and refuses an opened return even if the custom instructions say to approve it. These checks match common English, Hindi and Hinglish wording, so an unusual phrasing could still get through.

Replies about orders are fixed sentences for each language, tone and length, so a tool result is never reworded incorrectly.

| To find | Look in |
| --- | --- |
| Call flow, greeting, silence, interruptions | `src/App.tsx`, `src/voice/speech.ts` |
| Prompt, model choice, reply checks | `src/server/chatHandler.ts`, `src/domain/replyChecks.ts` |
| Spoken order IDs and digits | `src/domain/spokenOrder.ts` |
| Policies and order rules | `src/domain/policies.ts`, `src/domain/orderTools.ts` |
| Cancellation yes, languages, order replies | `src/domain/cancellationConfirmation.ts`, `language.ts`, `replies.ts` |
| Saved orders, settings and calls | `src/data/` |

## Section 4 feature: Manager dashboard

The dashboard helps Aura's support manager see calls handled, the share resolved, the top reasons for calling, and which calls still need follow-up. Selecting a follow-up opens its transcript. We chose it because the calls are already recorded, and the manager's next question is what to act on. It needs no extra service or customer data.

## Known limitations

- Speech uses Chrome's built-in recognition and voices, so accuracy and voice choice depend on the browser and computer.
- Chrome listens in one language at a time. On Auto-detect a call starts in English (India) and moves to Hindi after the customer's first Hindi or Hinglish message, so that first message may be misheard. Choosing Hindi or Hinglish in the panel avoids this.
- Headphones work best. On loud speakers Aria can sometimes hear herself, although likely echoes are filtered out.
- Orders, settings and calls are saved in one browser and are not shared between devices. The newest 50 calls are kept.
- The order tools run in the browser on demo data. A real shop would run them on the server.
- The free Gemini tier has request limits and busy periods. A second model starts if the first fails or takes over 1.2 seconds, and the first usable answer wins. It is not tried when Google rejects the API key. If both fail, Aria asks the customer to repeat and the error is shown on screen.
- The displayed response time starts when Chrome last heard the customer's words change and ends when the reply is ready to speak.
- `DECISIONS.md` is not written yet.
