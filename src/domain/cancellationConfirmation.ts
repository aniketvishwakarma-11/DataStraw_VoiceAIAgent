import { toWords } from './language.ts'
import { toDigits } from './spokenOrder.ts'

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
  'cancel karo',
  'cancel kariye',
  'kar do',
  'kardo',
  'kar dijiye',
  'kar dijie',
  'कर दो',
  'कर दीजिए',
  'कर दीजिये',
  'कैंसल करो',
  'कैंसिल करो',
].map((phrase) => toWords(phrase).join(' '))
const NEUTRAL_WORDS = asWordSet(
  'i am i\'m want to please it the my order ord that this cancel go ahead and do right correct absolutely definitely thanks thank you kar karo kariye kardo karna karni chahta chahti dijiye dijie hai hoon use isko ise usko mera main mujhe bilkul pakka sahi shukriya कैंसल कैंसिल रद्द ऑर्डर आर्डर मेरा मुझे मैं हूँ हूं कर करो करना करिए दो दीजिए दीजिये है इसे इसको उसको चाहता चाहती प्लीज बिल्कुल बिलकुल पक्का सही शुक्रिया',
)
// Any of these after a "yes" means the customer has not simply agreed.
const HESITATION_WORDS = asWordSet(
  "no not dont never cannot but wait hold stop later maybe think actually if unless instead another different other change keep except without tell policy what why when how where which nahi nahin mat na lekin magar ruko rukiye baad pehle agar shayad sochna soch dusra doosra kya kyun kab kaise kitna kitne batao bataiye नहीं नही मत ना न लेकिन मगर पर रुको रुकिए बाद पहले अगर शायद सोच सोचना दूसरा क्या क्यों कब कैसे कितना कितने बताओ बताइए",
)
const CANCEL_WORDS = asWordSet('cancel कैंसल कैंसिल रद्द')
const MAX_CONFIRMATION_WORDS = 12

/**
 * A clear yes is made only of agreeing words, or starts with a yes, names the
 * cancellation and shows no doubt. "Yes but wait" and "haan cancel mat karo"
 * are not a clear yes, because a cancellation cannot be undone.
 */
export function isClearYes(text: string, orderId?: string): boolean {
  if (/[?？]/u.test(text)) {
    return false
  }
  let words = toWords(toDigits(text))
  if (orderId) {
    const digits = orderId.replace(/\D/g, '')
    words = toWords(
      words.join(' ').replace(
        new RegExp(`(?<!\\d)(?:${digits}|${[...digits].join(' ')})(?!\\d)`, 'g'),
        ' ',
      ),
    )
  }
  const hasDoubt = words.some(
    (word) => HESITATION_WORDS.has(word) || /\d/.test(word),
  )
  if (words.length === 0 || hasDoubt || /\b(?:do|ca|wo)n['’]t\b/i.test(text)) {
    return false
  }

  const joined = ` ${words.join(' ')} `
  const agrees =
    words.some((word) => AFFIRMATIVE_WORDS.has(word)) ||
    AFFIRMATIVE_PHRASES.some((phrase) => joined.includes(` ${phrase} `))
  if (
    agrees &&
    words.every(
      (word) => AFFIRMATIVE_WORDS.has(word) || NEUTRAL_WORDS.has(word),
    )
  ) {
    return true
  }
  return (
    AFFIRMATIVE_WORDS.has(words[0]) &&
    words.length <= MAX_CONFIRMATION_WORDS &&
    words.some((word) => CANCEL_WORDS.has(word))
  )
}

/** True when the text asks the customer whether to cancel an order. */
export function isCancellationQuestion(text: string): boolean {
  return (
    text.includes('?') &&
    /cancel|कैंसल|कैंसिल|रद्द/iu.test(text) &&
    /confirm|would you like|do you want|shall i|should i|chahte|kar doon|कन्फर्म|चाहते|कर दूँ/iu.test(
      text,
    )
  )
}

/** True when Aria's message asks to confirm cancelling this exact order. */
export function asksToCancelOrder(text: string, orderId: string): boolean {
  return text.toUpperCase().includes(orderId) && isCancellationQuestion(text)
}
