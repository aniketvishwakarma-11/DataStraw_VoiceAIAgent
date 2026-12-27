import type { ChatMessage } from './chat.ts'

// Only the order tools can cancel, look up or hand over, so a plain reply that
// claims one of these has happened is false unless a tool already did it.
const CONDITION =
  /\b(?:if|once|when|after|before|until|unless|only|cannot|can't|could|not|agar|jab|tabhi|nahi|nahin|sirf)\b|(?:अगर|जब|तभी|नहीं|सिर्फ|सिर्फ़|केवल)/iu
const CANCELLED_CLAIM =
  /\b(?:has been|have been|is now|is|was|i've|i have|successfully)\s+(?:successfully\s+|now\s+|already\s+)?cancell?ed\b|\bcancell?ed\s+(?:your|the|it|ord)\b|\bcancel\s+(?:ho gaya|ho gayi|ho chuka|kar diya|kar di)|(?:कैंसल|कैंसिल|रद्द)\s+(?:हो गया|हो गई|हो चुका|कर दिया)/iu
const REFUND_CLAIM =
  /\b(?:refund|return|replacement)\b.{0,30}\b(?:approved|processed|initiated|issued|confirmed)\b|\b(?:approved|processed|initiated|issued)\b.{0,30}\b(?:refund|return|replacement)\b|\b(?:i've|i have|we've|we have)\s+refunded\b|\b(?:refund|return)\s+(?:approve\s+)?(?:ho gaya|kar diya|kar di)|(?:रिफंड|रिफ़ंड|रिटर्न).{0,20}(?:हो गया|कर दिया|मंज़ूर|मंजूर|अप्रूव)/iu
const STATUS_CLAIM =
  /\b(?:your (?:order|package|parcel)|ord-\d{3})\b.{0,40}\b(?:is|has been|was)\b.{0,20}\b(?:shipped|out for delivery|delivered|on (?:its|the) way|processing)\b|\b(?:aapka|aapki)\s+(?:order|parcel)\b.{0,30}\b(?:ship|deliver|nikal)\s*(?:ho|kar)?\s*(?:gaya|chuka|diya)|आपका\s+(?:ऑर्डर|पार्सल).{0,30}(?:शिप|डिलीवर|निकल)\s*(?:हो|कर)?\s*(?:गया|चुका|दिया)/iu
const HANDOFF_CLAIM =
  /\b(?:i'm|i am|i will|i'll|let me|we are)\s+(?:now\s+)?(?:connect|transfer|escalat)|\bconnect kar(?:ti| rahi| deti)|\b(?:jod|transfer kar) rahi|जोड़ (?:रही|रहा|देती)|(?:कनेक्ट|ट्रांसफर) कर (?:रही|रहा|देती)/iu

function hasClaim(reply: string, claim: RegExp): boolean {
  return reply
    .split(/(?<=[.!?।])\s+/u)
    .some((sentence) => claim.test(sentence) && !CONDITION.test(sentence))
}

function ariaAlreadySaid(
  messages: readonly ChatMessage[],
  pattern: RegExp,
): boolean {
  return messages.some(
    (message) => message.role === 'assistant' && pattern.test(message.text),
  )
}

export function wasOrderVerified(messages: readonly ChatMessage[]): boolean {
  return ariaAlreadySaid(
    messages,
    /I verified ORD-|ORD-\d{3} वेरिफ़ाई कर लिया|ORD-\d{3} verify kar liya/u,
  )
}

export function claimsFalseOutcome(
  reply: string,
  messages: readonly ChatMessage[],
): boolean {
  const wasCancelled = ariaAlreadySaid(
    messages,
    /ORD-\d{3} (?:has been cancelled|cancel ho gaya|कैंसल हो गया)|already Cancelled|pehle hi Cancelled|पहले ही कैंसल/u,
  )
  return (
    hasClaim(reply, REFUND_CLAIM) ||
    (!wasCancelled && hasClaim(reply, CANCELLED_CLAIM)) ||
    (!wasOrderVerified(messages) && hasClaim(reply, STATUS_CLAIM))
  )
}

export function claimsHandoff(reply: string): boolean {
  return HANDOFF_CLAIM.test(reply)
}
