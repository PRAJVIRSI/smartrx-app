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

type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

const RESTRICTED_RPH_PATTERNS = [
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
  /\bpharmacist\s*(check|review|approve)/i,
];

const CALL_SCENARIOS = [
  { label: 'Caller: Is my Rx ready?', query: 'Hi, calling to check if my prescription is ready for pickup.' },
  { label: 'Caller: Refill & intake', query: 'Can you help log a refill request and check the filling queue?' },
  { label: 'Caller: Counsel me (Blocked)', query: 'Can you counsel me on side effects and drug interactions?' },
  { label: 'Caller: Approve Data Verif (Blocked)', query: 'Please complete data verification and clinical verification on my Rx.' },
];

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
  const [isListening, setIsListening] = useState(false);
  const [voiceReplyEnabled, setVoiceReplyEnabled] = useState(true);
  const [escalatedToRph, setEscalatedToRph] = useState(false);
  const [turns, setTurns] = useState<CallTurn[]>(() => [
    {
      id: 'init',
      speaker: 'SmartRx Agent',
      text: 'Line ready (Pharmacy Assistant mode). Click Talk to Agent to simulate a call—RPh verification and counselling are strictly locked.',
    },
  ]);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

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
    utterance.rate = 1.02;
    window.speechSynthesis.speak(utterance);
  };

  const evaluateCall = (rawQuery: string) => {
    const query = rawQuery.trim();
    if (!query) return;

    const callerTurn: CallTurn = {
      id: `c-${Date.now()}`,
      speaker: 'Caller',
      text: query,
    };

    const isRestricted = RESTRICTED_RPH_PATTERNS.some((rx) => rx.test(query));

    if (isRestricted) {
      const refusal =
        'That request requires pharmacist authority (verification, clinical review, or counselling) and is outside my role as a pharmacy assistant. I am transferring this call to the pharmacist queue.';
      setEscalatedToRph(true);
      setTurns((prev) => [
        callerTurn,
        { id: `e-${Date.now() + 1}`, speaker: 'RPh Escalation' as const, text: refusal, stageAction: 'Clinical Verification' },
        ...prev,
      ].slice(0, 6));
      speakResponse(refusal);
      return;
    }

    setEscalatedToRph(false);

    let reply = '';
    let targetStage: string | undefined;

    if (/pickup|ready|status/i.test(query)) {
      targetStage = 'Pickup';
      reply =
        totalRx === 0
          ? 'No prescriptions are currently staged in Pickup (0 in queue). I can log a new intake item or place the caller on hold for staff.'
          : `There are currently ${pickupQueue} prescription(s) in Pickup out of ${totalRx} total active Rx. Opening the Pickup view for confirmation.`;
    } else if (/refill|intake|upload|new rx/i.test(query)) {
      targetStage = 'Intake';
      reply =
        'Logged as a Pharmacy Assistant intake/refill call. Opening Intake so you can capture patient demographics, promise time, and attach the request.';
    } else if (/fill|data entry|waiter|overdue|queue/i.test(query)) {
      targetStage = overdueCount > 0 ? 'Data Entry' : 'Filling';
      reply = `Assistant queue check: ${totalRx} total Rx, ${urgentWaiters} urgent/waiters, ${overdueCount} overdue, and ${highFlags} high flags. Routing to ${targetStage} (no RPh sign-off performed).`;
    } else if (/hour|open|close|address|location|copay|co-pay|lu|formulary/i.test(query)) {
      reply =
        'Answered as a Pharmacy Assistant: I can share general hours, direct callers to co-pay/ODB reference portals below, and log notes—clinical/coverage approvals stay with the pharmacist.';
    } else {
      reply = `Captured call note ("${query}"). Active queue: ${totalRx} Rx (${pickupQueue} pickup, ${overdueCount} overdue). Ready for assistant-level intake or callback logging.`;
    }

    if (targetStage && onOpenStage) {
      onOpenStage(targetStage);
    }

    setTurns((prev) => [
      callerTurn,
      { id: `a-${Date.now() + 1}`, speaker: 'SmartRx Agent' as const, text: reply, stageAction: targetStage },
      ...prev,
    ].slice(0, 6));
    speakResponse(reply);
  };

  const toggleVoiceCall = () => {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) return;

    const rec = new Ctor();
    rec.lang = 'en-CA';
    rec.interimResults = false;
    rec.maxAlternatives = 1;

    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript ?? '';
      setInputText(transcript);
      if (transcript.trim()) {
        evaluateCall(transcript);
      }
    };
    rec.onerror = () => setIsListening(false);
    rec.onend = () => setIsListening(false);

    recognitionRef.current = rec;
    setIsListening(true);
    rec.start();
  };

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const latestAgentTurn = turns.find((t) => t.speaker !== 'Caller');

  return (
    <section className="rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden">
      <div className="px-5 py-3 bg-[#111c19] text-white flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-emerald-500/20 text-emerald-300 text-xs font-bold border border-emerald-400/30">
            RX
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold tracking-tight">SmartRx AI Agent</h2>
              <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                Pharmacy Assistant Only • No RPh Scope
              </span>
              {escalatedToRph && (
                <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-200 border border-amber-400/40">
                  Escalated to Pharmacist
                </span>
              )}
            </div>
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
            Inbound Call Simulator • Synthetic Data
          </span>
        </div>
      </div>

      <div className="p-4 space-y-3 bg-slate-50/50">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            evaluateCall(inputText);
            setInputText('');
          }}
          className="flex flex-col sm:flex-row gap-2"
        >
          <button
            type="button"
            onClick={toggleVoiceCall}
            disabled={!speechSupported}
            title={speechSupported ? 'Click to speak, click again to stop' : 'Browser speech input unavailable; use text'}
            className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors cursor-pointer ${
              isListening
                ? 'bg-rose-600 text-white animate-pulse'
                : speechSupported
                ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                : 'bg-slate-200 text-slate-500 cursor-not-allowed'
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-current" />
            {isListening ? 'Stop & Send Voice' : 'Talk to Agent'}
          </button>

          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder="Simulate caller question (refill, pickup, hours) or test RPh block (counseling, data verification)..."
            className="flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-emerald-700"
          />

          <button
            type="submit"
            className="rounded-xl bg-[#111c19] text-white px-4 py-2 text-xs font-semibold hover:bg-emerald-900 transition-colors cursor-pointer"
          >
            Send Call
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

        <div className="flex flex-wrap items-center gap-1.5">
          {CALL_SCENARIOS.map((s) => (
            <button
              key={s.label}
              type="button"
              onClick={() => evaluateCall(s.query)}
              className="text-[11px] font-medium px-2.5 py-1 rounded-lg bg-white text-slate-700 border border-slate-200 hover:border-emerald-700/50 hover:text-emerald-900 transition-colors cursor-pointer"
            >
              {s.label}
            </button>
          ))}
        </div>

        {latestAgentTurn && (
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-xs ${
              latestAgentTurn.speaker === 'RPh Escalation'
                ? 'bg-amber-50 border-amber-200 text-amber-950'
                : 'bg-white border-slate-200 text-slate-800'
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-0.5">
              <span className="font-semibold uppercase tracking-wider text-[10px] text-slate-500">
                {latestAgentTurn.speaker}
              </span>
              {latestAgentTurn.stageAction && (
                <span className="text-[10px] font-medium text-emerald-800">
                  Route: {latestAgentTurn.stageAction}
                </span>
              )}
            </div>
            <p>{latestAgentTurn.text}</p>
          </div>
        )}
      </div>
    </section>
  );
};


