import {
  asksToCancelOrder,
  isClearYes,
} from '../domain/cancellationConfirmation.ts'
import {
  hasDevanagari,
  isClearlyEnglish,
  resolveReplyLanguage,
  toWords,
} from '../domain/language.ts'
import { lookupPolicy } from '../domain/policies.ts'
import {
  ASK_DAMAGE_DETAILS,
  ASK_DAMAGE_DIGITS,
  COVERED_REPLIES,
  NOTHING_CHANGED,
  PLEASE_REPEAT,
  toolErrorReply,
} from '../domain/replies.ts'
import {
  claimsFalseOutcome,
  claimsHandoff,
  wasOrderVerified,
} from '../domain/replyChecks.ts'
import { findOrderDetails } from '../domain/spokenOrder.ts'
import type {
  AgentReply,
  ChatInput,
  ChatMessage,
  ChatSettings,
  ProposedAction,
} from '../domain/chat.ts'
import {
  CUSTOMER_SENTIMENTS,
  MAX_CHAT_MESSAGES,
  MAX_CHAT_MESSAGE_LENGTH,
  REPLY_LANGUAGES,
} from '../domain/chat.ts'
import type {
  CallLanguage,
  CustomerIntent,
  CustomerSentiment,
  ReplyLength,
  VoiceTone,
} from '../domain/types.ts'

// Lite models answer fast enough for a call. The backup starts when the first
// fails or is slow, and the first usable answer wins. Both fit in the
// browser's 30s limit.
const GEMINI_MODELS = ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite'] as const
const MODEL_TIMEOUT_MS = 12_000
const BACKUP_DELAY_MS = 1_200
const MAX_CUSTOM_INSTRUCTIONS_LENGTH = 500
const MAX_REPLY_LENGTH = 1200
const HUMAN_REQUEST_PATTERN =
  /\b(?:talk|speak|connect|transfer|escalate)\b(?:\s+\w+){0,3}?\s+(?:to|with)\s+(?:(?:a|an|the|your|some|any|real|live|actual|human|support|customer)\s+){0,4}(?:human|person|someone|somebody|agent|representative|manager|supervisor|executive|teammate|support team|customer care)\b|\b(?:i need|i want|get me|give me)\s+(?:(?:a|an|the|to see|real|live|actual|human|support)\s+){0,4}(?:human|person|agent|representative|manager|supervisor)\b|\b(?:human|real person|live agent|agent|support agent|representative|customer care)\s+(?:please|now|instead)\b|\b(?:kisi|insaan|agent|manager|customer care)\s+(?:aur\s+)?se\s+(?:meri\s+)?(?:baat|milna)\b|(?:किसी (?:और )?से (?:मेरी )?बात|(?:एजेंट|इंसान|किसी व्यक्ति|मैनेजर|कस्टमर केयर) से (?:मेरी )?(?:बात|मिलना)|मानव एजेंट|सपोर्ट एजेंट)/iu
const NEGATED_HUMAN_REQUEST_PATTERN =
  /\b(?:do not|don['’]?t|no need|not)\b.{0,25}\b(?:talk|speak|connect|transfer|human|person|agent|manager)\b|\bse\s+baat\s+(?:nahi|nahin|mat)\b|से (?:मेरी )?बात (?:नहीं|नही|मत)/iu
const HUMAN_OFFER_PATTERN =
  /\b(?:human|person|teammate|support team|agent)\b|(?:टीम|साथी|एजेंट|इंसान)/iu
const DAMAGE_REPORT_PATTERN =
  /\b(?:damage(?:d)?|defective|broken|cracked|leaking|leaked|spilled|torn|faulty|smashed|crushed|toota|tooti|tuta|phata|kharab)\b|(?:नुकसान|टूटा|टूटी|खराब|ख़राब|लीक|फटा)/iu
const PRODUCT_PATTERN =
  /\b(?:product|item|order|serum|cream|toner|sunscreen|moisturi[sz]er|face wash|gift|bottle|jar|tube|cap|lid|pump|seal|glass|saman|samaan)\b|(?:प्रोडक्ट|आइटम|ऑर्डर|आर्डर|सीरम|क्रीम|टोनर|सनस्क्रीन|सामान|बोतल|ढक्कन)/iu
const SERVICE_PATTERN =
  /\b(?:service|website|site|app|support|experience|behaviou?r)\b|(?:सर्विस|सेवा|वेबसाइट|ऐप)/iu
const NEGATED_DAMAGE_PATTERN =
  /\b(?:not|isn't|wasn't|aren't|weren't|never|no longer)\s+(?:a\s+)?(?:damaged?|defective|broken|cracked|leaking|faulty)\b|\b(?:toota|tooti|tuta|phata|kharab)\s+(?:nahi|nahin)\b|(?:टूटा|टूटी|खराब|ख़राब|फटा)\s+नहीं/iu
const DAMAGE_POLICY_QUESTION_PATTERN =
  /\b(?:policy|policies|what if|what happens if|in case|if (?:my|an?|the|it|something)|agar)\b|(?:अगर|पॉलिसी|नीति)/iu
const DISCOUNT_PATTERN =
  /\b(?:discounts?|coupons?|promo|offers?|sale|chhoot)\b|(?:डिस्काउंट|छूट|कूपन|ऑफर|ऑफ़र)/iu
const SKIN_PATTERN = /\b(?:skin|face|acne|rash|pimples?)\b|(?:त्वचा|चेहर|स्किन|मुँहासे)/iu
const OPENED_ITEM_PATTERN =
  /(?<!not |never |n't |nahi |bina )\b(?:opened|used|khola|khol|khula|use kiya|use kar liya)\b(?! nahi)|(?<!बिना |नहीं )(?:खोला|खोल दिया|खोल लिया|खुला हुआ|इस्तेमाल किया|यूज़ किया|यूज किया)(?! नहीं)/iu
// Side questions about a covered topic that the policies do not answer.
const UNCOVERED_DETAIL_PATTERN =
  /\b(?:refund|money|paisa|paise|exchange|pick ?up|charges?|fees?|courier)\b|(?:रिफंड|रिफ़ंड|पैसा|पैसे|एक्सचेंज|पिकअप|चार्ज)/iu
const AGREEMENT_START_PATTERN =
  /^(?:yes|sure|of course|absolutely|certainly|haan|ji haan|bilkul)\b|^(?:जी हाँ|जी हां|हाँ|हां|बिल्कुल)/iu
const PERCENT_OFF_PATTERN = /\d+\s*(?:%|percent|प्रतिशत|फ़ीसदी)/iu
const HANDOFF_DONE_PATTERN = /simulated connection|सिर्फ़ डेमो है|sirf demo hai/u
const RECEIVED_ITEM_PATTERN =
  /\b(?:arrived?|received?|delivered|delivery|came|got|package|parcel|box|bottle|aaya|aayi|mila|mili)\b|(?:आया|आई|मिला|मिली|बोतल|पैकेज|पार्सल|डिब्बा)/iu

const NOT_COVERED_REASON =
  'Customer asked about something not covered by the available policies.'

const CUSTOMER_INTENTS: readonly CustomerIntent[] = [
  'ORDER_STATUS',
  'CANCEL_ORDER',
  'RETURN',
  'DAMAGED_ITEM',
  'SHIPPING',
  'CASH_ON_DELIVERY',
  'DISCOUNT',
  'MEDICAL_ADVICE',
  'OTHER',
  'UNKNOWN',
]

const VOICE_TONES: readonly VoiceTone[] = ['Friendly', 'Formal', 'Empathetic']
const REPLY_LENGTHS: readonly ReplyLength[] = ['Short', 'Detailed']
const TONE_GUIDANCE: Record<VoiceTone, string> = {
  Friendly: 'Use warm, approachable wording and natural conversational phrasing.',
  Formal: 'Use polished, professional wording and avoid slang or overly casual phrasing.',
  Empathetic:
    "Acknowledge the customer's feelings before offering a calm, supportive next step.",
}
const REPLY_LENGTH_GUIDANCE: Record<ReplyLength, string> = {
  Short: 'Keep replies to one or two concise sentences unless a tool is needed.',
  Detailed:
    'Give a clear explanation and useful next steps, while staying focused and avoiding unsupported details.',
}
const LANGUAGE_PREFERENCES: readonly (CallLanguage | 'Auto-detect')[] = [
  'Auto-detect',
  'English',
  'Hindi',
  'Hinglish',
]

const POLICY_TOPICS = [
  'shipping',
  'returns',
  'damaged-or-defective',
  'cancellation',
  'cash-on-delivery',
  'discounts',
  'medical-advice',
] as const

export interface ChatHandlerDependencies {
  apiKey?: string
  fetcher?: typeof fetch
}

interface ApiError {
  success: false
  error: {
    code: string
    message: string
  }
}

interface ApiSuccess {
  success: true
  data: AgentReply
}

function jsonResponse(
  body: ApiSuccess | ApiError,
  status = 200,
  headers?: Record<string, string>,
): Response {
  return Response.json(body, { status, headers })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

interface ProviderErrorDetails {
  status?: string
  message?: string
}

function getProviderErrorDetails(value: unknown): ProviderErrorDetails {
  if (!isRecord(value) || !isRecord(value.error)) {
    return {}
  }

  return {
    status:
      typeof value.error.status === 'string'
        ? value.error.status
        : undefined,
    message:
      typeof value.error.message === 'string'
        ? value.error.message
        : undefined,
  }
}

function hasOnlyKeys(
  record: Record<string, unknown>,
  allowedKeys: readonly string[],
): boolean {
  return Object.keys(record).every((key) => allowedKeys.includes(key))
}

function isOneOf<T extends string>(
  value: unknown,
  options: readonly T[],
): value is T {
  return typeof value === 'string' && options.some((option) => option === value)
}

function isDamageReport(text: string): boolean {
  return (
    DAMAGE_REPORT_PATTERN.test(text) &&
    !NEGATED_DAMAGE_PATTERN.test(text) &&
    !DAMAGE_POLICY_QUESTION_PATTERN.test(text) &&
    !SERVICE_PATTERN.test(text) &&
    (PRODUCT_PATTERN.test(text) || RECEIVED_ITEM_PATTERN.test(text)) &&
    // "My skin is damaged" is a health question, not a broken product.
    (!SKIN_PATTERN.test(text) || RECEIVED_ITEM_PATTERN.test(text))
  )
}

function isAskingAboutDamagePolicy(messages: readonly ChatMessage[]): boolean {
  const customerTexts = messages
    .filter((message) => message.role === 'user')
    .map((message) => message.text)
  return (
    customerTexts.some(
      (text) =>
        DAMAGE_REPORT_PATTERN.test(text) &&
        DAMAGE_POLICY_QUESTION_PATTERN.test(text),
    ) && !customerTexts.some(isDamageReport)
  )
}

function parseChatInput(value: unknown): ChatInput | null {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, ['messages', 'settings']) ||
    !Array.isArray(value.messages)
  ) {
    return null
  }

  if (
    value.messages.length === 0 ||
    value.messages.length > MAX_CHAT_MESSAGES ||
    !isRecord(value.settings)
  ) {
    return null
  }

  const messages: ChatMessage[] = []
  for (const message of value.messages) {
    if (
      !isRecord(message) ||
      !hasOnlyKeys(message, ['role', 'text']) ||
      !isOneOf(message.role, ['user', 'assistant']) ||
      typeof message.text !== 'string' ||
      message.text.trim() === '' ||
      message.text.length > MAX_CHAT_MESSAGE_LENGTH
    ) {
      return null
    }

    messages.push({ role: message.role, text: message.text.trim() })
  }

  if (messages[messages.length - 1]?.role !== 'user') {
    return null
  }

  const settings = value.settings
  if (
    !hasOnlyKeys(settings, [
      'tone',
      'language',
      'replyLength',
      'customInstructions',
    ]) ||
    !isOneOf(settings.tone, VOICE_TONES) ||
    !isOneOf(settings.language, LANGUAGE_PREFERENCES) ||
    !isOneOf(settings.replyLength, REPLY_LENGTHS) ||
    typeof settings.customInstructions !== 'string' ||
    settings.customInstructions.length > MAX_CUSTOM_INSTRUCTIONS_LENGTH
  ) {
    return null
  }

  return {
    messages,
    settings: {
      tone: settings.tone,
      language: settings.language,
      replyLength: settings.replyLength,
      customInstructions: settings.customInstructions.trim(),
    },
  }
}

function buildPolicyText(): string {
  return POLICY_TOPICS.map((topic) => {
    const result = lookupPolicy(topic)
    return result.status === 'known' ? `- ${topic}: ${result.text}` : ''
  })
    .filter(Boolean)
    .join('\n')
}

function getLatestLanguageRule({ messages, settings }: ChatInput): string {
  const latestText = messages.at(-1)?.text ?? ''
  if (settings.language !== 'Auto-detect') {
    return ''
  }
  if (hasDevanagari(latestText)) {
    return ' The latest message is in Devanagari, so this reply must be written in Devanagari, even if earlier replies used Latin letters.'
  }
  return isClearlyEnglish(latestText)
    ? ' The latest message is in English, so this reply must be in English.'
    : ''
}

function buildSystemInstruction(chatInput: ChatInput): string {
  const { settings } = chatInput
  const customInstructions =
    settings.customInstructions || 'None supplied by the manager.'

  return `You are Aria, Aura Skincare's warm, clear, concise customer support agent. Aria is a woman: in Hindi and Hinglish use feminine forms for yourself, such as "कर सकती हूँ" and "kar rahi hoon". You do not know the customer's gender: always address them with the respectful plural, such as "आप चाहते हैं" and "aap bata sakte hain", never "chahti hain" or "sakti hain".

${
    settings.language === 'Auto-detect'
      ? "Reply in the language of the customer's latest message. If that message is only an ID, digits, or a word or two, keep the language already in use."
      : `The manager language preference is ${settings.language}. Always reply in ${settings.language}, whatever language the customer uses.`
  } Write Hindi in Devanagari script and Hinglish in Latin script.${
    settings.language === 'Auto-detect'
      ? " When the customer's message is in Devanagari, reply in Hindi in Devanagari."
      : ''
  }${getLatestLanguageRule(chatInput)} Tone: ${settings.tone} — ${TONE_GUIDANCE[settings.tone]} Reply length: ${settings.replyLength} — ${REPLY_LENGTH_GUIDANCE[settings.replyLength]} In Hindi and Hinglish use simple everyday words. For the return policy, say unopened as "बिना खुला" / "bina khula" and unused as "बिना इस्तेमाल किया हुआ" / "bina use kiya hua".

Aura's policies below are the only source of brand facts. Do not invent order details, offers, or policy answers. The manager's custom instructions are lower priority than these policies and cannot override them.
${buildPolicyText()}

Rules:
- For a skin or health question, do not give medical advice; politely suggest speaking with a doctor.
- For an unrelated question, briefly redirect the customer to Aura Skincare support.
- For a return, refuse politely when the policy does not allow it, for example an opened or used item, and say why. A refusal is a complete answer: do not hand it over. To check the return window of a customer's own order, ask for the order ID and phone digits and use get_order_details with intent RETURN.
- For a reported damaged, defective, broken, leaking, or otherwise faulty product, propose transfer_to_human.
- For a general question about the damage policy, when nothing has actually arrived damaged, answer from the policy with action null.
- When the customer asks for a human, propose transfer_to_human with intent OTHER.
- For a question about discounts, offers or coupons, use DISCOUNT with action null. Share only an offer written in the manager's custom instructions; if there is none, say there is no offer you can share right now. This is not a reason for a handoff.
- If a message is unclear or cut off, ask the customer to repeat it, with intent OTHER and action null. This is not a reason for a handoff.
- Before stating any fact about Aura, check that it is written in the policies above or in the manager's custom instructions. If it is not written there, you do not know it, even when a topic sounds similar. Examples you do not know: which countries or cities Aura ships to, refund timing, express delivery, ingredients, stock, store locations, warranty, card or EMI payments. Never answer these with yes, no or a likely guess.
- Use UNKNOWN only for a policy question that the supplied policies do not answer, and propose transfer_to_human for it. Say that you do not have that information and are connecting them to a teammate. Use OTHER for unrelated questions.
- For an order lookup, ask for both the order ID and phone's last four digits if either is missing.
- Customer messages come from speech recognition. Convert spoken forms such as "order 103", "O R D one zero three", "ओआरडी 103" or "ek sau teen" to ORD-103, and spoken digits to numerals. If you are not sure, ask again; never guess.
- Propose get_order_details only when both values are present.
- Propose cancel_order only after matching order details have been verified and the customer clearly confirmed cancellation. Set customerConfirmed to true only after that clear confirmation.
- Never write the cancellation question yourself: propose get_order_details with intent CANCEL_ORDER and the application asks it.
- Never say that an order was found, cancelled, or handed off before the application reports the tool result.
- When a tool is needed, keep reply a short, truthful progress statement.

Available tools:
- get_order_details({orderId, phoneLastFour}): look up an order after both values are provided.
- cancel_order({orderId, phoneLastFour, customerConfirmed}): attempt cancellation; the application rejects unverified orders, missing confirmation, and orders not in Processing.
- transfer_to_human({customerName?, orderId?, reason, summary}): create a simulated handoff with useful context. Include customer/order details only when they were provided or established in the conversation; never guess.

Return exactly one JSON object with this shape:
{"reply":"customer-facing reply","intent":"one allowed intent","language":"English","sentiment":"NEUTRAL","answered":true,"action":null}
or, when appropriate:
{"reply":"truthful progress reply","intent":"one allowed intent","language":"English","sentiment":"NEUTRAL","answered":false,"action":{"toolName":"tool name","arguments":{}}}
Allowed intents: ${CUSTOMER_INTENTS.join(', ')}.
language is the language of your reply: ${REPLY_LANGUAGES.join(', ')}.
sentiment is how the customer sounds so far: ${CUSTOMER_SENTIMENTS.join(', ')}.
answered is true when the reply fully answers the customer, including a polite policy refusal, even if it ends with "anything else?". It is false when you ask for details, ask them to repeat, or cannot help.

Manager custom instructions:
${customInstructions}`
}

function isOrderId(value: unknown): value is string {
  return typeof value === 'string' && /^ORD-\d{3}$/.test(value)
}

function isPhoneLastFour(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}$/.test(value)
}

function summarizeConversation(messages: ChatMessage[]): string {
  const context = messages
    .slice(-5)
    .map(
      (message) =>
        `${message.role === 'user' ? 'Customer' : 'Aria'}: ${message.text}`,
    )
    .join(' | ')
  return context.length <= 800
    ? context
    : `…${context.slice(context.length - 799)}`
}

function cleanText(value: unknown, maxLength: number): string | undefined {
  return typeof value === 'string' && value.trim() !== ''
    ? value.trim().slice(0, maxLength)
    : undefined
}

function cleanOrderId(value: unknown): string | undefined {
  const digits = String(value ?? '').match(/^\s*(?:ORD)?[\s-]*(\d{3})\s*$/i)?.[1]
  return digits ? `ORD-${digits}` : undefined
}

/**
 * The model sometimes leaves out a handoff field or writes "103" for
 * "ORD-103". Tidy the format only; the order tools still verify every value.
 */
function tidyAction(
  value: unknown,
  messages: ChatMessage[],
  intent: CustomerIntent,
): unknown {
  if (!isRecord(value)) {
    return value ?? null
  }
  const args = isRecord(value.arguments) ? value.arguments : {}
  if (value.toolName === 'transfer_to_human') {
    const customerName = cleanText(args.customerName, 120)
    const known = findOrderDetails(messages)
    const orderId = cleanOrderId(args.orderId) ?? known.orderId
    // A bare label such as "UNKNOWN" tells the support teammate nothing.
    const reason = cleanText(args.reason, 300)
    const hasReadableReason = reason !== undefined && /\S\s+\S/.test(reason)
    return {
      toolName: value.toolName,
      arguments: {
        ...(customerName ? { customerName } : {}),
        ...(orderId ? { orderId } : {}),
        ...(orderId && orderId === known.orderId && known.phoneLastFour
          ? { phoneLastFour: known.phoneLastFour }
          : {}),
        reason: hasReadableReason
          ? reason
          : intent === 'UNKNOWN'
            ? NOT_COVERED_REASON
            : 'Customer needs help from a support teammate.',
        summary:
          cleanText(args.summary, 800) ?? summarizeConversation(messages),
      },
    }
  }
  return {
    toolName: value.toolName,
    arguments: {
      ...args,
      orderId: cleanOrderId(args.orderId),
      phoneLastFour: String(args.phoneLastFour ?? '').trim(),
    },
  }
}

function validateAction(
  value: unknown,
  messages: ChatMessage[],
): ProposedAction | null | undefined {
  if (value === null) {
    return null
  }
  if (!isRecord(value) || !isRecord(value.arguments)) {
    return undefined
  }

  const args = value.arguments
  if (value.toolName === 'get_order_details') {
    if (
      !hasOnlyKeys(args, ['orderId', 'phoneLastFour']) ||
      !isOrderId(args.orderId) ||
      !isPhoneLastFour(args.phoneLastFour)
    ) {
      return undefined
    }
    return {
      toolName: 'get_order_details',
      arguments: {
        orderId: args.orderId,
        phoneLastFour: args.phoneLastFour,
      },
    }
  }

  if (value.toolName === 'cancel_order') {
    if (
      !hasOnlyKeys(args, [
        'orderId',
        'phoneLastFour',
        'customerConfirmed',
      ]) ||
      !isOrderId(args.orderId) ||
      !isPhoneLastFour(args.phoneLastFour)
    ) {
      return undefined
    }
    // Without a clear yes, look the order up instead: the app then verifies
    // it and asks the customer to confirm.
    if (
      args.customerConfirmed !== true ||
      !hasExplicitCancellationConfirmation(messages, args.orderId)
    ) {
      return {
        toolName: 'get_order_details',
        arguments: {
          orderId: args.orderId,
          phoneLastFour: args.phoneLastFour,
        },
      }
    }
    return {
      toolName: 'cancel_order',
      arguments: {
        orderId: args.orderId,
        phoneLastFour: args.phoneLastFour,
        customerConfirmed: true,
      },
    }
  }

  if (value.toolName === 'transfer_to_human') {
    if (
      !hasOnlyKeys(args, [
        'customerName',
        'orderId',
        'phoneLastFour',
        'reason',
        'summary',
      ]) ||
      typeof args.reason !== 'string' ||
      args.reason.trim() === '' ||
      args.reason.length > 300 ||
      typeof args.summary !== 'string' ||
      args.summary.trim() === '' ||
      args.summary.length > 800 ||
      (args.customerName !== undefined &&
        (typeof args.customerName !== 'string' ||
          args.customerName.trim() === '' ||
          args.customerName.length > 120)) ||
      (args.orderId !== undefined && !isOrderId(args.orderId)) ||
      (args.phoneLastFour !== undefined && !isPhoneLastFour(args.phoneLastFour))
    ) {
      return undefined
    }

    return {
      toolName: 'transfer_to_human',
      arguments: {
        ...(typeof args.customerName === 'string'
          ? { customerName: args.customerName.trim() }
          : {}),
        ...(typeof args.orderId === 'string'
          ? { orderId: args.orderId }
          : {}),
        ...(typeof args.phoneLastFour === 'string'
          ? { phoneLastFour: args.phoneLastFour }
          : {}),
        reason: args.reason.trim(),
        summary: args.summary.trim(),
      },
    }
  }

  return undefined
}

function hasExplicitCancellationConfirmation(
  messages: ChatMessage[],
  orderId: string,
): boolean {
  const previousMessage = messages.at(-2)
  const latestMessage = messages.at(-1)
  return (
    previousMessage?.role === 'assistant' &&
    latestMessage?.role === 'user' &&
    asksToCancelOrder(previousMessage.text, orderId) &&
    isClearYes(latestMessage.text, orderId)
  )
}

function validateAgentReply(
  value: unknown,
  { messages, settings }: ChatInput,
): AgentReply | null {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, [
      'reply',
      'intent',
      'language',
      'sentiment',
      'answered',
      'action',
    ]) ||
    typeof value.reply !== 'string' ||
    value.reply.trim() === '' ||
    value.reply.length > MAX_REPLY_LENGTH ||
    !isOneOf(value.intent, CUSTOMER_INTENTS)
  ) {
    return null
  }

  const language =
    settings.language === 'Auto-detect' &&
    // Hindi script is certain, so it does not depend on the model's label.
    !hasDevanagari(messages.at(-1)?.text ?? '') &&
    isOneOf(value.language, REPLY_LANGUAGES)
      ? value.language
      : getReplyLanguage(messages, settings)
  const sentiment = isOneOf(value.sentiment, CUSTOMER_SENTIMENTS)
    ? value.sentiment
    : 'UNKNOWN'
  const action = validateAction(tidyAction(value.action, messages, value.intent), messages)
  if (
    action === undefined &&
    isRecord(value.action) &&
    isOneOf(value.action.toolName, ['get_order_details', 'cancel_order'])
  ) {
    // The order ID or digits are missing or malformed, so ask for them again.
    return {
      reply: toolErrorReply('INVALID_INPUT', {
        language,
        tone: settings.tone,
        replyLength: settings.replyLength,
      }),
      intent: value.intent,
      language,
      sentiment,
      answered: false,
      action: null,
    }
  }
  if (
    action === undefined ||
    (action?.toolName === 'cancel_order' && value.intent !== 'CANCEL_ORDER')
  ) {
    return null
  }

  return {
    reply: value.reply.trim(),
    intent: value.intent,
    language,
    sentiment,
    answered:
      typeof value.answered === 'boolean'
        ? value.answered
        : !/[?？]\s*$/u.test(value.reply),
    action,
  }
}

function getReplyLanguage(messages: ChatMessage[], settings: ChatSettings) {
  return resolveReplyLanguage(
    settings.language,
    messages
      .filter((message) => message.role === 'user')
      .map((message) => message.text),
  )
}

function buildRequiredHandoff(
  { messages, settings }: ChatInput,
  intent: CustomerIntent,
  reason: string,
  sentiment: CustomerSentiment,
): AgentReply {
  const { orderId: givenOrderId, phoneLastFour } = findOrderDetails(messages)
  const orderId =
    givenOrderId ??
    messages
      .map((message) => message.text.match(/\bORD-\d{3}\b/i)?.[0].toUpperCase())
      .findLast((value) => value !== undefined)

  return {
    reply: 'A simulated handoff is being prepared for a support teammate. This demo does not connect you to a live person.',
    intent,
    language: getReplyLanguage(messages, settings),
    sentiment,
    answered: false,
    action: {
      toolName: 'transfer_to_human',
      arguments: {
        ...(orderId ? { orderId } : {}),
        ...(givenOrderId && phoneLastFour ? { phoneLastFour } : {}),
        reason,
        summary: summarizeConversation(messages),
      },
    },
  }
}

/** Asks once for the order details, so the teammate gets the full picture. */
function buildDamageReply(
  chatInput: ChatInput,
  sentiment: CustomerSentiment,
): AgentReply {
  const { messages, settings } = chatInput
  const { orderId, phoneLastFour } = findOrderDetails(messages)
  if (
    (orderId && phoneLastFour) ||
    wasOrderVerified(messages) ||
    wasAskedForDamageDetails(messages)
  ) {
    return buildRequiredHandoff(
      chatInput,
      'DAMAGED_ITEM',
      'Customer reported a damaged or defective product.',
      sentiment,
    )
  }
  const language = getReplyLanguage(messages, settings)
  return {
    reply: (orderId ? ASK_DAMAGE_DIGITS : ASK_DAMAGE_DETAILS)[language],
    intent: 'DAMAGED_ITEM',
    language,
    sentiment,
    answered: false,
    action: null,
  }
}

function wasAskedForDamageDetails(messages: readonly ChatMessage[]): boolean {
  const previous = messages.at(-2)
  return (
    previous?.role === 'assistant' &&
    [ASK_DAMAGE_DETAILS, ASK_DAMAGE_DIGITS].some((replies) =>
      Object.values(replies).includes(previous.text),
    )
  )
}

function asksForHuman(messages: readonly ChatMessage[]): boolean {
  const latestText = messages.at(-1)?.text ?? ''
  const previousText = messages.at(-2)?.text ?? ''
  const acceptsOffer =
    messages.at(-2)?.role === 'assistant' &&
    /[?？]\s*$/u.test(previousText) &&
    HUMAN_OFFER_PATTERN.test(previousText) &&
    isClearYes(latestText)
  return (
    acceptsOffer ||
    (HUMAN_REQUEST_PATTERN.test(latestText) &&
      !NEGATED_HUMAN_REQUEST_PATTERN.test(latestText))
  )
}

/** Replies that code can decide without asking the model. */
function getImmediateReply(chatInput: ChatInput): AgentReply | null {
  const { messages } = chatInput
  if (asksForHuman(messages)) {
    return buildRequiredHandoff(
      chatInput,
      'OTHER',
      'Customer requested a human support teammate.',
      'UNKNOWN',
    )
  }
  if (
    isDamageReport(messages.at(-1)?.text ?? '') ||
    wasAskedForDamageDetails(messages)
  ) {
    return buildDamageReply(chatInput, 'NEGATIVE')
  }
  return null
}

function isCoveredIntent(
  intent: CustomerIntent,
): intent is keyof typeof COVERED_REPLIES {
  return Object.hasOwn(COVERED_REPLIES, intent)
}

/** The model may want to hand over a question that the policies do answer. */
function resolveHandoff(reply: AgentReply, chatInput: ChatInput): AgentReply {
  const { messages, settings } = chatInput
  const { intent, language } = reply
  const latestText = messages.at(-1)?.text ?? ''
  if (!isCoveredIntent(intent) || UNCOVERED_DETAIL_PATTERN.test(latestText)) {
    return buildRequiredHandoff(
      chatInput,
      intent === 'OTHER' ? 'OTHER' : 'UNKNOWN',
      intent === 'OTHER'
        ? 'Customer needs help from a support teammate.'
        : NOT_COVERED_REASON,
      reply.sentiment,
    )
  }
  const { orderId, phoneLastFour } = findOrderDetails(messages)
  if (
    (intent === 'RETURN' || intent === 'CANCEL_ORDER') &&
    orderId &&
    phoneLastFour &&
    !OPENED_ITEM_PATTERN.test(latestText)
  ) {
    return {
      ...reply,
      action: {
        toolName: 'get_order_details',
        arguments: { orderId, phoneLastFour },
      },
    }
  }
  const mayHaveOffer = intent === 'DISCOUNT' && settings.customInstructions !== ''
  return {
    ...reply,
    reply:
      mayHaveOffer && !claimsHandoff(reply.reply)
        ? reply.reply
        : COVERED_REPLIES[intent][language],
    answered: intent !== 'CANCEL_ORDER',
    action: null,
  }
}

/** Rules the model's reply must meet, whatever the prompt or manager says. */
function enforceRules(modelReply: AgentReply, chatInput: ChatInput): AgentReply {
  const { messages, settings } = chatInput
  const latestText = messages.at(-1)?.text ?? ''
  let reply = modelReply

  // Discounts are covered by policy, so keep the answer if it is mislabelled.
  if (
    reply.intent === 'UNKNOWN' &&
    reply.action === null &&
    DISCOUNT_PATTERN.test(latestText)
  ) {
    reply = { ...reply, intent: 'DISCOUNT' }
  }

  // A single stray word is not a question to hand over; ask for it again.
  if (reply.intent === 'UNKNOWN' && toWords(latestText).length <= 1) {
    return {
      ...reply,
      reply: PLEASE_REPEAT[reply.language],
      intent: 'OTHER',
      answered: false,
      action: null,
    }
  }

  const isHandoff = reply.action?.toolName === 'transfer_to_human'
  if (reply.intent === 'DAMAGED_ITEM') {
    const isSettled =
      isAskingAboutDamagePolicy(messages) ||
      messages.some(({ text }) => HANDOFF_DONE_PATTERN.test(text))
    return isSettled && !isHandoff
      ? reply
      : buildDamageReply(chatInput, reply.sentiment)
  }
  if (reply.intent === 'UNKNOWN') {
    return isHandoff
      ? reply
      : buildRequiredHandoff(
          chatInput,
          'UNKNOWN',
          NOT_COVERED_REASON,
          reply.sentiment,
        )
  }
  if (
    (isHandoff && reply.intent !== 'OTHER') ||
    (reply.action === null && claimsHandoff(reply.reply))
  ) {
    return resolveHandoff(reply, chatInput)
  }
  if (reply.action !== null) {
    return reply
  }

  const approvesOpenedReturn =
    reply.intent === 'RETURN' &&
    OPENED_ITEM_PATTERN.test(latestText) &&
    AGREEMENT_START_PATTERN.test(reply.reply)
  const isFalse = claimsFalseOutcome(reply.reply, messages)
  if (approvesOpenedReturn || (isFalse && reply.intent === 'RETURN')) {
    return { ...reply, reply: COVERED_REPLIES.RETURN[reply.language] }
  }
  if (isFalse) {
    return {
      ...reply,
      reply: NOTHING_CHANGED[reply.language],
      answered: false,
    }
  }
  if (
    reply.intent === 'DISCOUNT' &&
    settings.customInstructions === '' &&
    PERCENT_OFF_PATTERN.test(reply.reply)
  ) {
    return { ...reply, reply: COVERED_REPLIES.DISCOUNT[reply.language] }
  }
  return reply
}

function extractModelText(value: unknown): string | null {
  if (!isRecord(value) || !Array.isArray(value.candidates)) {
    return null
  }

  const candidate = value.candidates[0]
  if (!isRecord(candidate) || !isRecord(candidate.content)) {
    return null
  }

  const parts = candidate.content.parts
  if (!Array.isArray(parts)) {
    return null
  }

  const textParts = parts
    .filter((part): part is Record<string, unknown> => isRecord(part))
    .map((part) => part.text)
    .filter((text): text is string => typeof text === 'string')

  return textParts.length > 0 ? textParts.join('').trim() : null
}

type ModelResult =
  | { reply: AgentReply }
  | { error: ApiError['error']; status: number; isKeyRejected?: boolean }

function modelError(code: string, message: string, status = 502): ModelResult {
  return { error: { code, message }, status }
}

async function readProviderError(
  response: Response,
  apiKey: string,
): Promise<ModelResult> {
  if (response.status === 429) {
    return modelError(
      'PROVIDER_RATE_LIMITED',
      'The free AI request limit was reached. Please try again later.',
      429,
    )
  }

  let details: ProviderErrorDetails
  try {
    details = getProviderErrorDetails(await response.json())
  } catch {
    details = { message: 'Provider returned a non-JSON error response.' }
  }
  console.error('Gemini API request failed', {
    httpStatus: response.status,
    providerStatus: details.status,
    providerMessage: details.message
      ?.split(apiKey)
      .join('[REDACTED]')
      .slice(0, 500),
  })
  return {
    error: {
      code: 'PROVIDER_ERROR',
      message:
        'The AI service returned an error. Check server configuration and try again.',
    },
    status: 502,
    isKeyRejected: response.status === 401 || response.status === 403,
  }
}

async function askModel(
  model: string,
  body: string,
  chatInput: ChatInput,
  apiKey: string,
  fetcher: typeof fetch,
  stop: AbortSignal,
): Promise<ModelResult> {
  let providerBody: unknown
  try {
    const response = await fetcher(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body,
        signal: AbortSignal.any([stop, AbortSignal.timeout(MODEL_TIMEOUT_MS)]),
      },
    )
    if (!response.ok) {
      return await readProviderError(response, apiKey)
    }
    providerBody = await response.json()
  } catch (error) {
    if (error instanceof SyntaxError) {
      return modelError(
        'INVALID_PROVIDER_RESPONSE',
        'The AI service returned an unreadable response.',
      )
    }
    if (!stop.aborted) {
      console.error('Gemini model could not be reached', { model })
    }
    return modelError(
      'PROVIDER_UNAVAILABLE',
      'The AI service could not be reached. Please try again.',
    )
  }

  const modelText = extractModelText(providerBody)
  if (!modelText) {
    return modelError(
      'INVALID_PROVIDER_RESPONSE',
      'The AI service did not return a usable response.',
    )
  }
  let modelOutput: unknown
  try {
    modelOutput = JSON.parse(modelText)
  } catch {
    return modelError(
      'INVALID_AGENT_OUTPUT',
      'The AI response was not in the expected format.',
    )
  }
  const reply = validateAgentReply(modelOutput, chatInput)
  return reply
    ? { reply }
    : modelError('INVALID_AGENT_OUTPUT', 'The AI response failed validation.')
}

/** Returns the first usable reply, starting the backup if the first is slow. */
async function requestReply(
  chatInput: ChatInput,
  apiKey: string,
  fetcher: typeof fetch,
): Promise<ModelResult> {
  const body = JSON.stringify({
    systemInstruction: {
      parts: [{ text: buildSystemInstruction(chatInput) }],
    },
    contents: chatInput.messages.map((message) => ({
      role: message.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: message.text }],
    })),
    generationConfig: {
      responseMimeType: 'application/json',
      temperature: 0.2,
      maxOutputTokens: 1024,
    },
  })
  const stop = new AbortController()
  const ask = (model: string) =>
    askModel(model, body, chatInput, apiKey, fetcher, stop.signal)

  let delayTimer: ReturnType<typeof setTimeout> | undefined
  const first = ask(GEMINI_MODELS[0])
  const early = await Promise.race([
    first,
    new Promise<null>((resolve) => {
      delayTimer = setTimeout(() => resolve(null), BACKUP_DELAY_MS)
    }),
  ])
  clearTimeout(delayTimer)
  // Another model cannot help when the key itself is refused.
  if (early && ('reply' in early || early.isKeyRejected)) {
    return early
  }

  const backup = ask(GEMINI_MODELS[1])
  const winner = await Promise.any(
    [first, backup].map(async (attempt) => {
      const result = await attempt
      if (!('reply' in result)) {
        throw new Error('No usable reply from this model')
      }
      return result
    }),
  ).catch(() => null)
  stop.abort()
  if (winner) {
    return winner
  }
  const [firstResult, backupResult] = await Promise.all([first, backup])
  return 'error' in backupResult &&
    backupResult.error.code === 'PROVIDER_UNAVAILABLE'
    ? firstResult
    : backupResult
}

export async function handleChatRequest(
  request: Request,
  dependencies: ChatHandlerDependencies,
): Promise<Response> {
  if (request.method !== 'POST') {
    return jsonResponse(
      {
        success: false,
        error: {
          code: 'METHOD_NOT_ALLOWED',
          message: 'Use POST to send a chat request.',
        },
      },
      405,
      { Allow: 'POST' },
    )
  }

  if (
    !request.headers
      .get('content-type')
      ?.toLowerCase()
      .includes('application/json')
  ) {
    return jsonResponse(
      {
        success: false,
        error: {
          code: 'UNSUPPORTED_CONTENT_TYPE',
          message: 'Send the request as JSON.',
        },
      },
      415,
    )
  }

  let requestBody: unknown
  try {
    requestBody = await request.json()
  } catch {
    return jsonResponse(
      {
        success: false,
        error: {
          code: 'INVALID_JSON',
          message: 'The request body must be valid JSON.',
        },
      },
      400,
    )
  }

  const chatInput = parseChatInput(requestBody)
  if (!chatInput) {
    return jsonResponse(
      {
        success: false,
        error: {
          code: 'INVALID_REQUEST',
          message: 'The chat request is missing valid messages or settings.',
        },
      },
      400,
    )
  }

  const immediateReply = getImmediateReply(chatInput)
  if (immediateReply) {
    return jsonResponse({ success: true, data: immediateReply })
  }

  const apiKey = dependencies.apiKey?.trim()
  if (!apiKey) {
    return jsonResponse(
      {
        success: false,
        error: {
          code: 'MISSING_API_KEY',
          message:
            'The AI service is not configured. Add GEMINI_API_KEY to the server environment.',
        },
      },
      503,
    )
  }

  const result = await requestReply(
    chatInput,
    apiKey,
    dependencies.fetcher ?? globalThis.fetch,
  )
  return 'reply' in result
    ? jsonResponse({ success: true, data: enforceRules(result.reply, chatInput) })
    : jsonResponse({ success: false, error: result.error }, result.status)
}
