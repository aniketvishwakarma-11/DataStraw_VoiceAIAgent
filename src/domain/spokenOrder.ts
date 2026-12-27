import type { ChatMessage } from './chat.ts'

const NUMBER_WORDS: Record<string, string> = {
  zero: '0', oh: '0', shunya: '0', शून्य: '0', जीरो: '0', ज़ीरो: '0',
  one: '1', ek: '1', एक: '1', वन: '1',
  two: '2', दो: '2', टू: '2',
  three: '3', teen: '3', तीन: '3', थ्री: '3',
  four: '4', char: '4', chaar: '4', चार: '4', फोर: '4',
  five: '5', paanch: '5', panch: '5', पांच: '5', पाँच: '5', फाइव: '5',
  six: '6', chhe: '6', chhah: '6', छह: '6', छः: '6', छे: '6', सिक्स: '6',
  seven: '7', saat: '7', सात: '7', सेवन: '7',
  eight: '8', aath: '8', आठ: '8', एट: '8',
  nine: '9', nau: '9', नौ: '9', नाइन: '9',
}
const ORDER_ID =
  /(?<![\p{L}\p{M}])(?:o\s?r\s?d|order|id|ऑर्डर|आर्डर|ओआरडी|आईडी|आइडी)(?:[\s:#-]+(?:id|number|no|is|was|hai|ka|mera|my|the|नंबर|नम्बर|आईडी|आइडी|है|का|मेरा))*[\s:#.-]*(\d{3}(?!\d)|\d \d \d(?!\d))(?!\s*(?:rs|rupees?|rupaye|रुपय|रुपए|₹|%))/iu

const HUNDRED_WORDS = ['sau', 'hundred', 'सौ']
const isNumberPart = (word: string) =>
  /^\d+$/.test(word) ||
  word in NUMBER_WORDS ||
  word === 'double' ||
  HUNDRED_WORDS.includes(word)

function readNumberRun(words: string[]): string {
  const digits = words.flatMap((word, index) => {
    const digit = NUMBER_WORDS[word] ?? word
    if (word === 'double') {
      return []
    }
    return words[index - 1] === 'double' ? [digit, digit] : [digit]
  })
  return digits
    .join(' ')
    .replace(/^(\d) (?:sau|hundred|सौ) (\d)\b/u, '$10$2')
}

/**
 * Writes spoken numbers as digits: "one zero three" and "ek sau teen" → 103.
 * Only runs of three or more count, because "दो" alone also means "please do".
 */
export function toDigits(text: string): string {
  const parts = text
    .normalize('NFC')
    .replace(/[०-९]/g, (digit) => String(digit.charCodeAt(0) - 0x0966))
    .replace(/\b(hundred) and\b/gi, '$1')
    .split(/(\s+)/)
  const result: string[] = []
  for (let index = 0; index < parts.length; index += 1) {
    const run: string[] = []
    let end = index
    while (end < parts.length && isNumberPart(parts[end].toLowerCase())) {
      run.push(parts[end].toLowerCase())
      end += 2
    }
    if (run.length >= 3) {
      result.push(readNumberRun(run))
      index = end - 2
    } else {
      result.push(parts[index])
    }
  }
  return result.join('')
}

export function findOrderId(text: string): string | undefined {
  const digits = toDigits(text).match(ORDER_ID)?.[1].replaceAll(' ', '')
  return digits ? `ORD-${digits}` : undefined
}

function findPhoneDigits(text: string): string | undefined {
  const withoutOrder = toDigits(text).replace(ORDER_ID, ' ')
  return withoutOrder
    .match(/(?<!\d|\d[ ,.]|₹)(?:\d{4}|\d \d \d \d|\d{2} \d{2})(?!\d|,\d|%| \d)/u)?.[0]
    .replaceAll(' ', '')
}

/** The newest order ID and phone digits the customer gave in this chat. */
export function findOrderDetails(messages: readonly ChatMessage[]): {
  orderId?: string
  phoneLastFour?: string
} {
  let orderId: string | undefined
  let phoneLastFour: string | undefined
  messages.forEach((message, index) => {
    if (message.role !== 'user') {
      return
    }
    // "103" on its own counts when Aria has just asked for the order ID.
    const wasAskedForId =
      /order id|ऑर्डर आईडी/iu.test(messages[index - 1]?.text ?? '')
    const bareId = wasAskedForId
      ? toDigits(message.text).match(/^\D*(\d{3}(?!\d)|\d \d \d(?! ?\d))/)?.[1].replaceAll(' ', '')
      : undefined
    orderId =
      findOrderId(message.text) ?? (bareId ? `ORD-${bareId}` : orderId)
    phoneLastFour = findPhoneDigits(message.text) ?? phoneLastFour
  })
  return {
    ...(orderId ? { orderId } : {}),
    ...(phoneLastFour ? { phoneLastFour } : {}),
  }
}
