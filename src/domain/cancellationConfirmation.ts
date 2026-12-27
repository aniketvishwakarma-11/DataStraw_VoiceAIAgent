import { toWords } from './language.ts'

const asWordSet = (words: string) => new Set(toWords(words))

const AFFIRMATIVE_WORDS = asWordSet(
  'yes yeah yep yup sure ok okay confirm confirmed proceed haan han haa ji theek thik हाँ हां हा जी ठीक ओके यस कन्फर्म कन्फ़र्म',
)
const AFFIRMATIVE_PHRASES = [
  'go ahead',
  'do it',
  'cancel it',
  'cancel the order',
  'cancel my order',
  'kar do',
  'kardo',
  'kar dijiye',
  'kar dijie',
  'कर दो',
  'कर दीजिए',
  'कर दीजिये',
].map((phrase) => toWords(phrase).join(' '))
const NEUTRAL_WORDS = asWordSet(
  'i please it the my order that this cancel go ahead and do kar kardo dijiye dijie hai use isko ise mera bilkul कैंसल कैंसिल रद्द ऑर्डर आर्डर मेरा कर दो दीजिए दीजिये है इसे इसको प्लीज बिल्कुल बिलकुल',
)

/**
 * Accepts only replies made entirely of known agreeing words. Anything else
 * ("yes but wait", "haan cancel mat karo") is not a clear yes.
 */
export function isClearYes(text: string, orderId?: string): boolean {
  const withoutOrderId = orderId
    ? text.replace(new RegExp(orderId.replace('-', '[- ]?'), 'gi'), ' ')
    : text
  if (withoutOrderId.includes('?')) {
    return false
  }
  const words = toWords(withoutOrderId)
  if (
    words.length === 0 ||
    !words.every(
      (word) => AFFIRMATIVE_WORDS.has(word) || NEUTRAL_WORDS.has(word),
    )
  ) {
    return false
  }
  const joined = ` ${words.join(' ')} `
  return (
    words.some((word) => AFFIRMATIVE_WORDS.has(word)) ||
    AFFIRMATIVE_PHRASES.some((phrase) => joined.includes(` ${phrase} `))
  )
}

/** True when Aria's message asks to confirm cancelling this exact order. */
export function asksToCancelOrder(text: string, orderId: string): boolean {
  return (
    text.toUpperCase().includes(orderId) &&
    text.includes('?') &&
    /cancel|कैंसल|रद्द/iu.test(text) &&
    /confirm|would you like|shall i|should i|कन्फर्म/iu.test(text)
  )
}
