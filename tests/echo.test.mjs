import assert from 'node:assert/strict'
import test from 'node:test'
import { GREETINGS, SILENCE_CHECK_INS } from '../src/domain/replies.ts'
import { removeEcho } from '../src/voice/echo.ts'

const asked =
  'Namaste. Aapke order ke baare mein jaankari praapt karne ke liye, kripya apna Order ID aur apne registered phone number ke aakhri chaar ank (digits) pradan karein. Main aapki sahayata karne ke liye taiyaar hoon.'
const askedAgain =
  'Namaste. Lagta hai aapne meri pichli baat ko dohraya hai. Apne order ki sthiti janne ke liye, kripya mujhe apna Order ID aur apne registered phone number ke aakhri chaar ank (digits) pradan karein. Main aapki sahayata karne ke liye taiyaar hoon.'

test('recognises romanised speech that comes back in Hindi script', () => {
  assert.equal(
    removeEcho(
      'नमस्ते आपके ऑडियो के बारे में जानकारी प्राप्त करने के लिए कृपया अपना ऑर्डर आईडी और अपने रजिस्टर फोन नंबर के आखिरी चरण प्रदान करें मैं आपकी सहायता करने के लिए तैयार हूं',
      asked,
    ),
    '',
  )
})

test('keeps the words the customer adds after the echo', () => {
  assert.equal(
    removeEcho(
      'नमस्ते लगता है आपने मेरी बात को दोहराया है कृपया मुझे अपना ऑर्डर आईडी और अपने रजिस्टर फोन नंबर प्रदान करें मैं आपकी सहायता करने के लिए तैयार हूं मेरा और',
      askedAgain,
    ),
    'मेरा और',
  )
})

test('drops partial and trailing echoes', () => {
  assert.equal(removeEcho('कर सकूंगी', 'तभी मैं आपकी मदद कर सकूँगी।'), '')
  assert.equal(removeEcho('are you still there', SILENCE_CHECK_INS.English), '')
  assert.equal(removeEcho('how can I help you today', GREETINGS.English), '')
  assert.equal(removeEcho('क्या आप लाइन पर हैं', SILENCE_CHECK_INS.Hinglish), '')
})

test('leaves real customer answers alone', () => {
  for (const [heard, spoken] of [
    ['मेरा ऑर्डर कहाँ है', asked],
    ['मेरा ऑर्डर आईडी 103 है', asked],
    ['ORD-103 1177', asked],
    ['1177', 'Order ID and digits?'],
    ['haan line par hoon', SILENCE_CHECK_INS.Hinglish],
    ['yes I am here', SILENCE_CHECK_INS.English],
    ['where is my order', GREETINGS.English],
    ['cancel my order please', GREETINGS.English],
    ['ठीक है कनेक्ट कीजिए', SILENCE_CHECK_INS.Hindi],
    ['wait I have another question', asked],
  ]) {
    assert.equal(removeEcho(heard, spoken), heard, heard)
  }
})

test('drops a stray word from the middle of a sentence only if heard over it', () => {
  const spoken = 'माफ़ कीजिए, मेरे पास इसकी जानकारी नहीं है। मैं आपको जोड़ रही हूँ।'
  assert.equal(removeEcho('जानकारी', spoken, true), '')
  assert.equal(removeEcho('jaankari nahi', spoken, true), '')
  assert.equal(removeEcho('जानकारी', spoken), 'जानकारी')
  assert.equal(removeEcho('रुको', spoken, true), 'रुको')
  assert.equal(removeEcho('1177', spoken, true), '1177')
})
