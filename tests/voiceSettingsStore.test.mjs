import assert from 'node:assert/strict'
import test from 'node:test'
import {
  DEFAULT_VOICE_SETTINGS,
  VOICE_SETTINGS_STORAGE_KEY,
  loadVoiceSettings,
  resetVoiceSettings,
  saveVoiceSettings,
} from '../src/data/voiceSettingsStore.ts'

function createStorage(initialValues = {}) {
  const values = new Map(Object.entries(initialValues))
  return {
    getItem(key) {
      return values.get(key) ?? null
    },
    setItem(key, value) {
      values.set(key, value)
    },
    removeItem(key) {
      values.delete(key)
    },
  }
}

test('uses defaults when no saved voice settings exist', () => {
  const state = loadVoiceSettings(createStorage())

  assert.deepEqual(state, { settings: DEFAULT_VOICE_SETTINGS, error: null })
})

test('persists valid settings and restores them on load', () => {
  const storage = createStorage()
  const settings = {
    ...DEFAULT_VOICE_SETTINGS,
    speed: 1.3,
    tone: 'Empathetic',
    voiceId: 'voice-one',
    language: 'Hindi',
    replyLength: 'Detailed',
    customInstructions: 'Use plain language.',
  }

  assert.deepEqual(saveVoiceSettings(settings, storage), { success: true })
  assert.deepEqual(loadVoiceSettings(storage), { settings, error: null })
})

test('rejects invalid and overlong settings instead of saving them', () => {
  const storage = createStorage()
  const invalidSettings = {
    ...DEFAULT_VOICE_SETTINGS,
    speed: 1.4,
  }
  const invalidSavedValue = JSON.stringify(invalidSettings)
  storage.setItem(VOICE_SETTINGS_STORAGE_KEY, invalidSavedValue)

  assert.equal(saveVoiceSettings(invalidSettings, storage).success, false)
  assert.equal(
    loadVoiceSettings(storage).error?.code,
    'INVALID_SAVED_SETTINGS',
  )
})

test('reports browser storage failures and still returns usable defaults', () => {
  const failingStorage = {
    getItem() {
      throw new Error('read denied')
    },
    setItem() {
      throw new Error('write denied')
    },
    removeItem() {
      throw new Error('remove denied')
    },
  }

  assert.equal(loadVoiceSettings(failingStorage).error?.code, 'STORAGE_READ_FAILED')
  assert.equal(
    saveVoiceSettings(DEFAULT_VOICE_SETTINGS, failingStorage).error?.code,
    'STORAGE_WRITE_FAILED',
  )
  const reset = resetVoiceSettings(failingStorage)
  assert.equal(reset.error?.code, 'STORAGE_RESET_FAILED')
  assert.deepEqual(reset.settings, DEFAULT_VOICE_SETTINGS)
})

test('reset removes saved settings and returns defaults', () => {
  const storage = createStorage({
    [VOICE_SETTINGS_STORAGE_KEY]: JSON.stringify({
      ...DEFAULT_VOICE_SETTINGS,
      speed: 1.2,
    }),
  })

  assert.deepEqual(resetVoiceSettings(storage), {
    settings: DEFAULT_VOICE_SETTINGS,
    error: null,
  })
  assert.equal(storage.getItem(VOICE_SETTINGS_STORAGE_KEY), null)
})
