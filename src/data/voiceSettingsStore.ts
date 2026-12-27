import type {
  ReplyLength,
  VoiceSettings,
  VoiceTone,
  VoiceLanguagePreference,
} from '../domain/types.ts'

export const VOICE_SETTINGS_STORAGE_KEY = 'aura-voice-settings'
export const MAX_CUSTOM_INSTRUCTIONS_LENGTH = 500

const VOICE_TONES: readonly VoiceTone[] = [
  'Friendly',
  'Formal',
  'Empathetic',
]
const REPLY_LENGTHS: readonly ReplyLength[] = ['Short', 'Detailed']
const LANGUAGES: readonly VoiceLanguagePreference[] = [
  'Auto-detect',
  'English',
  'Hindi',
  'Hinglish',
]

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  speed: 1,
  tone: 'Friendly',
  voiceId: '',
  language: 'Auto-detect',
  replyLength: 'Short',
  customInstructions: '',
}

export type VoiceSettingsErrorCode =
  | 'STORAGE_UNAVAILABLE'
  | 'STORAGE_READ_FAILED'
  | 'INVALID_SAVED_SETTINGS'
  | 'INVALID_SETTINGS'
  | 'STORAGE_WRITE_FAILED'
  | 'STORAGE_RESET_FAILED'

export interface VoiceSettingsError {
  code: VoiceSettingsErrorCode
  message: string
}

export interface VoiceSettingsStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export interface VoiceSettingsState {
  settings: VoiceSettings
  error: VoiceSettingsError | null
}

export type VoiceSettingsSaveResult =
  | { success: true }
  | { success: false; error: VoiceSettingsError }

function freshDefaults(): VoiceSettings {
  return { ...DEFAULT_VOICE_SETTINGS }
}

function resolveStorage(
  storage: VoiceSettingsStorage | null | undefined,
): VoiceSettingsStorage | null {
  if (storage !== undefined) {
    return storage
  }
  if (typeof window === 'undefined') {
    return null
  }

  try {
    return window.localStorage
  } catch {
    return null
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isOneOf<T extends string>(
  value: unknown,
  options: readonly T[],
): value is T {
  return typeof value === 'string' && options.some((option) => option === value)
}

export function isVoiceSettings(value: unknown): value is VoiceSettings {
  if (
    !isRecord(value) ||
    Object.keys(value).length !== 6 ||
    !Object.keys(value).every((key) =>
      [
        'speed',
        'tone',
        'voiceId',
        'language',
        'replyLength',
        'customInstructions',
      ].includes(key),
    )
  ) {
    return false
  }

  return (
    typeof value.speed === 'number' &&
    Number.isFinite(value.speed) &&
    value.speed >= 0.7 &&
    value.speed <= 1.3 &&
    isOneOf(value.tone, VOICE_TONES) &&
    typeof value.voiceId === 'string' &&
    value.voiceId.length <= 300 &&
    isOneOf(value.language, LANGUAGES) &&
    isOneOf(value.replyLength, REPLY_LENGTHS) &&
    typeof value.customInstructions === 'string' &&
    value.customInstructions.length <= MAX_CUSTOM_INSTRUCTIONS_LENGTH
  )
}

function settingsError(
  code: VoiceSettingsErrorCode,
  message: string,
): VoiceSettingsError {
  return { code, message }
}

export function loadVoiceSettings(
  storage?: VoiceSettingsStorage | null,
): VoiceSettingsState {
  const resolvedStorage = resolveStorage(storage)
  if (!resolvedStorage) {
    return {
      settings: freshDefaults(),
      error: settingsError(
        'STORAGE_UNAVAILABLE',
        'Browser storage is unavailable. Voice settings will reset when this page closes.',
      ),
    }
  }

  let serialized: string | null
  try {
    serialized = resolvedStorage.getItem(VOICE_SETTINGS_STORAGE_KEY)
  } catch {
    return {
      settings: freshDefaults(),
      error: settingsError(
        'STORAGE_READ_FAILED',
        'Saved voice settings could not be read. Defaults are being used.',
      ),
    }
  }

  if (serialized === null) {
    return { settings: freshDefaults(), error: null }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(serialized)
  } catch {
    return {
      settings: freshDefaults(),
      error: settingsError(
        'INVALID_SAVED_SETTINGS',
        'Saved voice settings are unreadable. Defaults are being used.',
      ),
    }
  }

  if (!isVoiceSettings(parsed)) {
    return {
      settings: freshDefaults(),
      error: settingsError(
        'INVALID_SAVED_SETTINGS',
        'Saved voice settings are invalid. Defaults are being used.',
      ),
    }
  }

  return { settings: parsed, error: null }
}

export function saveVoiceSettings(
  settings: VoiceSettings,
  storage?: VoiceSettingsStorage | null,
): VoiceSettingsSaveResult {
  const resolvedStorage = resolveStorage(storage)
  if (!resolvedStorage) {
    return {
      success: false,
      error: settingsError(
        'STORAGE_UNAVAILABLE',
        'Browser storage is unavailable. Voice settings cannot be saved.',
      ),
    }
  }
  if (!isVoiceSettings(settings)) {
    return {
      success: false,
      error: settingsError(
        'INVALID_SETTINGS',
        'Voice settings are invalid and were not saved.',
      ),
    }
  }

  try {
    resolvedStorage.setItem(
      VOICE_SETTINGS_STORAGE_KEY,
      JSON.stringify(settings),
    )
  } catch {
    return {
      success: false,
      error: settingsError(
        'STORAGE_WRITE_FAILED',
        'Voice settings could not be saved. They will reset when this page closes.',
      ),
    }
  }

  return { success: true }
}

export function resetVoiceSettings(
  storage?: VoiceSettingsStorage | null,
): VoiceSettingsState {
  const resolvedStorage = resolveStorage(storage)
  if (!resolvedStorage) {
    return {
      settings: freshDefaults(),
      error: settingsError(
        'STORAGE_UNAVAILABLE',
        'Browser storage is unavailable. Defaults apply for this page only.',
      ),
    }
  }

  try {
    resolvedStorage.removeItem(VOICE_SETTINGS_STORAGE_KEY)
  } catch {
    return {
      settings: freshDefaults(),
      error: settingsError(
        'STORAGE_RESET_FAILED',
        'Saved voice settings could not be cleared. Defaults apply for this page only.',
      ),
    }
  }

  return { settings: freshDefaults(), error: null }
}
