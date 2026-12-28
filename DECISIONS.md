# Decisions

## Who uses this

- **The customer** calls with a simple question: where is my order, can I cancel it, can I return it. They want a correct answer quickly, in English, Hindi or Hinglish.
- **The support manager** decides how Aria sounds, and checks what happened on each call and who still needs a call back.

## Three choices I made

**1. Chrome's built-in speech instead of a voice platform.**
I looked for a setup that needed no paid plan. Chrome listens and speaks for free, and I control every step between hearing and replying. I rejected platforms like Vapi or Retell and paid speech services because of cost and credits. The trade-off is real: it works best in Chrome, it listens in one language at a time, and I had to handle echo and interruptions myself.

**2. The AI suggests, the code decides.**
Gemini understands the customer and proposes an action. My code checks the order ID and phone digits, asks for a clear yes, and refuses to cancel anything that is not in Processing. I rejected putting these rules only in the prompt, because a prompt can be ignored and a cancellation cannot be undone. The trade-off is more code, and order replies that sound more fixed.

**3. Browser storage instead of a database.**
Orders, settings and the newest 50 calls are saved in `localStorage`. There is no login or database to set up, and everything survives a refresh. I rejected a database because this demo has one manager on one computer. The trade-off is that two managers on two computers would not see the same calls.

## One thing the AI got wrong

I asked Aria "डिस्काउंट कैसे मिलता है" (how do I get a discount) on a test call, and she sent me to a human. That was wrong, because the policy covers discounts.

I noticed the reason on the handoff card: "a policy that is not covered". The AI-written code sent every question labelled `UNKNOWN` to a human, but discounts had no label of their own, so the model had to guess one. The fix was a `DISCOUNT` label, a check in code for when the model still picks the wrong one, and a test with that exact sentence.

What I took from it: the tests were passing, and I only found this by talking to her.

## What breaks first with 50 calls at once

**The free Gemini limit.** Speech runs in each customer's own browser, so it is not shared. Every reply needs Gemini, though. If each caller speaks about every 15 seconds, 50 calls need roughly 200 requests a minute, and more when the backup model starts. All of them use one free key.

Callers would then hear Aria apologise and ask them to repeat. I would fix it in this order:

1. Move to a paid Gemini plan with a higher limit.
2. Answer simple cases, such as a clear "yes" to a cancellation, without calling the AI.
3. Move orders and calls to a shared database, so every manager sees all 50 calls.
