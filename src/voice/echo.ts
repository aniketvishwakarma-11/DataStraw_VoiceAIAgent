import { toWords } from '../domain/language.ts'

// Chrome may write Aria's romanised Hinglish back in Hindi script, so words are
// compared by a rough sound key: "jaankari" and "जानकारी" both become "jankari".
const CONSONANTS: Record<string, string> = {
  क: 'k', ख: 'k', ग: 'g', घ: 'g', ङ: 'n', च: 'c', छ: 'c', ज: 'j', झ: 'j',
  ञ: 'n', ट: 't', ठ: 't', ड: 'd', ढ: 'd', ण: 'n', त: 't', थ: 't', द: 'd',
  ध: 'd', न: 'n', प: 'p', फ: 'p', ब: 'b', भ: 'b', म: 'm', य: 'y', र: 'r',
  ल: 'l', व: 'v', श: 's', ष: 's', स: 's', ह: 'h',
}
const VOWELS: Record<string, string> = {
  अ: 'a', आ: 'a', ऑ: 'u', इ: 'i', ई: 'i', ए: 'i', ऐ: 'i', उ: 'u', ऊ: 'u',
  ओ: 'u', औ: 'u', ऋ: 'ri', 'ा': 'a', 'ॉ': 'u', 'ि': 'i', 'ी': 'i', 'े': 'i',
  'ै': 'i', 'ु': 'u', 'ू': 'u', 'ो': 'u', 'ौ': 'u', 'ृ': 'ri',
}
const VOWEL_SIGNS = 'ाॉिीेैुूोौृ'
const VIRAMA = '्'

function hindiToLatin(word: string): string {
  const letters = [...word].filter((letter) => letter !== '़')
  return letters
    .map((letter, index) => {
      const consonant = CONSONANTS[letter]
      if (consonant) {
        const next = letters[index + 1]
        const hasOwnVowel =
          next === undefined || next === VIRAMA || VOWEL_SIGNS.includes(next)
        return hasOwnVowel ? consonant : `${consonant}a`
      }
      if (letter === 'ं' || letter === 'ँ') {
        return 'n'
      }
      return VOWELS[letter] ?? (letter === VIRAMA ? '' : letter)
    })
    .join('')
}

function soundKey(word: string): string {
  return hindiToLatin(word)
    .replace(/ee|ai|ei|ey/g, 'i')
    .replace(/oo|au|ou/g, 'u')
    .replace(/ph/g, 'p')
    .replace(/ch/g, 'c')
    .replace(/([bcdgjkpst])h/g, '$1')
    .replace(/e/g, 'i')
    .replace(/o/g, 'u')
    .replace(/f/g, 'p')
    .replace(/w/g, 'v')
    .replace(/z/g, 'j')
    .replace(/q/g, 'k')
    .replace(/x/g, 'ks')
    .replace(/(.)\1+/g, (run, letter: string) =>
      /\d/.test(letter) ? run : letter,
    )
}

function editDistance(left: string, right: string): number {
  let row = Array.from({ length: right.length + 1 }, (_, index) => index)
  for (let i = 1; i <= left.length; i += 1) {
    const next = [i]
    for (let j = 1; j <= right.length; j += 1) {
      next[j] = Math.min(
        row[j] + 1,
        next[j - 1] + 1,
        row[j - 1] + (left[i - 1] === right[j - 1] ? 0 : 1),
      )
    }
    row = next
  }
  return row[right.length]
}

function soundsAlike(left: string, right: string): boolean {
  if (left === right) {
    return true
  }
  const longest = Math.max(left.length, right.length)
  // Short words and numbers differ by one letter too easily to be fuzzy.
  if (longest <= 3 || /\d/.test(left + right)) {
    return false
  }
  return editDistance(left, right) / longest <= 0.35
}

/** Marks the heard words that repeat the spoken words in the same order. */
function findRepeatedWords(heard: string[], spoken: string[]): boolean[] {
  const best = Array.from({ length: heard.length + 1 }, () =>
    new Array<number>(spoken.length + 1).fill(0),
  )
  for (let i = heard.length - 1; i >= 0; i -= 1) {
    for (let j = spoken.length - 1; j >= 0; j -= 1) {
      best[i][j] = Math.max(
        best[i + 1][j],
        best[i][j + 1],
        soundsAlike(heard[i], spoken[j]) ? best[i + 1][j + 1] + 1 : 0,
      )
    }
  }

  const repeated = heard.map(() => false)
  let i = 0
  let j = 0
  while (i < heard.length && j < spoken.length) {
    if (
      soundsAlike(heard[i], spoken[j]) &&
      best[i][j] === best[i + 1][j + 1] + 1
    ) {
      repeated[i] = true
      i += 1
      j += 1
    } else if (best[i + 1][j] >= best[i][j + 1]) {
      i += 1
    } else {
      j += 1
    }
  }
  return repeated
}

/**
 * Removes Aria's own words from the start of what the microphone heard and
 * returns what the customer said after them, or '' if it was all echo.
 * Set startedWhileSpeaking when the sound began before Aria had finished.
 */
export function removeEcho(
  heardText: string,
  spokenText: string,
  startedWhileSpeaking = false,
): string {
  const heardWords = toWords(heardText)
  const heard = heardWords.map(soundKey)
  const spoken = toWords(spokenText).map(soundKey)
  if (heard.length === 0 || spoken.length === 0) {
    return heardText
  }

  // One or two words are echo when they are the last thing Aria said, or
  // anything she said if they were heard over her voice.
  if (heard.length <= 2) {
    const lastStart = spoken.length - heard.length
    const firstStart = startedWhileSpeaking ? 0 : Math.max(0, lastStart)
    for (let start = firstStart; start <= lastStart; start += 1) {
      if (heard.every((word, i) => soundsAlike(word, spoken[start + i]))) {
        return ''
      }
    }
    return heardText
  }

  const repeated = findRepeatedWords(heard, spoken)
  let matches = 0
  let echoLength = 0
  repeated.forEach((isRepeated, index) => {
    if (isRepeated) {
      matches += 1
      if (matches >= 3 && matches / (index + 1) >= 0.6) {
        echoLength = index + 1
      }
    }
  })
  return echoLength === 0 ? heardText : heardWords.slice(echoLength).join(' ')
}

/** The heard words that sound like nothing in what Aria said. */
export function getNewWords(heardText: string, spokenText: string): string[] {
  const spoken = toWords(spokenText).map(soundKey)
  return toWords(heardText).filter(
    (word) => !spoken.some((said) => soundsAlike(soundKey(word), said)),
  )
}
