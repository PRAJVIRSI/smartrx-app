import React, { useEffect, useMemo, useRef, useState } from 'react';

interface SmartRxVoiceAgentBarProps {
  totalRx: number;
  overdueCount: number;
  urgentWaiters: number;
  highFlags: number;
  pickupQueue: number;
  onOpenStage?: (stage: string) => void;
  onUploadClick?: () => void;
}

interface CallTurn {
  id: string;
  speaker: 'Caller' | 'SmartRx Agent' | 'RPh Escalation';
  text: string;
  stageAction?: string;
}

type SpeechRecognitionEventLike = {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    length: number;
    0: { transcript: string };
  }>;
};

type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

const HARD_BLOCK_PATTERNS = [
  /\bdata\s*verif/i,
  /\bclinical\s*verif/i,
  /\bcounsel/i,
  /\bside\s*effect/i,
  /\binteraction/i,
  /\bdos(e|ing|age)\b/i,
  /\bcan i take\b/i,
  /\bpregnan/i,
  /\ballerg(y|ic)\s*reaction/i,
  /\boverride\b/i,
  /\bverbal\s*(rx|prescription|order)/i,
  /\bdoctor\s*(calling in|phoning in|giving a new rx)/i,
  /\bpharmacist\s*(check|review|approve|sign)/i,
];

const WAKE_WORD_REGEX = /\b(hey|hi|okay|ok)\s+(smart\s*rx(\s*ai\s*agent)?|ai\s*agent)\b/i;
const GOODBYE_REGEX = /\b(okay\s+bye|ok\s+bye|goodbye|bye\s+bye|see\s+you|see\s+ya|talk\s+later|hang\s+up|end\s+call|that's\s+all\s+thanks?)\b/i;

function pickNaturalVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  const preferred = [
    (v: SpeechSynthesisVoice) => /natural|neural/i.test(v.name) && /en-(CA|US|GB)/i.test(v.lang),
    (v: SpeechSynthesisVoice) => /google us english|google uk english female/i.test(v.name),
    (v: SpeechSynthesisVoice) => /microsoft (aria|jenny|ava|clara|liam)/i.test(v.name),
    (v: SpeechSynthesisVoice) => /en-CA/i.test(v.lang),
    (v: SpeechSynthesisVoice) => /en-US/i.test(v.lang),
  ];

  for (const test of preferred) {
    const match = voices.find(test);
    if (match) return match;
  }
  return voices[0] ?? null;
}

export const SmartRxVoiceAgentBar: React.FC<SmartRxVoiceAgentBarProps> = ({
  totalRx,
  overdueCount,
  urgentWaiters,
  highFlags,
  pickupQueue,
  onOpenStage,
  onUploadClick,
}) => {
  const [inputText, setInputText] = useState('');
  const [interimText, setInterimText] = useState('');
  const [isSessionActive, setIsSessionActive] = useState(false);
  const [wakeWordEnabled, setWakeWordEnabled] = useState(false);
  const [isThinking, setIsThinking] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [voiceReplyEnabled, setVoiceReplyEnabled] = useState(true);
  const [escalatedToRph, setEscalatedToRph] = useState(false);
  const [turns, setTurns] = useState<CallTurn[]>(() => [
    {
      id: 'init',
      speaker: 'SmartRx Agent',
      text: 'Ready to talk. Click Talk to Agent (or turn on Wake Word and say "Hey SmartRx"). Say "Okay bye" anytime to hang up.',
    },
  ]);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const sessionActiveRef = useRef(false);
  const wakeWordRef = useRef(false);
  const isSpeakingRef = useRef(false);
  const pauseTimerRef = useRef<number | null>(null);
  const pendingUtteranceRef = useRef('');
  const turnsRef = useRef<CallTurn[]>(turns);
  turnsRef.current = turns;

  const speechSupported = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
  }, []);

  const appendTurn = (turn: CallTurn) => {
    setTurns((prev) => [turn, ...prev].slice(0, 8));
  };

  const stopListeningSilently = () => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore stop errors
    }
  };

  const startRecognitionLoop = () => {
    if (!sessionActiveRef.current && !wakeWordRef.current) return;
    if (isSpeakingRef.current) return;

    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) return;

    stopListeningSilently();

    const rec = new Ctor();
    rec.lang = 'en-CA';
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onresult = (event) => {
      if (isSpeakingRef.current) return;

      let finalChunk = '';
      let interimChunk = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const piece = event.results[i]?.[0]?.transcript ?? '';
        if (event.results[i].isFinal) {
          finalChunk += `${piece} `;
        } else {
          interimChunk += piece;
        }
      }

      const combinedLive = `${finalChunk} ${interimChunk}`.trim();

      // Wake word mode while call is idle
      if (!sessionActiveRef.current && wakeWordRef.current) {
        if (WAKE_WORD_REGEX.test(combinedLive)) {
          sessionActiveRef.current = true;
          setIsSessionActive(true);
          pendingUtteranceRef.current = '';
          setInterimText('');
          const stripped = combinedLive.replace(WAKE_WORD_REGEX, '').trim();
          if (stripped.length > 3) {
            pendingUtteranceRef.current = stripped;
            if (pauseTimerRef.current) window.clearTimeout(pauseTimerRef.current);
            pauseTimerRef.current = window.setTimeout(() => flushPendingUtterance(), 1800);
          } else {
            const greeting = "Hi, I'm SmartRx Assistant. How can I help you today?";
            appendTurn({ id: `w-${Date.now()}`, speaker: 'SmartRx Agent', text: greeting });
            speakResponse(greeting);
          }
        }
        return;
      }

      if (finalChunk.trim()) {
        pendingUtteranceRef.current = `${pendingUtteranceRef.current} ${finalChunk}`.trim();
      }
      setInterimText(`${pendingUtteranceRef.current} ${interimChunk}`.trim());

      // Natural human pause window (2.3 seconds) so thinking pauses don't interrupt you
      if (pauseTimerRef.current) window.clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = window.setTimeout(() => {
        flushPendingUtterance();
      }, 2300);
    };

    rec.onerror = (ev) => {
      if (ev?.error === 'not-allowed' || ev?.error === 'service-not-allowed') {
        sessionActiveRef.current = false;
        wakeWordRef.current = false;
        setIsSessionActive(false);
        setWakeWordEnabled(false);
      }
    };

    rec.onend = () => {
      if ((sessionActiveRef.current || wakeWordRef.current) && !isSpeakingRef.current) {
        window.setTimeout(() => startRecognitionLoop(), 250);
      }
    };

    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      // ignore rapid restart
    }
  };

  const speakResponse = (text: string, endCallAfter?: boolean) => {
    if (!voiceReplyEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      if (endCallAfter) {
        sessionActiveRef.current = false;
        setIsSessionActive(false);
      }
      return;
    }

    isSpeakingRef.current = true;
    setIsSpeaking(true);
    stopListeningSilently();
    window.speechSynthesis.cancel();

    const utterance = new SpeechSynthesisUtterance(text);
    const voice = pickNaturalVoice();
    if (voice) utterance.voice = voice;
    utterance.rate = 0.98;
    utterance.pitch = 1.0;

    utterance.onend = () => {
      isSpeakingRef.current = false;
      setIsSpeaking(false);
      if (endCallAfter) {
        sessionActiveRef.current = false;
        setIsSessionActive(false);
      }
      if (sessionActiveRef.current || wakeWordRef.current) {
        window.setTimeout(() => startRecognitionLoop(), 300);
      }
    };

    utterance.onerror = () => {
      isSpeakingRef.current = false;
      setIsSpeaking(false);
      if (sessionActiveRef.current || wakeWordRef.current) {
        window.setTimeout(() => startRecognitionLoop(), 300);
      }
    };

    window.speechSynthesis.speak(utterance);
  };

  const runAgentTurn = async (rawQuery: string) => {
    const query = rawQuery.trim();
    if (!query || isThinking) return;

    appendTurn({ id: `c-${Date.now()}`, speaker: 'Caller', text: query });

    if (GOODBYE_REGEX.test(query)) {
      const byeText = 'Thanks for calling SmartRx Pharmacy. Have a great day!';
      appendTurn({ id: `b-${Date.now() + 1}`, speaker: 'SmartRx Agent', text: byeText });
      speakResponse(byeText, true);
      return;
    }

    if (HARD_BLOCK_PATTERNS.some((rx) => rx.test(query))) {
      const refusal =
        "That requires our pharmacist—I'm only authorized as a pharmacy assistant, so I can't handle verification, counselling, dosing advice, or verbal prescriptions. Let me transfer you to the pharmacist.";
      setEscalatedToRph(true);
      appendTurn({
        id: `e-${Date.now() + 1}`,
        speaker: 'RPh Escalation',
        text: refusal,
      });
      speakResponse(refusal);
      return;
    }

    setEscalatedToRph(false);
    setIsThinking(true);

    try {
      const history = turnsRef.current
        .slice(0, 8)
        .reverse()
        .map((t) => ({ role: t.speaker === 'Caller' ? 'user' : 'assistant', content: t.text }));

      const res = await fetch('/api/agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: query,
          history,
          queueContext: { totalRx, overdueCount, urgentWaiters, highFlags, pickupQueue },
        }),
      });

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({} as { error?: string }));
        throw new Error(errBody.error ? `${res.status}: ${errBody.error}` : `HTTP ${res.status}`);
      }

      const data = (await res.json()) as {
        reply?: string;
        escalateToRph?: boolean;
        targetStage?: string;
      };

      const reply = data.reply?.trim() || "I'm here—how can I help you today?";

      if (data.escalateToRph) {
        setEscalatedToRph(true);
        appendTurn({
          id: `r-${Date.now() + 2}`,
          speaker: 'RPh Escalation',
          text: reply,
        });
      } else {
        if (data.targetStage && onOpenStage) {
          onOpenStage(data.targetStage);
        }
        appendTurn({
          id: `a-${Date.now() + 2}`,
          speaker: 'SmartRx Agent',
          text: reply,
          stageAction: data.targetStage,
        });
      }
      speakResponse(reply);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error';
      appendTurn({
        id: `f-${Date.now() + 2}`,
        speaker: 'SmartRx Agent',
        text: `Connection issue with /api/agent (${msg}). Please try again.`,
      });
    } finally {
      setIsThinking(false);
    }
  };

  const flushPendingUtterance = () => {
    const text = pendingUtteranceRef.current.trim();
    pendingUtteranceRef.current = '';
    setInterimText('');
    if (text) {
      void runAgentTurn(text);
    }
  };

  const toggleCallSession = () => {
    if (isSessionActive) {
      sessionActiveRef.current = false;
      setIsSessionActive(false);
      if (pauseTimerRef.current) window.clearTimeout(pauseTimerRef.current);
      window.speechSynthesis?.cancel();
      isSpeakingRef.current = false;
      setIsSpeaking(false);
      stopListeningSilently();
      pendingUtteranceRef.current = '';
      setInterimText('');
      if (wakeWordRef.current) {
        window.setTimeout(() => startRecognitionLoop(), 300);
      }
      return;
    }
    sessionActiveRef.current = true;
    setIsSessionActive(true);
    startRecognitionLoop();
  };

  const toggleWakeWord = () => {
    const next = !wakeWordEnabled;
    wakeWordRef.current = next;
    setWakeWordEnabled(next);
    if (next && !sessionActiveRef.current) {
      startRecognitionLoop();
    } else if (!next && !sessionActiveRef.current) {
      stopListeningSilently();
    }
  };

  useEffect(() => {
    return () => {
      sessionActiveRef.current = false;
      wakeWordRef.current = false;
      if (pauseTimerRef.current) window.clearTimeout(pauseTimerRef.current);
      stopListeningSilently();
      window.speechSynthesis?.cancel();
    };
  }, []);

  const latestResponse = turns.find((t) => t.speaker !== 'Caller');

  return (
    <section className="rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden">
      <div className="px-5 py-3 bg-[#111c19] text-white flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-emerald-500/20 text-emerald-300 text-xs font-bold border border-emerald-400/30">
            RX
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold tracking-tight">SmartRx AI Agent</h2>
            <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
              Pharmacy Assistant • Live Voice
            </span>
            {escalatedToRph && (
              <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-200 border border-amber-400/40">
                Pharmacist Escalation
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {speechSupported && (
            <button
              type="button"
              onClick={toggleWakeWord}
              className={`text-[11px] px-2.5 py-1 rounded-lg border transition-colors cursor-pointer ${
                wakeWordEnabled
                  ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                  : 'border-white/15 text-slate-200 hover:bg-white/10'
              }`}
            >
              Wake Word: {wakeWordEnabled ? 'On' : 'Off'}
            </button>
          )}
          <button
            type="button"
            onClick={() => setVoiceReplyEnabled((v) => !v)}
            className="text-[11px] px-2.5 py-1 rounded-lg border border-white/15 text-slate-200 hover:bg-white/10 transition-colors cursor-pointer"
          >
            Voice Out: {voiceReplyEnabled ? 'On' : 'Off'}
          </button>
          <span className="text-[11px] text-slate-300 hidden sm:inline">
            {isSpeaking
              ? 'Speaking...'
              : isSessionActive
              ? 'Listening (natural pause)'
              : wakeWordEnabled
              ? 'Say "Hey SmartRx"'
              : 'Ready'}
          </span>
        </div>
      </div>

      <div className="p-4 space-y-3 bg-slate-50/50">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runAgentTurn(inputText);
            setInputText('');
          }}
          className="flex flex-col sm:flex-row gap-2"
        >
          <button
            type="button"
            onClick={toggleCallSession}
            disabled={!speechSupported}
            className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors cursor-pointer ${
              isSessionActive
                ? 'bg-rose-600 text-white'
                : speechSupported
                ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                : 'bg-slate-200 text-slate-500 cursor-not-allowed'
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-current animate-pulse" />
            {isSessionActive ? 'Stop Call' : 'Talk to Agent'}
          </button>

          <input
            type="text"
            value={interimText || inputText}
            onChange={(e) => {
              setInterimText('');
              setInputText(e.target.value);
            }}
            placeholder='Talk naturally, say "Hey SmartRx" (with Wake Word On), or say "open Intake" / "okay bye"...'
            className="flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-emerald-700"
          />

          <button
            type="submit"
            disabled={isThinking}
            className="rounded-xl bg-[#111c19] text-white px-4 py-2 text-xs font-semibold hover:bg-emerald-900 disabled:opacity-60 transition-colors cursor-pointer"
          >
            {isThinking ? 'Thinking...' : 'Send'}
          </button>

          {onUploadClick && (
            <button
              type="button"
              onClick={onUploadClick}
              className="rounded-xl bg-emerald-50 text-emerald-900 border border-emerald-200 px-3.5 py-2 text-xs font-semibold hover:bg-emerald-100 transition-colors cursor-pointer"
            >
              Intake Rx
            </button>
          )}
        </form>

        {latestResponse && (
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-xs ${
              latestResponse.speaker === 'RPh Escalation'
                ? 'bg-amber-50 border-amber-200 text-amber-950'
                : 'bg-white border-slate-200 text-slate-800'
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-0.5">
              <span className="font-semibold uppercase tracking-wider text-[10px] text-slate-500">
                {latestResponse.speaker}
              </span>
              {latestResponse.stageAction && (
                <span className="text-[10px] font-medium text-emerald-800">
                  Opened: {latestResponse.stageAction}
                </span>
              )}
            </div>
            <p>{latestResponse.text}</p>
          </div>
        )}
      </div>
    </section>
  );
};
