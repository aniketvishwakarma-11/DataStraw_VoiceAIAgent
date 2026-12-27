import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { flushSync } from 'react-dom'
import {
  checkChatServiceStatus,
  ChatApiError,
  sendChatMessage,
} from './data/chatApi.ts'
import type { ChatServiceStatus } from './data/chatApi.ts'
import {
  loadCallHistory,
  MAX_SAVED_CALLS,
  persistCallHistory,
} from './data/callHistoryStore.ts'
import {
  loadDemoOrders,
  persistDemoOrders,
  resetDemoOrders,
} from './data/orderStore.ts'
import {
  MAX_CUSTOM_INSTRUCTIONS_LENGTH,
  loadVoiceSettings,
  resetVoiceSettings,
  saveVoiceSettings,
} from './data/voiceSettingsStore.ts'
import {
  MAX_CHAT_MESSAGE_LENGTH,
  type ChatMessage,
} from './domain/chat.ts'
import { replyToAgentMessage } from './domain/chatActions.ts'
import {
  appendCallTranscriptEntry,
  applyCallActionMetadata,
  createCallRecordDraft,
  finalizeCallRecord,
} from './domain/callRecords.ts'
import { hasDevanagari, resolveReplyLanguage } from './domain/language.ts'
import {
  GREETINGS,
  SILENCE_CHECK_INS,
  SILENCE_GOODBYES,
  TECHNICAL_PROBLEM,
} from './domain/replies.ts'
import { getManagerDashboardMetrics } from './domain/dashboardMetrics.ts'
import type {
  CallRecord,
  HandoffRecord,
  ReplyLanguage,
  VoiceSettings,
} from './domain/types.ts'
import type { CallHistoryState } from './data/callHistoryStore.ts'
import type { OrderStoreState } from './data/orderStore.ts'
import {
  getNextRecognitionLocale,
  getSpeechRecognitionConstructor,
  getSpeechRecognitionErrorMessage,
  getSpeechRecognitionLocale,
  getSpeechOutputLocale,
  getSpeechTimeoutMs,
  hasHindiVoice,
  isCustomersYes,
  pickVoice,
  shouldInterruptSpeech,
  shouldPauseForInterim,
  sortVoices,
} from './voice/speech.ts'
import type {
  SpeechRecognitionErrorEventLike,
  SpeechRecognitionLike,
} from './voice/speech.ts'
import { removeEcho } from './voice/echo.ts'
import './App.css'

interface ChatEntry extends ChatMessage {
  id: string
  responseTimeMs?: number
}

interface PendingCallEnd {
  callId: string
  endedAt: string
  voiceSettings: VoiceSettings
}

// Quiet time before Aria checks in, and again before she ends the call.
const SILENCE_TIMEOUT_MS = 10_000
// Chrome can deliver Aria's own words a few seconds after she stops speaking.
const ECHO_WINDOW_MS = 5_000
// Speech this soon after Aria stops must have begun while she was talking.
const OVERLAP_WINDOW_MS = 1_000
// Chrome confirms a phrase well within this time of its last change.
const FINAL_RESULT_WINDOW_MS = 4_000

/** The customer turn being answered, kept so later speech can be added to it. */
interface PendingTurn {
  text: string
  finishedAt: number
  previousMessages: ChatEntry[]
  previousCall: CallRecord | null
}

type VoiceState = 'idle' | 'listening' | 'thinking' | 'speaking'

const VOICE_STATE_LABELS: Record<VoiceState, string> = {
  idle: 'Text chat ready',
  listening: 'Listening',
  thinking: 'Thinking',
  speaking: 'Speaking',
}

function getVoiceId(voice: SpeechSynthesisVoice): string {
  return voice.voiceURI || `${voice.name}::${voice.lang}`
}

function formatCallDate(value: string): string {
  return new Date(value).toLocaleString()
}

function App() {
  const [demoOrderState, setDemoOrderState] = useState<OrderStoreState>(() =>
    loadDemoOrders(),
  )
  const [callHistoryState, setCallHistoryState] = useState<CallHistoryState>(
    () => loadCallHistory(),
  )
  const [selectedCallId, setSelectedCallId] = useState<string | null>(null)
  const [voiceSettingsState, setVoiceSettingsState] = useState(() =>
    loadVoiceSettings(),
  )
  const voiceSettings = voiceSettingsState.settings
  const [availableVoices, setAvailableVoices] = useState<
    SpeechSynthesisVoice[]
  >([])
  const [chatMessages, setChatMessages] = useState<ChatEntry[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: GREETINGS[resolveReplyLanguage(voiceSettings.language, [])],
    },
  ])
  const [draft, setDraft] = useState('')
  const [isSending, setIsSending] = useState(false)
  const [chatError, setChatError] = useState<string | null>(null)
  const [handoffRecord, setHandoffRecord] = useState<HandoffRecord | null>(null)
  const [isCallActive, setIsCallActive] = useState(false)
  const [voiceState, setVoiceState] = useState<VoiceState>('idle')
  const [voiceError, setVoiceError] = useState<string | null>(null)
  const [voicePreviewError, setVoicePreviewError] = useState<string | null>(
    null,
  )
  const [chatServiceStatus, setChatServiceStatus] =
    useState<ChatServiceStatus>({
      state: 'checking',
      message: 'Checking server-side AI configuration.',
    })
  const [interimTranscript, setInterimTranscript] = useState('')
  const dashboardMetrics = getManagerDashboardMetrics(
    callHistoryState.records,
  )
  const selectedCall = callHistoryState.records.find(
    (record) => record.callId === selectedCallId,
  )
  const messageId = useRef(0)
  const savedCallPanel = useRef<HTMLElement>(null)
  const transcriptBox = useRef<HTMLDivElement>(null)
  const chatMessagesRef = useRef(chatMessages)
  const demoOrderStateRef = useRef(demoOrderState)
  const callHistoryStateRef = useRef(callHistoryState)
  const activeCallRef = useRef<CallRecord | null>(null)
  const pendingCallEndRef = useRef<PendingCallEnd | null>(null)
  const callSequenceRef = useRef(0)
  const voiceSettingsRef = useRef<VoiceSettings>(voiceSettings)
  const availableVoicesRef = useRef<SpeechSynthesisVoice[]>([])
  const pendingTurnRef = useRef<PendingTurn | null>(null)
  const lastHeardRef = useRef({ text: '', at: 0 })
  const voiceCallActiveRef = useRef(false)
  const voiceStateRef = useRef<VoiceState>('idle')
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)
  const recognitionStartedRef = useRef(false)
  const recognitionEverStartedRef = useRef(false)
  const recognitionStartTimerRef = useRef<number | null>(null)
  const processedResultIndexRef = useRef(0)
  const recognitionRestartTimerRef = useRef<number | null>(null)
  const spokenTextRef = useRef('')
  const speechRunIdRef = useRef(0)
  const speechTimeoutRef = useRef<number | null>(null)
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null)
  const heardWhileSpeakingRef = useRef(false)
  const lastSpokenRef = useRef({ text: '', endedAt: 0 })
  const silenceTimerRef = useRef<number | null>(null)
  const hasCheckedInRef = useRef(false)
  const replyLanguageRef = useRef<ReplyLanguage>('English')
  const verifiedOrderIdRef = useRef<string | undefined>(undefined)

  useEffect(() => {
    let isMounted = true
    void checkChatServiceStatus().then((status) => {
      if (isMounted) {
        setChatServiceStatus(status)
      }
    })
    return () => {
      isMounted = false
    }
  }, [])

  useEffect(() => {
    // Scroll only the chat, never the page around it.
    transcriptBox.current?.scrollTo({ top: transcriptBox.current.scrollHeight })
  }, [chatMessages, isSending, interimTranscript, handoffRecord, chatError, voiceError])

  useEffect(() => {
    chatMessagesRef.current = chatMessages
  }, [chatMessages])

  useEffect(() => {
    demoOrderStateRef.current = demoOrderState
  }, [demoOrderState])

  useEffect(() => {
    callHistoryStateRef.current = callHistoryState
  }, [callHistoryState])

  useEffect(() => {
    const synthesis = window.speechSynthesis
    if (!synthesis) {
      return
    }

    function updateAvailableVoices() {
      const voices = sortVoices(synthesis.getVoices())
      availableVoicesRef.current = voices
      setAvailableVoices(voices)
    }

    updateAvailableVoices()
    synthesis.addEventListener('voiceschanged', updateAvailableVoices)
    return () => {
      synthesis.removeEventListener('voiceschanged', updateAvailableVoices)
    }
  }, [])

  useEffect(
    () => () => {
      voiceCallActiveRef.current = false
      if (recognitionRestartTimerRef.current !== null) {
        window.clearTimeout(recognitionRestartTimerRef.current)
      }
      if (recognitionStartTimerRef.current !== null) {
        window.clearTimeout(recognitionStartTimerRef.current)
      }
      if (silenceTimerRef.current !== null) {
        window.clearTimeout(silenceTimerRef.current)
      }
      if (speechTimeoutRef.current !== null) {
        window.clearTimeout(speechTimeoutRef.current)
      }
      if (recognitionRef.current && recognitionStartedRef.current) {
        recognitionRef.current.stop()
      }
      window.speechSynthesis?.cancel()
    },
    [],
  )

  useEffect(() => {
    // Refreshing or closing the page ends the call, so save it first.
    function saveCallBeforeLeaving() {
      pendingTurnRef.current = null
      stopVoiceCall()
    }
    window.addEventListener('pagehide', saveCallBeforeLeaving)
    return () => window.removeEventListener('pagehide', saveCallBeforeLeaving)
  })

  function openSavedCall(callId: string) {
    // Render the details first so there is something to scroll to.
    flushSync(() => setSelectedCallId(callId))
    savedCallPanel.current?.scrollIntoView({ behavior: 'smooth' })
  }

  function handleResetDemoData() {
    const resetState = resetDemoOrders()
    demoOrderStateRef.current = resetState
    setDemoOrderState(resetState)
  }

  function createCallId(): string {
    const randomId = globalThis.crypto?.randomUUID?.()
    if (randomId) {
      return `CALL-${randomId}`
    }

    const sequence = callSequenceRef.current
    callSequenceRef.current += 1
    return `CALL-${Date.now()}-${sequence}`
  }

  function saveCompletedCall(
    record: CallRecord,
    endedAt = new Date().toISOString(),
    settings = voiceSettingsRef.current,
  ) {
    if (!record.transcript.some((entry) => entry.speaker === 'customer')) {
      return
    }

    const completedRecord = finalizeCallRecord(
      record,
      endedAt,
      settings,
    )
    const retainedRecords = [
      completedRecord,
      ...callHistoryStateRef.current.records,
    ].slice(0, MAX_SAVED_CALLS)
    const saveResult = persistCallHistory(retainedRecords)
    const nextState = saveResult.success
      ? { records: saveResult.records, error: null }
      : { records: retainedRecords, error: saveResult.error }

    callHistoryStateRef.current = nextState
    setCallHistoryState(nextState)
    setSelectedCallId(completedRecord.callId)
  }

  function finalizePendingCallIfReady(callId: string | null) {
    const pendingEnd = pendingCallEndRef.current
    const activeCall = activeCallRef.current
    if (
      !callId ||
      !pendingEnd ||
      pendingEnd.callId !== callId ||
      activeCall?.callId !== callId
    ) {
      return
    }

    pendingCallEndRef.current = null
    activeCallRef.current = null
    saveCompletedCall(activeCall, pendingEnd.endedAt, pendingEnd.voiceSettings)
  }

  function handleVoiceSettingsChange(patch: Partial<VoiceSettings>) {
    const settings = { ...voiceSettingsRef.current, ...patch }
    voiceSettingsRef.current = settings
    const saveResult = saveVoiceSettings(settings)
    setVoiceSettingsState({
      settings,
      error: saveResult.success ? null : saveResult.error,
    })
    if (patch.language) {
      replyLanguageRef.current = resolveReplyLanguage(
        patch.language,
        getCustomerTexts(),
      )
      updateRecognitionLocale()
    }
  }

  function handleResetVoiceSettings() {
    const resetState = resetVoiceSettings()
    voiceSettingsRef.current = resetState.settings
    setVoiceSettingsState(resetState)
    replyLanguageRef.current = resolveReplyLanguage(
      resetState.settings.language,
      getCustomerTexts(),
    )
    updateRecognitionLocale()
    setVoicePreviewError(null)
  }

  function previewVoice(voice: SpeechSynthesisVoice) {
    if (
      typeof window.speechSynthesis === 'undefined' ||
      typeof SpeechSynthesisUtterance === 'undefined'
    ) {
      setVoicePreviewError('Speech preview is unavailable in this browser.')
      return
    }

    setVoicePreviewError(null)
    try {
      const settings = voiceSettingsRef.current
      const utterance = new SpeechSynthesisUtterance(
        GREETINGS[hasHindiVoice([voice]) ? 'Hindi' : 'English'],
      )
      utterance.voice = voice
      utterance.rate = settings.speed
      utterance.lang = voice.lang
      utterance.onerror = (event) => {
        setVoicePreviewError(
          `The browser could not preview this voice (${event.error}).`,
        )
      }
      window.speechSynthesis.cancel()
      window.speechSynthesis.speak(utterance)
    } catch {
      setVoicePreviewError('The browser could not start this voice preview.')
    }
  }

  function updateVoiceState(nextState: VoiceState) {
    voiceStateRef.current = nextState
    setVoiceState(nextState)
    if (nextState === 'listening') {
      restartSilenceTimer()
    } else {
      clearSilenceTimer()
    }
  }

  function clearSilenceTimer() {
    if (silenceTimerRef.current !== null) {
      window.clearTimeout(silenceTimerRef.current)
      silenceTimerRef.current = null
    }
  }

  function restartSilenceTimer() {
    clearSilenceTimer()
    // Do not count time spent on the browser's microphone permission prompt.
    if (voiceCallActiveRef.current && recognitionEverStartedRef.current) {
      silenceTimerRef.current = window.setTimeout(
        handleSilence,
        SILENCE_TIMEOUT_MS,
      )
    }
  }

  function handleSilence() {
    silenceTimerRef.current = null
    if (!voiceCallActiveRef.current || voiceStateRef.current !== 'listening') {
      return
    }
    if (hasCheckedInRef.current) {
      sayAsAria(SILENCE_GOODBYES[replyLanguageRef.current], stopVoiceCall)
      return
    }
    hasCheckedInRef.current = true
    sayAsAria(SILENCE_CHECK_INS[replyLanguageRef.current])
  }

  /** Says a line that is not a reply to the customer, such as the greeting. */
  function sayAsAria(text: string, onFinished?: () => void) {
    const nextMessages = [
      ...chatMessagesRef.current,
      createChatEntry('assistant', text),
    ]
    chatMessagesRef.current = nextMessages
    setChatMessages(nextMessages)
    if (activeCallRef.current) {
      activeCallRef.current = appendCallTranscriptEntry(
        activeCallRef.current,
        'aria',
        text,
        new Date().toISOString(),
      )
    }
    speakReply(text, replyLanguageRef.current, onFinished)
  }

  function getCustomerTexts(): string[] {
    return chatMessagesRef.current
      .filter((message) => message.role === 'user')
      .map((message) => message.text)
  }

  function updateRecognitionLocale() {
    const recognition = recognitionRef.current
    if (!recognition || !voiceCallActiveRef.current) {
      return
    }
    const locale = getNextRecognitionLocale(
      voiceSettingsRef.current.language,
      replyLanguageRef.current,
    )
    if (recognition.lang === locale) {
      return
    }
    // The new locale takes effect when onend restarts recognition.
    recognition.lang = locale
    if (recognitionStartedRef.current) {
      recognition.stop()
    }
  }

  function createChatEntry(
    role: ChatMessage['role'],
    text: string,
    responseTimeMs?: number,
  ): ChatEntry {
    const id = `chat-message-${messageId.current}`
    messageId.current += 1
    return {
      id,
      role,
      text,
      ...(responseTimeMs !== undefined ? { responseTimeMs } : {}),
    }
  }

  function cancelCurrentSpeech() {
    lastSpokenRef.current = {
      text: spokenTextRef.current,
      endedAt: performance.now(),
    }
    speechRunIdRef.current += 1
    spokenTextRef.current = ''
    clearSpeechTimeout()
    if (typeof window.speechSynthesis !== 'undefined') {
      window.speechSynthesis.cancel()
    }
  }

  function clearSpeechTimeout() {
    if (speechTimeoutRef.current !== null) {
      window.clearTimeout(speechTimeoutRef.current)
      speechTimeoutRef.current = null
    }
  }

  function speakReply(
    text: string,
    language: ReplyLanguage,
    onFinished?: () => void,
  ) {
    if (!voiceCallActiveRef.current) {
      return
    }

    if (
      typeof window.speechSynthesis === 'undefined' ||
      typeof SpeechSynthesisUtterance === 'undefined'
    ) {
      setVoiceError(
        'Speech output is unavailable in this browser. You can continue by reading the text reply.',
      )
      updateVoiceState('listening')
      onFinished?.()
      return
    }

    const runId = speechRunIdRef.current + 1
    speechRunIdRef.current = runId
    spokenTextRef.current = text
    clearSpeechTimeout()

    const finishSpeaking = () => {
      if (runId !== speechRunIdRef.current || !voiceCallActiveRef.current) {
        return
      }
      speechRunIdRef.current += 1
      clearSpeechTimeout()
      spokenTextRef.current = ''
      lastSpokenRef.current = { text, endedAt: performance.now() }
      updateVoiceState('listening')
      onFinished?.()
    }

    try {
      window.speechSynthesis.cancel()
      const utterance = new SpeechSynthesisUtterance(text)
      const settings = voiceSettingsRef.current
      const locale = getSpeechOutputLocale(text, language)
      const voice = pickVoice(
        availableVoicesRef.current,
        availableVoicesRef.current.find(
          (candidate) => getVoiceId(candidate) === settings.voiceId,
        ),
        text,
        locale,
      )
      if (!voice && hasDevanagari(text)) {
        setVoiceError(
          'No Hindi voice is available in this browser, so Aria may not be heard. Read the reply here, or choose Hinglish or English.',
        )
      }
      utterance.lang = voice?.lang ?? locale
      utterance.rate = settings.speed
      utterance.voice = voice
      utterance.onend = finishSpeaking
      utterance.onerror = (event) => {
        if (
          runId !== speechRunIdRef.current ||
          !voiceCallActiveRef.current
        ) {
          return
        }
        setVoiceError(
          `The browser could not speak this reply (${event.error}). The text is still available in the conversation.`,
        )
        finishSpeaking()
      }
      // Chrome can drop an unreferenced utterance and never fire its end event.
      utteranceRef.current = utterance
      speechTimeoutRef.current = window.setTimeout(() => {
        if (runId === speechRunIdRef.current) {
          window.speechSynthesis.cancel()
          finishSpeaking()
        }
      }, getSpeechTimeoutMs(text, settings.speed))
      updateVoiceState('speaking')
      window.speechSynthesis.speak(utterance)
    } catch {
      setVoiceError(
        'The browser could not start spoken output. The text reply is still available.',
      )
      finishSpeaking()
    }
  }

  /**
   * More speech arrived before the reply. Answer both parts as one turn, so
   * nothing is lost and "yes... wait" is never taken as a plain yes.
   */
  function addToPendingTurn(turn: PendingTurn, text: string, finishedAt: number) {
    pendingTurnRef.current = null
    chatMessagesRef.current = turn.previousMessages
    activeCallRef.current = turn.previousCall
    void sendChatTurn(`${turn.text} ${text}`, finishedAt)
  }

  async function sendChatTurn(
    messageText: string,
    finishedAt = performance.now(),
  ): Promise<void> {
    const text = messageText.trim().slice(0, MAX_CHAT_MESSAGE_LENGTH)
    if (text === '' || pendingTurnRef.current) {
      return
    }

    const activeCall = activeCallRef.current
    const callIdForTurn = activeCall?.callId ?? null
    const previousMessages = chatMessagesRef.current
    const turn: PendingTurn = {
      text,
      finishedAt,
      previousMessages,
      previousCall: activeCall,
    }
    pendingTurnRef.current = turn
    if (activeCall) {
      activeCallRef.current = appendCallTranscriptEntry(
        activeCall,
        'customer',
        text,
        new Date().toISOString(),
      )
    }

    const pendingMessages = [
      ...previousMessages,
      createChatEntry('user', text),
    ]
    chatMessagesRef.current = pendingMessages
    setChatMessages(pendingMessages)
    setIsSending(true)
    setChatError(null)
    hasCheckedInRef.current = false
    if (voiceCallActiveRef.current) {
      if (voiceStateRef.current === 'speaking') {
        cancelCurrentSpeech()
      }
      updateVoiceState('thinking')
    }

    try {
      const agentReply = await sendChatMessage(
        pendingMessages.map(({ role, text: currentText }) => ({
          role,
          text: currentText,
        })),
        {
          tone: voiceSettingsRef.current.tone,
          language: voiceSettingsRef.current.language,
          replyLength: voiceSettingsRef.current.replyLength,
          customInstructions: voiceSettingsRef.current.customInstructions,
        },
      )
      if (pendingTurnRef.current !== turn) {
        return
      }
      setChatServiceStatus({
        state: 'configured',
        message: 'Gemini is configured on the server.',
      })
      const actionResult = replyToAgentMessage(
        agentReply,
        demoOrderStateRef.current.orders,
        {
          tone: voiceSettingsRef.current.tone,
          replyLength: voiceSettingsRef.current.replyLength,
        },
        verifiedOrderIdRef.current,
      )
      replyLanguageRef.current = agentReply.language
      if (
        actionResult.callMetadata.customerVerified &&
        actionResult.callMetadata.orderId
      ) {
        verifiedOrderIdRef.current = actionResult.callMetadata.orderId
      }
      let assistantText = actionResult.assistantText
      let callMetadata = actionResult.callMetadata

      if (actionResult.ordersChanged) {
        const storageResult = persistDemoOrders(actionResult.orders)
        const nextOrderState = storageResult.success
          ? { orders: actionResult.orders, error: null }
          : { orders: actionResult.orders, error: storageResult.error }
        demoOrderStateRef.current = nextOrderState
        setDemoOrderState(nextOrderState)
        if (!storageResult.success) {
          assistantText +=
            ' The status changed for this session, but it could not be saved in browser storage and may revert after refresh.'
          callMetadata = { ...callMetadata, resolved: false }
        }
      }

      if (actionResult.handoff) {
        setHandoffRecord(actionResult.handoff)
      }

      const responseTimeMs = Math.max(0, performance.now() - finishedAt)
      const currentCall = activeCallRef.current
      if (callIdForTurn && currentCall?.callId === callIdForTurn) {
        let updatedCall = appendCallTranscriptEntry(
          currentCall,
          'aria',
          assistantText,
          new Date().toISOString(),
        )
        updatedCall = applyCallActionMetadata(
          updatedCall,
          callMetadata,
          actionResult.handoff,
        )
        activeCallRef.current = updatedCall
      }

      const nextMessages = [
        ...pendingMessages,
        createChatEntry('assistant', assistantText, responseTimeMs),
      ]
      chatMessagesRef.current = nextMessages
      setChatMessages(nextMessages)
      if (voiceCallActiveRef.current) {
        speakReply(assistantText, agentReply.language)
        updateRecognitionLocale()
      }
    } catch (error) {
      if (pendingTurnRef.current !== turn) {
        return
      }
      setChatServiceStatus(
        error instanceof ChatApiError && error.code === 'MISSING_API_KEY'
          ? { state: 'missing', message: error.message }
          : {
              state: 'unavailable',
              message:
                error instanceof Error
                  ? `AI service unavailable: ${error.message}`
                  : 'AI service unavailable. Check the connection and retry.',
            },
      )
      setChatError(
        error instanceof Error
          ? error.message
          : 'The chat request failed unexpectedly. Please try again.',
      )
      if (voiceCallActiveRef.current) {
        // Keep what the customer said, so the next request still has it.
        sayAsAria(TECHNICAL_PROBLEM[replyLanguageRef.current])
      } else if (!callIdForTurn) {
        chatMessagesRef.current = previousMessages
        setChatMessages(previousMessages)
        setDraft(text)
      }
    } finally {
      if (pendingTurnRef.current === turn) {
        finalizePendingCallIfReady(callIdForTurn)
        pendingTurnRef.current = null
        setIsSending(false)
      }
    }
  }

  function stopVoiceCall() {
    voiceCallActiveRef.current = false
    setIsCallActive(false)
    updateVoiceState('idle')
    setInterimTranscript('')
    if (recognitionStartTimerRef.current !== null) {
      window.clearTimeout(recognitionStartTimerRef.current)
      recognitionStartTimerRef.current = null
    }
    speechRunIdRef.current += 1
    spokenTextRef.current = ''
    clearSpeechTimeout()

    if (recognitionRestartTimerRef.current !== null) {
      window.clearTimeout(recognitionRestartTimerRef.current)
      recognitionRestartTimerRef.current = null
    }

    const recognition = recognitionRef.current
    recognitionRef.current = null
    if (recognition && recognitionStartedRef.current) {
      recognitionStartedRef.current = false
      try {
        recognition.stop()
      } catch {
        setVoiceError(
          'Speech recognition did not stop cleanly. Reload the page before starting another call.',
        )
      }
    }

    if (typeof window.speechSynthesis !== 'undefined') {
      window.speechSynthesis.cancel()
    }

    const activeCall = activeCallRef.current
    if (activeCall) {
      if (pendingTurnRef.current) {
        pendingCallEndRef.current = {
          callId: activeCall.callId,
          endedAt: new Date().toISOString(),
          voiceSettings: { ...voiceSettingsRef.current },
        }
      } else {
        activeCallRef.current = null
        saveCompletedCall(activeCall)
      }
    }
  }

  function startRecognition(recognition: SpeechRecognitionLike) {
    if (!voiceCallActiveRef.current || recognitionStartedRef.current) {
      return
    }

    recognitionStartedRef.current = true
    try {
      recognition.start()
    } catch {
      recognitionStartedRef.current = false
      setVoiceError(
        'Speech recognition could not start. Check microphone permission and try starting the call again.',
      )
      stopVoiceCall()
    }
  }

  function handleSpeechRecognitionError(
    event: SpeechRecognitionErrorEventLike,
  ) {
    const message = getSpeechRecognitionErrorMessage(event.error)
    if (!message) {
      return
    }

    stopVoiceCall()
    setVoiceError(message)
  }

  function startVoiceCall() {
    setVoiceError(null)
    const Recognition = getSpeechRecognitionConstructor(window)
    if (!Recognition) {
      setVoiceError(
        'Speech recognition is not supported in this browser. Try a supported browser or continue with text chat.',
      )
      return
    }
    if (
      typeof window.speechSynthesis === 'undefined' ||
      typeof SpeechSynthesisUtterance === 'undefined'
    ) {
      setVoiceError(
        'Speech output is not supported in this browser. Continue with text chat or use a supported browser.',
      )
      return
    }

    let recognition: SpeechRecognitionLike
    try {
      recognition = new Recognition()
    } catch {
      setVoiceError(
        'The browser could not create a speech recognizer. Continue with text chat or try another browser.',
      )
      return
    }
    recognition.continuous = true
    recognition.interimResults = true
    recognition.maxAlternatives = 1
    recognition.lang = getSpeechRecognitionLocale(
      voiceSettingsRef.current.language,
    )
    pendingCallEndRef.current = null
    activeCallRef.current = createCallRecordDraft(
      createCallId(),
      new Date().toISOString(),
      voiceSettingsRef.current,
    )
    // A new call is a new customer: nothing from the last one may carry over.
    replyLanguageRef.current = resolveReplyLanguage(
      voiceSettingsRef.current.language,
      [],
    )
    verifiedOrderIdRef.current = undefined
    hasCheckedInRef.current = false
    lastSpokenRef.current = { text: '', endedAt: 0 }
    heardWhileSpeakingRef.current = false
    lastHeardRef.current = { text: '', at: 0 }
    chatMessagesRef.current = []
    setChatMessages([])
    setHandoffRecord(null)
    setChatError(null)
    setDraft('')
    recognition.onstart = () => {
      if (recognitionRef.current !== recognition) {
        return
      }
      const isFirstStart = !recognitionEverStartedRef.current
      recognitionEverStartedRef.current = true
      if (recognitionStartTimerRef.current !== null) {
        window.clearTimeout(recognitionStartTimerRef.current)
        recognitionStartTimerRef.current = null
      }
      // Chrome restarts recognition often; only the first start is the pickup.
      if (isFirstStart && voiceCallActiveRef.current) {
        sayAsAria(GREETINGS[replyLanguageRef.current])
      }
    }
    recognition.onresult = (event) => {
      if (recognitionRef.current !== recognition) {
        return
      }
      const finalParts: string[] = []
      const interimParts: string[] = []
      let finalConfidence = 1
      const firstNewResult = Math.max(
        event.resultIndex,
        processedResultIndexRef.current,
      )

      for (let index = firstNewResult; index < event.results.length; index += 1) {
        const result = event.results[index]
        const alternative = result[0]
        const transcript = alternative.transcript.trim()
        if (result.isFinal) {
          processedResultIndexRef.current = index + 1
          if (transcript !== '') {
            finalParts.push(transcript)
            const confidence = Number.isFinite(alternative.confidence)
              ? alternative.confidence
              : 0
            finalConfidence = Math.min(
              finalConfidence,
              confidence,
            )
          }
        } else if (transcript !== '') {
          interimParts.push(transcript)
        }
      }

      const { text: lastSpoken, endedAt } = lastSpokenRef.current
      const recentlySpoken =
        performance.now() - endedAt < ECHO_WINDOW_MS ? lastSpoken : ''
      if (
        voiceStateRef.current === 'speaking' ||
        performance.now() - endedAt < OVERLAP_WINDOW_MS
      ) {
        heardWhileSpeakingRef.current = true
      }
      const startedWhileSpeaking = heardWhileSpeakingRef.current
      if (finalParts.length > 0) {
        heardWhileSpeakingRef.current = false
      }
      const withoutEcho = (text: string) =>
        [recentlySpoken, spokenTextRef.current].reduce(
          (remaining, spoken) =>
            removeEcho(remaining, spoken, startedWhileSpeaking),
          text,
        )

      // The last change in what is heard is the closest sign of when the
      // customer stopped; the final result arrives some time later.
      const now = performance.now()
      const interimHeard = interimParts.join(' ')
      if (interimHeard !== '' && interimHeard !== lastHeardRef.current.text) {
        lastHeardRef.current = { text: interimHeard, at: now }
      }
      const finishedAt =
        now - lastHeardRef.current.at < FINAL_RESULT_WINDOW_MS
          ? lastHeardRef.current.at
          : now
      if (finalParts.length > 0) {
        lastHeardRef.current = { text: '', at: 0 }
      }

      const interimText = withoutEcho(interimHeard)
      if (
        voiceStateRef.current === 'speaking' &&
        voiceCallActiveRef.current &&
        shouldPauseForInterim(interimText, spokenTextRef.current)
      ) {
        cancelCurrentSpeech()
        updateVoiceState('listening')
      }
      setInterimTranscript(
        voiceStateRef.current === 'speaking' ? '' : interimText,
      )
      const heardText = finalParts.join(' ').trim()
      const finalText =
        voiceStateRef.current === 'listening' &&
        isCustomersYes(heardText, recentlySpoken)
          ? heardText
          : withoutEcho(heardText)
      if (
        voiceStateRef.current === 'listening' &&
        (finalText || interimParts.length > 0)
      ) {
        restartSilenceTimer()
      }
      if (!finalText || !voiceCallActiveRef.current) {
        return
      }

      if (pendingTurnRef.current) {
        addToPendingTurn(pendingTurnRef.current, finalText, finishedAt)
        return
      }

      if (voiceStateRef.current === 'speaking') {
        if (
          !shouldInterruptSpeech(
            finalText,
            spokenTextRef.current,
            finalConfidence,
          )
        ) {
          return
        }
        cancelCurrentSpeech()
      }

      void sendChatTurn(finalText, finishedAt)
    }
    recognition.onerror = (event) => {
      if (recognitionRef.current === recognition) {
        handleSpeechRecognitionError(event)
      }
    }
    recognition.onend = () => {
      if (recognitionRef.current !== recognition) {
        return
      }
      recognitionStartedRef.current = false
      processedResultIndexRef.current = 0
      if (!voiceCallActiveRef.current) {
        return
      }
      if (recognitionRestartTimerRef.current !== null) {
        window.clearTimeout(recognitionRestartTimerRef.current)
      }
      recognitionRestartTimerRef.current = window.setTimeout(() => {
        recognitionRestartTimerRef.current = null
        startRecognition(recognition)
      }, 300)
    }

    voiceCallActiveRef.current = true
    setIsCallActive(true)
    recognitionRef.current = recognition
    recognitionEverStartedRef.current = false
    updateVoiceState('listening')
    recognitionStartTimerRef.current = window.setTimeout(() => {
      recognitionStartTimerRef.current = null
      if (
        voiceCallActiveRef.current &&
        !recognitionEverStartedRef.current
      ) {
        setVoiceError(
          'The microphone did not become ready. Check browser permission, end the call, or continue with text chat.',
        )
        stopVoiceCall()
      }
    }, 15_000)
    startRecognition(recognition)
  }

  function handleChatSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setDraft('')
    void sendChatTurn(draft)
  }

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>
      <header className="topbar">
        <a className="brand" href="/" aria-label="Aura Skincare support home">
          <span className="brand-mark" aria-hidden="true">
            A
          </span>
          <span>
            <span className="brand-name">AURA SKINCARE</span>
            <span className="brand-subtitle">Support studio</span>
          </span>
        </a>

        <div className="build-status">
          <span className="build-status-dot" aria-hidden="true" />
          Demo workspace
        </div>
      </header>

      <main className="main-content" id="main-content" tabIndex={-1}>
        <section className="page-heading" aria-labelledby="page-title">
          <div className="page-heading-main">
            <h1 id="page-title">Aria support workspace</h1>
            <p
              className={`provider-status provider-status-${chatServiceStatus.state}`}
              role="status"
              aria-live="polite"
            >
              <strong>
                AI service:{' '}
                {chatServiceStatus.state === 'checking'
                  ? 'Checking'
                  : chatServiceStatus.state === 'configured'
                    ? 'Configured'
                    : chatServiceStatus.state === 'missing'
                      ? 'Not configured'
                      : 'Unavailable'}
              </strong>{' '}
              {chatServiceStatus.message}
            </p>
          </div>

          <div className="call-state" role="status" aria-live="polite">
            <span
              className={`call-state-dot${isCallActive ? ' call-state-dot-active' : ''}`}
              aria-hidden="true"
            />
            <span>
              <span className="call-state-label">SESSION</span>
              <strong>
                {isCallActive
                  ? VOICE_STATE_LABELS[voiceState]
                  : VOICE_STATE_LABELS.idle}
              </strong>
            </span>
          </div>
        </section>

        <div className="workspace-grid">
          <div className="main-column">
            <section className="panel conversation-panel" aria-labelledby="conversation-title">
              <div className="panel-heading conversation-heading">
                <div>
                  <p className="eyebrow">VOICE AND TEXT SESSION</p>
                  <h2 id="conversation-title">Conversation</h2>
                </div>
                <div className="voice-call-buttons">
                  <span className="connection-badge chat-connection-badge">
                    <span className="connection-dot" aria-hidden="true" />
                    {VOICE_STATE_LABELS[isCallActive ? voiceState : 'idle']}
                  </span>
                  <button
                    className="button button-primary"
                    type="button"
                    onClick={startVoiceCall}
                    disabled={isCallActive || isSending}
                  >
                    <span className="button-indicator" aria-hidden="true" />
                    Start call
                  </button>
                  <button
                    className="button button-secondary"
                    type="button"
                    onClick={stopVoiceCall}
                    disabled={!isCallActive}
                  >
                    End call
                  </button>
                </div>
              </div>

              <div
                className="chat-transcript"
                ref={transcriptBox}
                role="log"
                aria-label="Conversation with Aria"
                aria-live="polite"
                aria-relevant="additions text"
                aria-busy={isSending}
              >
                {chatMessages.map((message) => (
                  <article
                    className={`chat-message chat-message-${message.role}`}
                    key={message.id}
                  >
                    <span className="chat-message-speaker">
                      {message.role === 'assistant' ? 'Aria' : 'You'}
                    </span>
                    <p>{message.text}</p>
                    {message.responseTimeMs !== undefined ? (
                      <small className="chat-response-delay">
                        Response time: {(message.responseTimeMs / 1000).toFixed(2)}s
                      </small>
                    ) : null}
                  </article>
                ))}
                {isSending ? (
                  <p className="chat-pending" role="status">
                    {isCallActive ? 'Thinking…' : 'Aria is responding…'}
                  </p>
                ) : null}
                {isCallActive && interimTranscript ? (
                  <p className="speech-interim" aria-live="off">
                    Hearing: {interimTranscript}
                  </p>
                ) : null}
              </div>

              {chatError ? (
                <p className="chat-error" role="alert">
                  {chatError}
                  <span className="chat-error-recovery">
                    {isCallActive
                      ? 'Please say it again.'
                      : 'Your message is back in the box below. Send it again when ready.'}
                  </span>
                </p>
              ) : null}

              {voiceError ? (
                <p className="voice-error" role="alert">
                  {voiceError}
                </p>
              ) : null}

              {handoffRecord ? (
                <div className="handoff-notice" role="status">
                  <strong>Simulated handoff prepared</strong>
                  <dl className="handoff-context">
                    <div>
                      <dt>Customer</dt>
                      <dd>{handoffRecord.customerName ?? 'Not provided'}</dd>
                    </div>
                    <div>
                      <dt>Order</dt>
                      <dd>{handoffRecord.orderId ?? 'Not provided'}</dd>
                    </div>
                    <div>
                      <dt>Reason</dt>
                      <dd>{handoffRecord.reason}</dd>
                    </div>
                  </dl>
                  <p><strong>Summary:</strong> {handoffRecord.summary}</p>
                  <small>
                    This demo does not connect a live person. In a live system,
                    this context would be shared with a support teammate.
                  </small>
                </div>
              ) : null}

              <form
                className="chat-composer"
                onSubmit={handleChatSubmit}
                aria-busy={isSending}
              >
                <label className="visually-hidden" htmlFor="chat-message">
                  Message Aria
                </label>
                <textarea
                  id="chat-message"
                  maxLength={MAX_CHAT_MESSAGE_LENGTH}
                  onChange={(event) => {
                    setDraft(event.target.value)
                    if (voiceStateRef.current === 'listening') {
                      restartSilenceTimer()
                    }
                  }}
                  placeholder="Write a message to Aria…"
                  required
                  rows={2}
                  value={draft}
                  disabled={isSending}
                />
                <div className="chat-composer-footer">
                  <p>For order help, Aria may ask for your order ID and phone digits.</p>
                  <button
                    className="button button-primary"
                    type="submit"
                    disabled={isSending || draft.trim() === ''}
                  >
                    {isSending ? 'Sending…' : 'Send message'}
                  </button>
                </div>
              </form>
            </section>

            <section
              className="panel sample-orders-panel"
              aria-labelledby="sample-orders-title"
            >
              <div className="sample-orders-heading">
                <div>
                  <p className="eyebrow">TEST HELPER</p>
                  <h2 id="sample-orders-title">Sample orders</h2>
                  <p className="sample-orders-description">
                    Use these details to try order verification. Phone digits shown
                    are the last four.
                  </p>
                </div>
                <button
                  className="button button-secondary reset-button"
                  type="button"
                  onClick={handleResetDemoData}
                >
                  Reset demo data
                </button>
              </div>

              {demoOrderState.error ? (
                <p className="storage-error" role="alert">
                  {demoOrderState.error.message}
                </p>
              ) : (
                <p className="storage-note" role="status">
                  Order status changes use this browser's storage. Use only the
                  fictional sample data for this demo.
                </p>
              )}

              <div className="order-table-scroll">
                <table className="order-table">
                  <caption className="visually-hidden">
                    Aura Skincare sample orders and phone verification digits
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Order ID</th>
                      <th scope="col">Customer</th>
                      <th scope="col">Phone (last 4)</th>
                      <th scope="col">Item</th>
                      <th scope="col">Value</th>
                      <th scope="col">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {demoOrderState.orders.map((order) => (
                      <tr key={order.id}>
                        <td className="order-id">{order.id}</td>
                        <td>{order.customerName}</td>
                        <td className="phone-digits">{order.phoneLastFour}</td>
                        <td>{order.item}</td>
                        <td>Rs. {order.valueRupees.toLocaleString('en-IN')}</td>
                        <td>
                          <span className="order-status">{order.status}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section
              className="panel history-panel"
              aria-labelledby="history-title"
            >
              <div className="panel-heading">
                <div>
                  <p className="eyebrow">RECENT ACTIVITY</p>
                  <h2 id="history-title">Call history</h2>
                </div>
                <span className="history-count">
                  {callHistoryState.records.length}{' '}
                  {callHistoryState.records.length === 1 ? 'call' : 'calls'}
                </span>
              </div>

              <p className="history-storage-note">
                {callHistoryState.error
                  ? 'Call history storage needs attention.'
                  : 'Completed calls are saved in this browser.'}{' '}
                The newest {MAX_SAVED_CALLS} calls are kept.
              </p>

              {callHistoryState.error ? (
                <p className="storage-error" role="alert">
                  {callHistoryState.error.message}
                </p>
              ) : null}

              {callHistoryState.records.length > 0 ? (
                <div className="history-record-list" aria-label="Saved calls">
                  {callHistoryState.records.map((record) => (
                    <button
                      className={`history-record${selectedCallId === record.callId ? ' history-record-selected' : ''}`}
                      type="button"
                      key={record.callId}
                      aria-pressed={selectedCallId === record.callId}
                      onClick={() => openSavedCall(record.callId)}
                    >
                      <span className="history-record-heading">
                        <strong>
                          {record.customerIntent.replaceAll('_', ' ')}
                        </strong>
                        <span>{record.resolutionStatus.replaceAll('_', ' ')}</span>
                      </span>
                      <small>{formatCallDate(record.startedAt)}</small>
                      <span className="history-record-summary">
                        {record.callSummary}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="history-empty">
                  <span className="history-mark" aria-hidden="true">—</span>
                  <p>
                    Completed voice calls with a customer message will appear
                    here.
                  </p>
                </div>
              )}
            </section>
          </div>

          <aside className="side-column" aria-label="Support manager panels">
            <section
              className="panel dashboard-panel"
              aria-labelledby="dashboard-title"
            >
              <div className="panel-heading">
                <div>
                  <p className="eyebrow">TEAM OVERVIEW</p>
                  <h2 id="dashboard-title">Manager dashboard</h2>
                </div>
              </div>

              <p className="dashboard-note">
                Metrics summarize the latest {MAX_SAVED_CALLS} calls retained
                in this browser. Handed-off and unresolved calls are listed
                for follow-up.
              </p>

              {callHistoryState.error ? (
                <p className="dashboard-error" role="alert">
                  Dashboard data may be incomplete because call history could
                  not be fully saved or loaded: {callHistoryState.error.message}
                </p>
              ) : null}

              <div className="dashboard-metrics">
                <div className="dashboard-metric">
                  <span>Calls handled</span>
                  <strong>{dashboardMetrics.callsHandled}</strong>
                </div>
                <div className="dashboard-metric">
                  <span>Resolved</span>
                  <strong>
                    {dashboardMetrics.resolutionRatePercent === null
                      ? '—'
                      : `${dashboardMetrics.resolutionRatePercent}%`}
                  </strong>
                  <small>
                    {dashboardMetrics.resolvedCalls} of{' '}
                    {dashboardMetrics.callsHandled} calls
                  </small>
                </div>
                <div className="dashboard-metric">
                  <span>Needs follow-up</span>
                  <strong>{dashboardMetrics.followUpCalls.length}</strong>
                </div>
              </div>

              <section className="dashboard-section" aria-labelledby="top-reasons-title">
                <h3 id="top-reasons-title">Top call reasons</h3>
                {dashboardMetrics.topReasons.length > 0 ? (
                  <ol className="dashboard-reason-list">
                    {dashboardMetrics.topReasons.map(({ intent, count }) => (
                      <li key={intent}>
                        <span>{intent.replaceAll('_', ' ')}</span>
                        <strong>{count}</strong>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="dashboard-empty">
                    Call reasons will appear after completed calls are saved.
                  </p>
                )}
              </section>

              <section
                className="dashboard-section"
                aria-labelledby="follow-up-title"
              >
                <h3 id="follow-up-title">Calls needing follow-up</h3>
                {dashboardMetrics.followUpCalls.length > 0 ? (
                  <div className="dashboard-follow-up-list">
                    {dashboardMetrics.followUpCalls.slice(0, 3).map((record) => (
                      <button
                        className="dashboard-follow-up"
                        type="button"
                        key={record.callId}
                        onClick={() => openSavedCall(record.callId)}
                        aria-label={`Review ${record.customerIntent.replaceAll('_', ' ')} call ${record.callId}, ${record.resolutionStatus.replaceAll('_', ' ')}`}
                      >
                        <span className="dashboard-follow-up-heading">
                          <strong>
                            {record.customerIntent.replaceAll('_', ' ')}
                          </strong>
                          <span>
                            {record.resolutionStatus.replaceAll('_', ' ')}
                          </span>
                        </span>
                        <small>
                          {record.orderId ? `${record.orderId} · ` : ''}
                          {formatCallDate(record.startedAt)}
                        </small>
                        <span className="dashboard-follow-up-summary">
                          {record.callSummary}
                        </span>
                      </button>
                    ))}
                    {dashboardMetrics.followUpCalls.length > 3 ? (
                      <p className="dashboard-empty">
                        Showing the 3 most recent of{' '}
                        {dashboardMetrics.followUpCalls.length} calls needing
                        follow-up.
                      </p>
                    ) : null}
                  </div>
                ) : (
                  <p className="dashboard-empty">
                    No saved calls currently need follow-up.
                  </p>
                )}
              </section>
            </section>

            <section className="panel manager-panel" aria-labelledby="manager-title">
              <div className="panel-heading">
                <div>
                  <p className="eyebrow">MANAGER</p>
                  <h2 id="manager-title">Voice controls</h2>
                </div>
                <span className="panel-count">06</span>
              </div>

              <div className="manager-settings">
                <label className="setting-field" htmlFor="speech-speed">
                  <span className="setting-label-row">
                    <span>Speech speed</span>
                    <strong>{voiceSettings.speed.toFixed(1)}x</strong>
                  </span>
                  <input
                    id="speech-speed"
                    type="range"
                    min="0.7"
                    max="1.3"
                    step="0.1"
                    value={voiceSettings.speed}
                    onChange={(event) =>
                      handleVoiceSettingsChange({
                        speed: Number(event.currentTarget.value),
                      })
                    }
                  />
                  <small>Applies to the next spoken reply.</small>
                </label>

                <label className="setting-field" htmlFor="voice-tone">
                  Response tone
                  <select
                    id="voice-tone"
                    value={voiceSettings.tone}
                    onChange={(event) => {
                      const value = event.currentTarget.value
                      if (
                        value === 'Friendly' ||
                        value === 'Formal' ||
                        value === 'Empathetic'
                      ) {
                        handleVoiceSettingsChange({ tone: value })
                      }
                    }}
                  >
                    <option value="Friendly">Friendly</option>
                    <option value="Formal">Formal</option>
                    <option value="Empathetic">Empathetic</option>
                  </select>
                  <small>Changes the wording of Aria's next reply.</small>
                </label>

                <label className="setting-field" htmlFor="system-voice">
                  System voice
                  <select
                    id="system-voice"
                    value={
                      voiceSettings.voiceId === '' ||
                      availableVoices.some(
                        (voice) =>
                          getVoiceId(voice) === voiceSettings.voiceId,
                      )
                        ? voiceSettings.voiceId
                        : ''
                    }
                    onChange={(event) => {
                      const value = event.currentTarget.value
                      if (
                        value === '' ||
                        availableVoices.some(
                          (voice) => getVoiceId(voice) === value,
                        )
                      ) {
                        handleVoiceSettingsChange({ voiceId: value })
                      }
                    }}
                  >
                    <option value="">Automatic (best voice for Aria)</option>
                    {availableVoices.map((voice) => (
                      <option key={getVoiceId(voice)} value={getVoiceId(voice)}>
                        {voice.name} ({voice.lang})
                      </option>
                    ))}
                  </select>
                </label>

                {availableVoices.length > 0 ? (
                  <div className="voice-preview-section">
                    <span className="setting-field-label">
                      Preview available voices
                    </span>
                    <div className="voice-preview-list">
                      {availableVoices.map((voice) => (
                        <div
                          className="voice-preview-row"
                          key={getVoiceId(voice)}
                        >
                          <span>
                            <strong>{voice.name}</strong>
                            <small>{voice.lang}</small>
                          </span>
                          <button
                            className="preview-button"
                            type="button"
                            onClick={() => previewVoice(voice)}
                            disabled={isCallActive}
                            aria-label={`Preview ${voice.name} voice`}
                          >
                            Preview
                          </button>
                        </div>
                      ))}
                    </div>
                    {!hasHindiVoice(availableVoices) ? (
                      <small className="setting-help" role="status">
                        No Hindi voice was found, so Hindi replies may not be
                        spoken. Chrome adds one when it is online.
                      </small>
                    ) : null}
                  </div>
                ) : (
                  <p className="setting-help">
                    No system voices are currently available. The browser
                    default will be used if speech output is supported.
                  </p>
                )}

                {voiceSettings.voiceId !== '' &&
                !availableVoices.some(
                  (voice) => getVoiceId(voice) === voiceSettings.voiceId,
                ) ? (
                  <p className="setting-help" role="status">
                    The saved voice is unavailable here, so Aria picks the best
                    one she can find.
                  </p>
                ) : null}

                {voicePreviewError ? (
                  <p className="settings-error" role="alert">
                    {voicePreviewError}
                  </p>
                ) : null}

                <label className="setting-field" htmlFor="reply-language">
                  Language preference
                  <select
                    id="reply-language"
                    value={voiceSettings.language}
                    onChange={(event) => {
                      const value = event.currentTarget.value
                      if (
                        value === 'Auto-detect' ||
                        value === 'English' ||
                        value === 'Hindi' ||
                        value === 'Hinglish'
                      ) {
                        handleVoiceSettingsChange({ language: value })
                      }
                    }}
                  >
                    <option value="Auto-detect">Auto-detect</option>
                    <option value="English">English</option>
                    <option value="Hindi">Hindi</option>
                    <option value="Hinglish">Hinglish (best effort)</option>
                  </select>
                  <small>
                    Applies from Aria's next reply. Auto-detect starts listening
                    in English (India) and switches to Hindi when the customer
                    does. Hindi and Hinglish listen in Hindi from the start.
                  </small>
                </label>

                <label className="setting-field" htmlFor="reply-length">
                  Reply length
                  <select
                    id="reply-length"
                    value={voiceSettings.replyLength}
                    onChange={(event) => {
                      const value = event.currentTarget.value
                      if (value === 'Short' || value === 'Detailed') {
                        handleVoiceSettingsChange({ replyLength: value })
                      }
                    }}
                  >
                    <option value="Short">Short</option>
                    <option value="Detailed">Detailed</option>
                  </select>
                </label>

                <label
                  className="setting-field"
                  htmlFor="custom-instructions"
                >
                  Custom instructions
                  <textarea
                    id="custom-instructions"
                    maxLength={MAX_CUSTOM_INSTRUCTIONS_LENGTH}
                    rows={3}
                    value={voiceSettings.customInstructions}
                    onChange={(event) =>
                      handleVoiceSettingsChange({
                        customInstructions: event.currentTarget.value,
                      })
                    }
                    placeholder="Optional guidance for Aria's replies"
                  />
                  <small>
                    {voiceSettings.customInstructions.length}/
                    {MAX_CUSTOM_INSTRUCTIONS_LENGTH} characters. Aura policies
                    always take priority.
                  </small>
                </label>

                {voiceSettingsState.error ? (
                  <p className="settings-error" role="alert">
                    {voiceSettingsState.error.message}
                  </p>
                ) : null}

                <button
                  className="button button-secondary settings-reset-button"
                  type="button"
                  onClick={handleResetVoiceSettings}
                >
                  Reset voice settings
                </button>
              </div>

              <p className="panel-note">
                Settings are saved in this browser. Speed and voice apply to
                the next spoken reply; tone, language, reply length, and
                instructions go with the next message.
              </p>
            </section>
          </aside>
        </div>

        {selectedCall ? (
          <article className="panel history-detail" ref={savedCallPanel}>
            <div className="history-detail-heading">
              <div>
                <p className="eyebrow">SAVED CALL</p>
                <h3>{selectedCall.callId}</h3>
              </div>
              <button
                className="preview-button"
                type="button"
                onClick={() => setSelectedCallId(null)}
              >
                Close details
              </button>
            </div>

            <dl className="call-detail-grid">
              <div>
                <dt>Intent</dt>
                <dd>{selectedCall.customerIntent.replaceAll('_', ' ')}</dd>
              </div>
              <div>
                <dt>Order</dt>
                <dd>{selectedCall.orderId ?? 'Not recorded'}</dd>
              </div>
              <div>
                <dt>Customer verified</dt>
                <dd>{selectedCall.customerVerified ? 'Yes' : 'No'}</dd>
              </div>
              <div>
                <dt>Resolution</dt>
                <dd>{selectedCall.resolutionStatus.replaceAll('_', ' ')}</dd>
              </div>
              <div>
                <dt>Tools used</dt>
                <dd>{selectedCall.toolsUsed.join(', ') || 'None'}</dd>
              </div>
              <div>
                <dt>Human handoff</dt>
                <dd>
                  {selectedCall.handedOffToHuman
                    ? 'Simulated handoff prepared'
                    : 'No'}
                </dd>
              </div>
              <div>
                <dt>Language</dt>
                <dd>{selectedCall.language}</dd>
              </div>
              <div>
                <dt>Customer sentiment</dt>
                <dd>{selectedCall.customerSentiment}</dd>
              </div>
              <div className="call-detail-wide">
                <dt>Voice settings</dt>
                <dd>
                  {selectedCall.voiceSettings.speed.toFixed(1)}x ·{' '}
                  {selectedCall.voiceSettings.tone} ·{' '}
                  {selectedCall.voiceSettings.replyLength} ·{' '}
                  {selectedCall.voiceSettings.language} ·{' '}
                  {selectedCall.voiceSettings.voiceId || 'Automatic voice'}
                </dd>
              </div>
              <div className="call-detail-wide">
                <dt>Call summary</dt>
                <dd>{selectedCall.callSummary}</dd>
              </div>
              <div className="call-detail-wide">
                <dt>Started</dt>
                <dd>{formatCallDate(selectedCall.startedAt)}</dd>
              </div>
              {selectedCall.endedAt ? (
                <div className="call-detail-wide">
                  <dt>Ended</dt>
                  <dd>{formatCallDate(selectedCall.endedAt)}</dd>
                </div>
              ) : null}
            </dl>

            {selectedCall.handoff ? (
              <>
                <h3 className="history-transcript-title">Handoff</h3>
                <dl className="call-detail-grid">
                  <div>
                    <dt>Customer</dt>
                    <dd>{selectedCall.handoff.customerName ?? 'Not provided'}</dd>
                  </div>
                  <div>
                    <dt>Order</dt>
                    <dd>{selectedCall.handoff.orderId ?? 'Not provided'}</dd>
                  </div>
                  <div className="call-detail-wide">
                    <dt>Reason</dt>
                    <dd>{selectedCall.handoff.reason}</dd>
                  </div>
                  <div className="call-detail-wide">
                    <dt>Summary</dt>
                    <dd>{selectedCall.handoff.summary}</dd>
                  </div>
                </dl>
              </>
            ) : null}

            <h3 className="history-transcript-title">Transcript</h3>
            <ol className="history-transcript">
              {selectedCall.transcript.map((entry) => (
                <li
                  className={`history-transcript-entry history-transcript-${entry.speaker}`}
                  key={entry.id}
                >
                  <div>
                    <strong>
                      {entry.speaker === 'aria' ? 'Aria' : 'Customer'}
                    </strong>
                    <time dateTime={entry.timestamp}>
                      {formatCallDate(entry.timestamp)}
                    </time>
                  </div>
                  <p>{entry.text}</p>
                </li>
              ))}
            </ol>
          </article>
        ) : null}

        <footer className="page-footer">
          <span className="footer-mark" aria-hidden="true">A</span>
          <span>Aura Skincare support workspace</span>
          <span className="footer-separator" aria-hidden="true">/</span>
          <span>
            Voice availability depends on your browser and microphone permission.
          </span>
        </footer>
      </main>
    </div>
  )
}

export default App
