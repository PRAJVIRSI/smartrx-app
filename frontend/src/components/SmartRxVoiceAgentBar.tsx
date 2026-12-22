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

const SYSTEM_GUARDRAIL =
  'You are SmartRx AI Agent acting strictly as a Pharmacy Assistant. ' +
  'Be natural, concise, and conversational like a helpful voice assistant. ' +
  'NEVER give medical advice, drug interactions, dosing recommendations, counselling, ' +
  'data/clinical verification, or accept verbal prescriptions from a doctor. ' +
  'For any of those, politely refuse and direct the caller to the pharmacist.';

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
  const [isThinking, setIsThinking] = useState(false);
  const [voiceReplyEnabled, setVoiceReplyEnabled] = useState(true);
  const [escalatedToRph, setEscalatedToRph] = useState(false);
  const [turns, setTurns] = useState<CallTurn[]>(() => [
    {
      id: 'init',
      speaker: 'SmartRx Agent',
      text: 'Live assistant line ready. Click Talk to Agent to converse naturally—pauses auto-send until you press Stop. RPh verification, counselling, and verbal Rx intake are strictly blocked.',
    },
  ]);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const sessionActiveRef = useRef(false);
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

  const speakResponse = (text: string) => {
    if (!voiceReplyEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1.04;
    window.speechSynthesis.speak(utterance);
  };

  const appendTurn = (turn: CallTurn) => {
    setTurns((prev) => [turn, ...prev].slice(0, 8));
  };

  const runAgentTurn = async (rawQuery: string) => {
    const query = rawQuery.trim();
    if (!query || isThinking) return;

    appendTurn({ id: `c-${Date.now()}`, speaker: 'Caller', text: query });

    if (HARD_BLOCK_PATTERNS.some((rx) => rx.test(query))) {
      const refusal =
        'I cannot perform verification, counselling, medical advice, or accept a verbal prescription—that is outside my role as a pharmacy assistant. Please hold while I route you to the pharmacist.';
      setEscalatedToRph(true);
      appendTurn({
        id: `e-${Date.now() + 1}`,
        speaker: 'RPh Escalation',
        text: refusal,
        stageAction: 'Clinical Verification',
      });
      speakResponse(refusal);
      return;
    }

    setEscalatedToRph(false);
    setIsThinking(true);

    try {
      const history = turnsRef.current
        .slice(0, 6)
        .reverse()
        .map((t) => ({ role: t.speaker === 'Caller' ? 'user' : 'assistant', content: t.text }));

      const res = await fetch('/api/agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: query,
          history,
          systemGuardrail: SYSTEM_GUARDRAIL,
          queueContext: { totalRx, overdueCount, urgentWaiters, highFlags, pickupQueue },
        }),
      });

      if (!res.ok) throw new Error('API unavailable');
      const data = (await res.json()) as {
        reply?: string;
        escalateToRph?: boolean;
        targetStage?: string;
      };

      const reply =
        data.reply?.trim() ||
        `I can help with assistant-level intake, refill notes, or queue status (${totalRx} active Rx, ${pickupQueue} in pickup).`;

      if (data.escalateToRph) {
        setEscalatedToRph(true);
        appendTurn({
          id: `r-${Date.now() + 2}`,
          speaker: 'RPh Escalation',
          text: reply,
          stageAction: 'Clinical Verification',
        });
      } else {
        let targetStage = data.targetStage;
        if (!targetStage && /pickup|ready/i.test(query)) targetStage = 'Pickup';
        if (!targetStage && /refill|intake|upload/i.test(query)) targetStage = 'Intake';
        if (!targetStage && /fill|queue|waiter|overdue/i.test(query)) {
          targetStage = overdueCount > 0 ? 'Data Entry' : 'Filling';
        }
        if (targetStage && onOpenStage) onOpenStage(targetStage);

        appendTurn({
          id: `a-${Date.now() + 2}`,
          speaker: 'SmartRx Agent',
          text: reply,
          stageAction: targetStage,
        });
      }
      speakResponse(reply);
    } catch {
      let targetStage: string | undefined;
      let reply = '';
      if (/pickup|ready/i.test(query)) {
        targetStage = 'Pickup';
        reply = `Active queue has ${pickupQueue} Rx in Pickup out of ${totalRx} total. I can confirm pickup status or take a callback note.`;
      } else if (/refill|intake|upload/i.test(query)) {
        targetStage = 'Intake';
        reply = 'Opening Intake so I can log the refill/intake request at the assistant level.';
      } else {
        reply = `Heard you on the line: "${query}". Connect /api/agent with GEMINI_API_KEY for full open-ended LLM replies; right now I am running local assistant queue mode (${totalRx} Rx, ${overdueCount} overdue).`;
      }
      if (targetStage && onOpenStage) onOpenStage(targetStage);
      appendTurn({
        id: `f-${Date.now() + 2}`,
        speaker: 'SmartRx Agent',
        text: reply,
        stageAction: targetStage,
      });
      speakResponse(reply);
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

  const startRecognitionLoop = () => {
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) return;

    const rec = new Ctor();
    rec.lang = 'en-CA';
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onresult = (event) => {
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

      if (finalChunk.trim()) {
        pendingUtteranceRef.current = `${pendingUtteranceRef.current} ${finalChunk}`.trim();
      }
      setInterimText(`${pendingUtteranceRef.current} ${interimChunk}`.trim());

      if (pauseTimerRef.current) window.clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = window.setTimeout(() => {
        flushPendingUtterance();
      }, 1300);
    };

    rec.onerror = (ev) => {
      if (ev?.error === 'not-allowed' || ev?.error === 'service-not-allowed') {
        sessionActiveRef.current = false;
        setIsSessionActive(false);
      }
    };

    rec.onend = () => {
      if (sessionActiveRef.current) {
        try {
          rec.start();
        } catch {
          sessionActiveRef.current = false;
          setIsSessionActive(false);
        }
      } else {
        setIsSessionActive(false);
      }
    };

    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      sessionActiveRef.current = false;
      setIsSessionActive(false);
    }
  };

  const toggleCallSession = () => {
    if (isSessionActive) {
      sessionActiveRef.current = false;
      setIsSessionActive(false);
      if (pauseTimerRef.current) window.clearTimeout(pauseTimerRef.current);
      recognitionRef.current?.stop();
      flushPendingUtterance();
      return;
    }
    sessionActiveRef.current = true;
    setIsSessionActive(true);
    startRecognitionLoop();
  };

  useEffect(() => {
    return () => {
      sessionActiveRef.current = false;
      if (pauseTimerRef.current) window.clearTimeout(pauseTimerRef.current);
      recognitionRef.current?.stop();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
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
              Pharmacy Assistant • LLM + Scope Guard
            </span>
            {escalatedToRph && (
              <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-200 border border-amber-400/40">
                Pharmacist Escalation
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setVoiceReplyEnabled((v) => !v)}
            className="text-[11px] px-2.5 py-1 rounded-lg border border-white/15 text-slate-200 hover:bg-white/10 transition-colors cursor-pointer"
          >
            Voice Out: {voiceReplyEnabled ? 'On' : 'Off'}
          </button>
          <span className="text-[11px] text-slate-300 hidden sm:inline">
            {isSessionActive ? 'Listening (auto-reply on pause)' : 'Ready • Synthetic Data'}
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
            placeholder="Speak naturally until you press Stop, or type any question / test RPh & verbal-Rx lock..."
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
                  Route: {latestResponse.stageAction}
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
