import type {
  Order,
  OrderDetails,
  ReplyLanguage,
  ReplyLength,
  ToolErrorCode,
  VoiceTone,
} from './types.ts'

export interface ReplyStyle {
  language: ReplyLanguage
  tone: VoiceTone
  replyLength: ReplyLength
}

export const DEFAULT_REPLY_STYLE: ReplyStyle = {
  language: 'English',
  tone: 'Friendly',
  replyLength: 'Short',
}

type Mood = 'good' | 'bad'

// Facts below are fixed text so the model can never misstate a tool result.
// Tone changes the opening line, language the wording, length the detail.
const OPENERS: Record<ReplyLanguage, Record<VoiceTone, Record<Mood, string>>> = {
  English: {
    Friendly: { good: 'Thanks for that!', bad: 'Oh, sorry about that.' },
    Formal: { good: 'Thank you.', bad: 'We regret the inconvenience.' },
    Empathetic: {
      good: "Thank you for your patience, I'm glad to help.",
      bad: "I understand this is frustrating, and I'm sorry.",
    },
  },
  Hindi: {
    Friendly: { good: 'शुक्रिया!', bad: 'ओह, माफ़ कीजिए।' },
    Formal: { good: 'धन्यवाद।', bad: 'असुविधा के लिए हमें खेद है।' },
    Empathetic: {
      good: 'आपके धैर्य के लिए शुक्रिया, मैं आपकी मदद करती हूँ।',
      bad: 'मैं समझ सकती हूँ कि इससे आपको परेशानी हुई, माफ़ कीजिए।',
    },
  },
  Hinglish: {
    Friendly: { good: 'Thank you!', bad: 'Oh, sorry.' },
    Formal: { good: 'Dhanyavaad.', bad: 'Asuvidha ke liye humein khed hai.' },
    Empathetic: {
      good: 'Aapke patience ke liye thank you, main aapki help karti hoon.',
      bad: 'Main samajh sakti hoon ki aapko pareshani hui, sorry.',
    },
  },
}

const HINDI_STATUS: Record<Order['status'], string> = {
  Processing: 'प्रोसेसिंग',
  Shipped: 'शिप हो चुका',
  'Out for Delivery': 'डिलीवरी के लिए निकल चुका',
  Delivered: 'डिलीवर हो चुका',
  Cancelled: 'कैंसल हो चुका',
}

function withOpener(style: ReplyStyle, mood: Mood, body: string): string {
  return `${OPENERS[style.language][style.tone][mood]} ${body}`
}

function pick(style: ReplyStyle, texts: Record<ReplyLanguage, string>): string {
  return texts[style.language]
}

function localizeNotes(notes: string, language: ReplyLanguage): string {
  if (language === 'English') {
    return notes
  }
  const hindi = language === 'Hindi'
  return notes
    .replace(/Expected by (\d+ [AP]M) today\./, hindi ? 'आज $1 तक पहुँचने की उम्मीद है।' : 'Aaj $1 tak aane ki ummeed hai.')
    .replace(/Expected in (\d+) days\./, hindi ? '$1 दिन में पहुँचने की उम्मीद है।' : '$1 din mein aane ki ummeed hai.')
    .replace(/Delivered (\d+) days ago\./, hindi ? '$1 दिन पहले डिलीवर हुआ।' : '$1 din pehle deliver hua.')
    .replace(/Delivered yesterday\./, hindi ? 'कल डिलीवर हुआ।' : 'Kal deliver hua.')
    .replace(/Ordered (\d+) hours ago\./, hindi ? '$1 घंटे पहले ऑर्डर हुआ।' : '$1 ghante pehle order hua.')
}

export function orderDetailsReply(
  order: OrderDetails,
  style: ReplyStyle,
): string {
  const notes = localizeNotes(order.notes, style.language)
  const status = HINDI_STATUS[order.status]
  let body = pick(style, {
    English: `I verified ${order.id}, your ${order.item}. Status: ${order.status}. ${notes}`,
    Hindi: `मैंने ${order.id} वेरिफ़ाई कर लिया है, आपका ${order.item}। स्टेटस: ${status} है। ${notes}`,
    Hinglish: `Maine ${order.id} verify kar liya hai, aapka ${order.item}. Status: ${order.status}. ${notes}`,
  })
  if (style.replyLength === 'Detailed') {
    const value = `Rs. ${order.valueRupees.toLocaleString('en-IN')}`
    body += ` ${pick(style, {
      English: `The order value is ${value}, ${order.paymentMethod}. Is there anything else you would like to know about it?`,
      Hindi: `ऑर्डर की कीमत ${value} है, ${order.paymentMethod}। क्या आप इसके बारे में और कुछ जानना चाहेंगे?`,
      Hinglish: `Order ki value ${value} hai, ${order.paymentMethod}. Kya aap iske baare mein aur kuch jaanna chahenge?`,
    })}`
  }
  return withOpener(style, 'good', body)
}

export function confirmCancellationReply(
  order: OrderDetails,
  style: ReplyStyle,
): string {
  const detail = style.replyLength === 'Detailed'
  return withOpener(
    style,
    'good',
    pick(style, {
      English: `I verified ${order.id}, your ${order.item}. It is still Processing${detail ? ', so it can be cancelled, but this cannot be undone' : ''}. Would you like me to cancel ${order.id}? Please say yes to confirm.`,
      Hindi: `मैंने ${order.id} वेरिफ़ाई कर लिया है, आपका ${order.item}। यह अभी प्रोसेसिंग में है${detail ? ', इसलिए कैंसल हो सकता है, लेकिन बाद में वापस नहीं होगा' : ''}। क्या मैं ${order.id} कैंसल कर दूँ? कन्फर्म करने के लिए हाँ बोलिए।`,
      Hinglish: `Maine ${order.id} verify kar liya hai, aapka ${order.item}. Yeh abhi Processing mein hai${detail ? ', isliye cancel ho sakta hai, lekin baad mein wapas nahi hoga' : ''}. Kya main ${order.id} cancel kar doon? Confirm karne ke liye haan boliye.`,
    }),
  )
}

export function cancellationBlockedReply(
  order: OrderDetails,
  style: ReplyStyle,
): string {
  if (order.status === 'Cancelled') {
    return withOpener(
      style,
      'good',
      pick(style, {
        English: `I verified ${order.id}. It is already Cancelled, so there is nothing more to do.`,
        Hindi: `मैंने ${order.id} वेरिफ़ाई कर लिया है। यह पहले ही कैंसल हो चुका है, अब कुछ और करने की ज़रूरत नहीं है।`,
        Hinglish: `Maine ${order.id} verify kar liya hai. Yeh pehle hi Cancelled hai, ab kuch aur karne ki zaroorat nahi hai.`,
      }),
    )
  }

  const canRefuse =
    order.status === 'Shipped' || order.status === 'Out for Delivery'
  const body = pick(style, {
    English: `I verified ${order.id}, but its status is ${order.status}. Only Processing orders can be cancelled.${canRefuse ? ' You may refuse it at the door.' : ''}`,
    Hindi: `मैंने ${order.id} वेरिफ़ाई कर लिया है, लेकिन यह ${HINDI_STATUS[order.status]} है। सिर्फ़ प्रोसेसिंग वाले ऑर्डर कैंसल हो सकते हैं।${canRefuse ? ' आप डिलीवरी के समय इसे लेने से मना कर सकते हैं।' : ''}`,
    Hinglish: `Maine ${order.id} verify kar liya hai, lekin iska status ${order.status} hai. Sirf Processing wale orders cancel ho sakte hain.${canRefuse ? ' Aap delivery ke time ise lene se mana kar sakte hain.' : ''}`,
  })
  return withOpener(style, 'bad', body)
}

export function cancelledReply(order: OrderDetails, style: ReplyStyle): string {
  let body = pick(style, {
    English: `Order ${order.id} has been cancelled.`,
    Hindi: `ऑर्डर ${order.id} कैंसल हो गया है।`,
    Hinglish: `Order ${order.id} cancel ho gaya hai.`,
  })
  if (style.replyLength === 'Detailed') {
    body += ` ${pick(style, {
      English: `Your ${order.item} will not be shipped. Is there anything else I can help with?`,
      Hindi: `आपका ${order.item} अब नहीं भेजा जाएगा। क्या मैं और कोई मदद कर सकती हूँ?`,
      Hinglish: `Aapka ${order.item} ab ship nahi hoga. Kya main aur koi help kar sakti hoon?`,
    })}`
  }
  return withOpener(style, 'good', body)
}

export function handoffReply(
  style: ReplyStyle,
  cause: 'complaint' | 'not-covered' | 'request',
): string {
  const connecting = pick(style, {
    English:
      "I'm connecting you to a support teammate and sharing your details, so you won't have to repeat yourself. This is a simulated connection: the demo does not connect you to a live person.",
    Hindi:
      'मैं आपको हमारी सपोर्ट टीम से जोड़ रही हूँ और आपकी जानकारी उन्हें दे रही हूँ, ताकि आपको दोबारा न बताना पड़े। यह सिर्फ़ डेमो है, इसमें असली व्यक्ति से बात नहीं होगी।',
    Hinglish:
      'Main aapko hamari support team se connect kar rahi hoon aur aapki details share kar rahi hoon, taaki aapko dobara na batana pade. Yeh sirf demo hai, ismein real person se baat nahi hogi.',
  })
  if (cause === 'not-covered') {
    const noInformation = pick(style, {
      English: "I'm sorry, I don't have that information.",
      Hindi: 'माफ़ कीजिए, मेरे पास इसकी जानकारी नहीं है।',
      Hinglish: 'Sorry, mere paas iski jaankari nahi hai.',
    })
    return `${noInformation} ${connecting}`
  }
  return withOpener(style, cause === 'complaint' ? 'bad' : 'good', connecting)
}

export function toolErrorReply(code: ToolErrorCode, style: ReplyStyle): string {
  if (code === 'CANCELLATION_NOT_ALLOWED') {
    return withOpener(
      style,
      'bad',
      pick(style, {
        English: 'Only orders in Processing can be cancelled.',
        Hindi: 'सिर्फ़ प्रोसेसिंग वाले ऑर्डर कैंसल हो सकते हैं।',
        Hinglish: 'Sirf Processing wale orders cancel ho sakte hain.',
      }),
    )
  }
  if (code === 'ORDER_LOOKUP_FAILED') {
    return withOpener(
      style,
      'bad',
      pick(style, {
        English:
          'I could not verify those order details. Please tell me the order ID and the last four phone digits again.',
        Hindi:
          'मैं यह जानकारी वेरिफ़ाई नहीं कर पाई। कृपया ऑर्डर आईडी और फ़ोन नंबर के आख़िरी चार अंक फिर से बताइए।',
        Hinglish:
          'Main yeh details verify nahi kar payi. Please order ID aur phone number ke last four digits phir se bataiye.',
      }),
    )
  }
  return pick(style, {
    English:
      'I could not complete that. Please tell me your order ID and the last four digits of your phone number.',
    Hindi:
      'मैं यह पूरा नहीं कर पाई। कृपया अपना ऑर्डर आईडी और फ़ोन नंबर के आख़िरी चार अंक बताइए।',
    Hinglish:
      'Main yeh complete nahi kar payi. Please apna order ID aur phone number ke last four digits bataiye.',
  })
}

export const PLEASE_REPEAT: Record<ReplyLanguage, string> = {
  English: "Sorry, I didn't catch that. Could you say your full question again?",
  Hindi: 'माफ़ कीजिए, मैं समझ नहीं पाई। क्या आप अपना पूरा सवाल फिर से बता सकते हैं?',
  Hinglish:
    'Sorry, main samajh nahi payi. Kya aap apna poora sawaal phir se bata sakte hain?',
}

export const GREETINGS: Record<ReplyLanguage, string> = {
  English: "Hi, I'm Aria from Aura Skincare. How can I help you today?",
  Hindi: 'नमस्ते, मैं ऑरा स्किनकेयर से आरिया बोल रही हूँ। मैं आपकी क्या मदद कर सकती हूँ?',
  Hinglish:
    'Namaste, main Aura Skincare se Aria bol rahi hoon. Main aapki kya help kar sakti hoon?',
}

export const SILENCE_CHECK_INS: Record<ReplyLanguage, string> = {
  English: 'Are you still there?',
  Hindi: 'क्या आप लाइन पर हैं?',
  Hinglish: 'Kya aap line par hain?',
}

export const SILENCE_GOODBYES: Record<ReplyLanguage, string> = {
  English:
    "I can't hear you, so I'll end the call here. Please call again any time. Goodbye!",
  Hindi:
    'मुझे आपकी आवाज़ नहीं आ रही, इसलिए मैं कॉल यहीं समाप्त कर रही हूँ। आप कभी भी दोबारा कॉल कर सकते हैं। नमस्ते!',
  Hinglish:
    'Mujhe aapki awaaz nahi aa rahi, isliye main call yahin end kar rahi hoon. Aap kabhi bhi dobara call kar sakte hain. Namaste!',
}
