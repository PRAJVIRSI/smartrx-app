import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';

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
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
};

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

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

const WAKE_WORD_REGEX =
  /\b(?:hey|hi|hello)\s+(?:smart\s*rx|smartrx|pharmacy(?:\s*ai|\s*assistant)?|agent|assistant|ai|rx)\b|\b(?:smart\s*rx|smartrx|pharmacy)\s+(?:wake\s*up|listen|here|please)\b/i;

const GOODBYE_REGEX =
  /\b(?:bye(?:\s*bye)?|okay\s*bye|ok\s*bye|good\s*bye|goodbye|see\s*(?:ya|you)(?:\s*(?:later|soon|around|bit))?|catch\s*you\s*later|talk\s*(?:to\s*you\s*)?later|ttyl|hang\s*up|end\s*(?:the\s*)?call|stop\s*(?:the\s*)?call|close\s*(?:the\s*)?call|disconnect|we(?:'re|\s*are)\s*(?:done|good|all\s*set)|that(?:'s|\s*is)\s*(?:all|it)|i(?:'m|\s*am)\s*(?:done|good|all\s*set)|thanks?\s*(?:bye|that(?:'s|\s*is)\s*all)|no\s*more\s*questions?)\b/i;

function runDomActionV4(cmd: { action?: string; stage?: string; demoIndex?: number; promiseMinutes?: number; targetLabel?: string }): string {
  const norm = (s: string | null | undefined) => (s || "").toLowerCase().replace(/[^a-z0-9#]+/g, " ").trim();
  const selector = "button, [role=button], label, a[href], summary, [data-testid], input[type=button], input[type=submit]";
  const getVisible = (): HTMLElement[] => {
    const raw = Array.from(document.querySelectorAll(selector)) as HTMLElement[];
    return raw.filter((el) => {
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
      const r = el.getBoundingClientRect();
      const disabled = Boolean((el as HTMLButtonElement).disabled) || el.getAttribute("aria-disabled") === "true";
      return r.width > 2 && r.height > 2 && !disabled;
    });
  };
  const describe = (limit = 8): string => {
    const labels = getVisible()
      .map((el) => (el.getAttribute("aria-label") || el.getAttribute("title") || el.innerText || el.textContent || "").replace(/\s+/g, " ").trim())
      .filter((t) => t.length > 0 && !/talk to agent|mute|end call|wake word|tap to speak|^send$/i.test(t));
    return Array.from(new Set(labels)).slice(0, limit).join(", ");
  };
  const clickBest = (keywords: string[], exactIdx?: number) => {
    const candidates = getVisible();
    let best: { el: HTMLElement; score: number } | null = null;
    for (const el of candidates) {
      const text = norm(el.innerText || el.textContent);
      const aria = norm(el.getAttribute("aria-label"));
      const title = norm(el.getAttribute("title"));
      const tid = norm(el.getAttribute("data-testid"));
      const combined = `${text} ${aria} ${title} ${tid}`.trim();
      if (!combined) continue;
      if (/talk to agent|mute|end call|wake word|tap to speak|^send$/i.test(text) && !keywords.some((k) => text.includes(k))) continue;
      let score = 0;
      for (const kw of keywords) {
        if (combined === kw) score += 12;
        else if (combined.includes(kw)) score += kw.includes(" ") ? 7 : 3;
      }
      if (exactIdx !== undefined) {
        const rx = new RegExp(`(?:^|\\s)#?${exactIdx}(?:\\s|$)`);
        if (rx.test(combined) || combined.includes(`demo ${exactIdx}`) || combined.includes(`prescription ${exactIdx}`)) score += 10;
        else if (/[123]/.test(combined)) score -= 5;
      }
      if (el.tagName === "BUTTON" || el.getAttribute("role") === "button") score += 2;
      if (score > 0 && (!best || score > best.score)) best = { el, score };
    }
    if (!best) return { ok: false, label: "" };
    best.el.scrollIntoView({ block: "nearest", behavior: "auto" });
    best.el.click();
    return { ok: true, label: (best.el.getAttribute("aria-label") || best.el.getAttribute("title") || best.el.textContent || "control").replace(/\s+/g, " ").trim() };
  };
  const setNativeValue = (el: HTMLInputElement | HTMLSelectElement, val: string) => {
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, "value");
    if (desc && desc.set) desc.set.call(el, val);
    else el.value = val;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const setPromiseMinutes = (mins?: number) => {
    if (!mins) return false;
    const fields = Array.from(document.querySelectorAll("input, select")) as (HTMLInputElement | HTMLSelectElement)[];
    const target = fields.find((el) => /promise|due|eta|time|min/i.test(`${el.name || ""} ${el.id || ""} ${el.getAttribute("placeholder") || ""} ${el.getAttribute("aria-label") || ""}`));
    if (!target) return false;
    if (target instanceof HTMLSelectElement) {
      const opt = Array.from(target.options).find((o) => new RegExp(`\\b${mins}\\b`).test(`${o.value} ${o.text}`));
      if (!opt) return false;
      setNativeValue(target, opt.value);
    } else {
      setNativeValue(target, String(mins));
    }
    return true;
  };

  const action = cmd.action || "";
  if (action === "open_stage") {
    const stage = (cmd.stage || "").toLowerCase();
    const map: Record<string, string[]> = {
      intake: ["intake"], data_entry: ["data entry", "entry"], filling: ["filling", "fill"],
      pickup: ["pickup", "pick up"], audit: ["audit"], home: ["dashboard", "home", "queue"]
    };
    const hit = clickBest(map[stage] || [stage]);
    return hit.ok ? `Opened ${hit.label}.` : `Could not find ${stage.replace("_", " ")}. Visible: ${describe() || "none"}.`;
  }
  if (action === "upload_rx") {
    const hit = clickBest(["upload rx", "upload prescription", "upload", "scan rx", "scan", "choose file", "browse"]);
    const input = document.querySelector("input[type=file]") as HTMLInputElement | null;
    if (hit.ok) return `Clicked "${hit.label}". Select your prescription file.`;
    if (input) { input.click(); return "Opened file picker. Select your prescription file."; }
    return `Upload Rx not found. Visible: ${describe() || "none"}.`;
  }
  if (action === "demo_rx") {
    const idx = cmd.demoIndex || 1;
    let hit = clickBest(["load demo prescription", "demo prescription", "demo", "sample", "rx", "prescription", "load"], idx);
    if (!hit.ok) hit = clickBest(["demo", "sample", "load"]);
    return hit.ok ? `Clicked "${hit.label}".` : `Demo prescription ${idx} not found. Visible: ${describe() || "none"}.`;
  }
  if (action === "auto_intake") {
    const hit = clickBest(["auto intake", "extract intake", "populate intake", "run intake"]);
    const timed = setPromiseMinutes(cmd.promiseMinutes);
    return hit.ok ? `Clicked "${hit.label}"${timed ? ` (promise time: ${cmd.promiseMinutes}m)` : ""}.` : `Auto Intake not found. Visible: ${describe() || "none"}.`;
  }
  if (action === "set_promise_time") {
    const mins = cmd.promiseMinutes || 30;
    return setPromiseMinutes(mins) ? `Set promise time to ${mins} minutes.` : "Promise-time field not visible on this screen.";
  }
  if (action === "send_to_data_entry") {
    const hit = clickBest(["send to data entry", "move to data entry", "submit intake", "complete intake", "data entry"]);
    return hit.ok ? `Clicked "${hit.label}".` : `Send to Data Entry not found. Visible: ${describe() || "none"}.`;
  }
  if (action === "auto_data_entry") {
    const hit = clickBest(["auto data entry", "auto fill", "populate entry"]);
    return hit.ok ? `Clicked "${hit.label}".` : `Auto Data Entry not found. Visible: ${describe() || "none"}.`;
  }
  if (action === "submit_to_verification") {
    const hit = clickBest(["submit to data verification", "submit to verification", "send to verification"]);
    return hit.ok ? `Clicked "${hit.label}".` : `Submit to Verification not found. Visible: ${describe() || "none"}.`;
  }
  if (action === "confirm_fill") {
    const hit = clickBest(["confirm fill", "complete fill", "finish fill"]);
    return hit.ok ? `Clicked "${hit.label}".` : `Confirm Fill not found. Visible: ${describe() || "none"}.`;
  }
  if (action === "complete_pickup") {
    const hit = clickBest(["picked up", "complete pickup", "confirm pickup", "release rx"]);
    return hit.ok ? `Clicked "${hit.label}".` : `Complete Pickup not found. Visible: ${describe() || "none"}.`;
  }
  if (action === "click_target") {
    const label = norm(cmd.targetLabel || "");
    const hit = label ? clickBest(label.split(/\s+/).filter(Boolean)) : { ok: false, label: "" };
    return hit.ok ? `Clicked "${hit.label}".` : `Could not find "${cmd.targetLabel || "button"}". Visible: ${describe() || "none"}.`;
  }
  return "No matching control found on the current screen.";
}


const RPH_BLOCKED_ACTION_REGEX = /\b(?:verify|verification|data\s*verification|clinical\s*verification|product\s*check|counsel|counselling|counseling|approve|sign\s*off)\b/i;

type SingleStepActionResultV3 = {
  handled: boolean;
  blocked?: boolean;
  action?: string;
  stage?: string;
  demoIndex?: number;
  promiseMinutes?: number;
  targetLabel?: string;
  reply?: string;
};

function executeSingleStepUiActionV3(rawText: string): SingleStepActionResultV3 {
  const q = (rawText || "").trim().toLowerCase();
  if (!q) return { handled: false };

  if (/\b(?:can you see|see my|screen share|computer screen|monitor)\b/i.test(q)) {
    return {
      handled: true,
      reply: "I cannot see your OS screen share or desktop pixels, but I can read and click the active SmartRx controls on the current page."
    };
  }

  if (RPH_BLOCKED_ACTION_REGEX.test(q) && !/(?:submit|send|push)\s*(?:it\s*)?(?:to|for)\s*(?:data\s*)?verification/i.test(q)) {
    return {
      handled: true,
      blocked: true,
      reply: "That step requires a licensed Pharmacist (RPh). I cannot perform verification, product check, or counselling."
    };
  }

  const navMatch = q.match(/\b(?:open|go\s*to|switch\s*to|move\s*to|show)\s+(?:the\s*)?(intake|data\s*entry|filling|fill|pickup|pick\s*up|audit|dashboard|home)\b/i);
  if (navMatch) {
    const rawStage = navMatch[1].replace(/\s+/g, "_").toLowerCase();
    const stage = rawStage === "fill" ? "filling" : rawStage === "pick_up" ? "pickup" : rawStage === "dashboard" ? "home" : rawStage;
    return { handled: true, action: "open_stage", stage };
  }

  if (/\b(?:submit|send|push)\s*(?:it\s*)?(?:to|for)\s*(?:data\s*)?verification\b/i.test(q)) {
    return { handled: true, action: "submit_to_verification" };
  }
  if (/\b(?:upload\s*rx|upload\s*prescription|scan\s*rx|scan\s*prescription|open\s*upload|click\s*upload|click\s*scan|choose\s*file)\b/i.test(q)) {
    return { handled: true, action: "upload_rx" };
  }
  const demoMatch = q.match(/\b(?:demo|sample|preset|prescription|rx|load)\s*(?:prescription\s*|rx\s*)?(?:number\s*|#\s*)?(1|2|3|one|two|three)\b/i);
  if (demoMatch || /\b(?:load\s*demo|demo\s*rx|sample\s*rx)\b/i.test(q)) {
    const map: Record<string, number> = { "1": 1, one: 1, "2": 2, two: 2, "3": 3, three: 3 };
    const token = demoMatch && demoMatch[1] ? demoMatch[1].toLowerCase() : "1";
    return { handled: true, action: "demo_rx", demoIndex: map[token] || 1 };
  }
  if (/\b(?:auto\s*intake|process\s*(?:this\s*)?(?:prescription|rx)\s*intake|extract\s*intake)\b/i.test(q)) {
    const m = q.match(/\b(\d{1,3})\s*(?:min|mins|minutes|m)\b/i);
    return { handled: true, action: "auto_intake", promiseMinutes: m ? Number(m[1]) : undefined };
  }
  if (/\b(?:promise\s*time|set\s*time|due\s*time)\b/i.test(q)) {
    const m = q.match(/\b(\d{1,3})\s*(?:min|mins|minutes|m)\b/i);
    return { handled: true, action: "set_promise_time", promiseMinutes: m ? Number(m[1]) : 30 };
  }
  if (/\b(?:send|push|move|submit)\s*(?:it\s*)?(?:to|for)\s*data\s*entry\b/i.test(q)) {
    return { handled: true, action: "send_to_data_entry" };
  }
  if (/\b(?:auto\s*data\s*entry|process\s*(?:data\s*)?entry|fill\s*data\s*entry)\b/i.test(q)) {
    return { handled: true, action: "auto_data_entry" };
  }
  if (/\b(?:confirm\s*fill|complete\s*fill|fill\s*(?:the\s*)?(?:rx|prescription))\b/i.test(q)) {
    return { handled: true, action: "confirm_fill" };
  }
  if (/\b(?:complete\s*pickup|confirm\s*pickup|push\s*pickup|finish\s*pickup|release\s*(?:rx|prescription))\b/i.test(q)) {
    return { handled: true, action: "complete_pickup" };
  }
  const clickMatch = q.match(/\b(?:click|press|tap|submit)\s+(?:on\s+|the\s+)?(.+)$/i);
  if (clickMatch && clickMatch[1]) {
    return { handled: true, action: "click_target", targetLabel: clickMatch[1].trim() };
  }
  return { handled: false };
}








function getSpeechCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function pickNaturalVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  const maleBlock = /\b(david|mark|george|ryan|guy|liam|richard|daniel|james|thomas|oliver|male)\b/i;
  const femaleHint = /online \(natural\)|aria|jenny|ava|emma|sonia|libby|samantha|clara|victoria|karen|moira|tessa|google uk english female|zira/i;

  const matchers = [
    (v: SpeechSynthesisVoice) => /natural|neural/i.test(v.name) && femaleHint.test(v.name) && !maleBlock.test(v.name) && /^en-(CA|US|GB)/i.test(v.lang),
    (v: SpeechSynthesisVoice) => /google uk english female/i.test(v.name),
    (v: SpeechSynthesisVoice) => femaleHint.test(v.name) && !maleBlock.test(v.name) && /^en-(CA|US|GB)/i.test(v.lang),
    (v: SpeechSynthesisVoice) => /^en-(CA|US|GB)/i.test(v.lang) && !maleBlock.test(v.name),
  ];

  for (const fn of matchers) {
    const found = voices.find(fn);
    if (found) return found;
  }
  return voices.find((v) => !maleBlock.test(v.name)) ?? voices[0] ?? null;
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
  const [lastHeard, setLastHeard] = useState('');
  const [micStatus, setMicStatus] = useState<'Idle' | 'Listening' | 'Blocked' | 'Retry'>('Idle');
  const [isSessionActive, setIsSessionActive] = useState(() => { try { return sessionStorage.getItem("smartrx_voice_active") === "1"; } catch { return false; } });
  const [wakeWordEnabled, setWakeWordEnabled] = useState(false);
  const [isThinking, setIsThinking] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [voiceReplyEnabled, setVoiceReplyEnabled] = useState(true);
  const [escalatedToRph, setEscalatedToRph] = useState(false);
  const [turns, setTurns] = useState<CallTurn[]>(() => [
    {
      id: 'init',
      speaker: 'SmartRx Agent',
      text: 'Ready to talk. Click Talk to Agent for an immediate call, or toggle Wake Word On and say "Hey SmartRx". Say "Okay bye" to end.',
    },
  ]);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const genRef = useRef(0);
  const restartTimerRef = useRef<number | null>(null);
  const pauseTimerRef = useRef<number | null>(null);
  const speechWatchdogRef = useRef<number | null>(null);
  const sessionActiveRef = useRef(false);
  const wakeWordRef = useRef(false);
  const isSpeakingRef = useRef(false);
  const isThinkingRef = useRef(false);
  const voiceReplyRef = useRef(true);
  const requestSeqRef = useRef(0);
  const pendingUtteranceRef = useRef('');
  const wakeGreetingAtRef = useRef(0);
  const spokenTextRef = useRef('');
  const speechStartedAtRef = useRef(0);
  const selectedVoiceRef = useRef<SpeechSynthesisVoice | null>(null);
  const turnsRef = useRef<CallTurn[]>(turns);

  turnsRef.current = turns;
  isThinkingRef.current = isThinking;
  voiceReplyRef.current = voiceReplyEnabled;

  const speechSupported = useMemo(() => Boolean(getSpeechCtor()), []);

  const appendTurn = useCallback((turn: CallTurn) => {
    setTurns((prev) => [turn, ...prev].slice(0, 8));
  }, []);

  const clearTimers = useCallback(() => {
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    if (pauseTimerRef.current !== null) {
      window.clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
    }
    if (speechWatchdogRef.current !== null) {
      window.clearTimeout(speechWatchdogRef.current);
      speechWatchdogRef.current = null;
    }
  }, []);

  const stopSpeechNow = useCallback(() => {
    if (speechWatchdogRef.current !== null) {
      window.clearTimeout(speechWatchdogRef.current);
      speechWatchdogRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore cancel errors
      }
    }
    isSpeakingRef.current = false;
    setIsSpeaking(false);
  }, []);

  const teardownRecognition = useCallback(() => {
    genRef.current += 1;
    const current = recognitionRef.current;
    recognitionRef.current = null;
    if (current) {
      current.onstart = null;
      current.onresult = null;
      current.onerror = null;
      current.onend = null;
      try {
        current.abort ? current.abort() : current.stop();
      } catch {
        // ignore teardown errors
      }
    }
  }, []);

  const startRecognitionRef = useRef<() => void>(() => {});
  const speakRef = useRef<(text: string, endCallAfter?: boolean) => void>(() => {});

  const runAgentTurn = useCallback(
    async (rawQuery: string) => {
      const query = rawQuery.trim();
      if (!query) return;

      // Cancel any in-flight response/speech so the latest customer turn wins immediately.
      const seq = ++requestSeqRef.current;
      stopSpeechNow();
      setEscalatedToRph(false);

      appendTurn({ id: `c-${Date.now()}-${seq}`, speaker: 'Caller', text: query });

      


      
      const stepCmd = executeSingleStepUiActionV3(query);
      if (stepCmd.handled) {
        if (stepCmd.blocked && stepCmd.reply) {
          setEscalatedToRph(true);
          appendTurn({ id: `rph-${Date.now()}-${seq}`, speaker: "RPh Escalation", text: stepCmd.reply });
          speakRef.current(stepCmd.reply, false);
          return;
        }
        const replyText = runDomActionV4(stepCmd);
        appendTurn({ id: `ui-${Date.now()}-${seq}`, speaker: "SmartRx Agent", text: replyText });
        speakRef.current(replyText, false);
        return;
      }

      if (GOODBYE_REGEX.test(query)) {
        const byeText = 'Thanks for calling SmartRx Pharmacy. Have a great day!';
        appendTurn({ id: `b-${Date.now()}-${seq}`, speaker: 'SmartRx Agent', text: byeText });
        speakRef.current(byeText, true);
        return;
      }

      if (HARD_BLOCK_PATTERNS.some((rx) => rx.test(query))) {
        const refusal =
          "That needs our pharmacist—I can't handle verification, counselling, dosing advice, or verbal prescriptions. I'll flag the pharmacist for you.";
        setEscalatedToRph(true);
        appendTurn({ id: `e-${Date.now()}-${seq}`, speaker: 'RPh Escalation', text: refusal });
        speakRef.current(refusal);
        return;
      }

      setIsThinking(true);
      isThinkingRef.current = true;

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

        if (seq !== requestSeqRef.current) return;

        if (!res.ok) {
          const errBody = await res.json().catch(() => ({} as { error?: string }));
          throw new Error(errBody.error ? `${res.status}: ${errBody.error}` : `HTTP ${res.status}`);
        }

        const data = (await res.json()) as {
          reply?: string;
          escalateToRph?: boolean;
          targetStage?: string;
        };

        if (seq !== requestSeqRef.current) return;

        const reply = data.reply?.trim() || "I'm here—how can I help you today?";

        if (data.escalateToRph) {
          setEscalatedToRph(true);
          appendTurn({ id: `r-${Date.now()}-${seq}`, speaker: 'RPh Escalation', text: reply });
        } else {
          const blockedStages = new Set(['Data Verification', 'Clinical Verification', 'Product Check', 'Counselling']);
          if (data.targetStage && !blockedStages.has(data.targetStage) && onOpenStage) {
            onOpenStage(data.targetStage);
          }
          appendTurn({
            id: `a-${Date.now()}-${seq}`,
            speaker: 'SmartRx Agent',
            text: reply,
            stageAction: data.targetStage,
          });
        }
        speakRef.current(reply);
      } catch (err) {
        if (seq !== requestSeqRef.current) return;
        const msg = err instanceof Error ? err.message : 'Network error';
        appendTurn({
          id: `f-${Date.now()}-${seq}`,
          speaker: 'SmartRx Agent',
          text: `Connection issue with /api/agent (${msg}). Please try again.`,
        });
      } finally {
        if (seq === requestSeqRef.current) {
          setIsThinking(false);
          isThinkingRef.current = false;
        }
      }
    },
    [appendTurn, highFlags, onOpenStage, overdueCount, pickupQueue, stopSpeechNow, totalRx, urgentWaiters]
  );

  const flushPendingUtterance = useCallback(() => {
    const text = pendingUtteranceRef.current.trim();
    pendingUtteranceRef.current = '';
    setInterimText('');
    if (text) {
      void runAgentTurn(text);
    }
  }, [runAgentTurn]);

  const startRecognition = useCallback(() => {
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }

    if (!sessionActiveRef.current && !wakeWordRef.current) {
      setMicStatus('Idle');
      return;
    }

    const Ctor = getSpeechCtor();
    if (!Ctor) return;

    teardownRecognition();
    const myGen = genRef.current;

    const rec = new Ctor();
    rec.lang = 'en-CA';
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onstart = () => {
      if (genRef.current !== myGen) return;
      setMicStatus('Listening');
    };

    rec.onresult = (event) => {
      if (genRef.current !== myGen) return;

      let finalChunk = '';
      let interimChunk = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const piece = event.results[i]?.[0]?.transcript ?? '';
        if (event.results[i].isFinal) {
          finalChunk += `${piece} `;
        } else {
          interimChunk += piece;
        }
      }

      const combinedLive = `${finalChunk} ${interimChunk}`.trim();
      if (combinedLive) {
        setLastHeard(combinedLive.slice(-60));
      }

      if (!sessionActiveRef.current && wakeWordRef.current) {
        const now = Date.now();
        if (WAKE_WORD_REGEX.test(combinedLive) && now - wakeGreetingAtRef.current > 2500) {
          wakeGreetingAtRef.current = now;
          sessionActiveRef.current = true;
          setIsSessionActive(true);
          pendingUtteranceRef.current = '';
          setInterimText('');
          stopSpeechNow();

          const afterWake = combinedLive.replace(WAKE_WORD_REGEX, '').trim();
          if (afterWake.length > 3) {
            pendingUtteranceRef.current = afterWake;
            if (pauseTimerRef.current !== null) window.clearTimeout(pauseTimerRef.current);
            pauseTimerRef.current = window.setTimeout(() => flushPendingUtterance(), 800);
          } else {
            const greeting = "Hi, SmartRx Assistant here. How can I help?";
            appendTurn({ id: `w-${now}`, speaker: 'SmartRx Agent', text: greeting });
            speakRef.current(greeting);
          }
        }
        return;
      }

      // Barge-in with self-echo filter: ignore the agent's own speaker leaking back into the mic.
      if (isSpeakingRef.current) {
        const cleaned = combinedLive.replace(WAKE_WORD_REGEX, '').trim().toLowerCase();
        const words = cleaned.split(/\s+/).filter(Boolean);
        const agentWords = spokenTextRef.current.toLowerCase();
        const isEcho =
          Date.now() - speechStartedAtRef.current < 650 ||
          (words.length > 0 && words.every((w) => agentWords.includes(w)));
        if (isEcho || words.length < 2) {
          return;
        }
        stopSpeechNow();
        requestSeqRef.current += 1;
      }

      if (finalChunk.trim()) {
        pendingUtteranceRef.current = `${pendingUtteranceRef.current} ${finalChunk}`.trim();
      }
      const liveBuf = `${pendingUtteranceRef.current} ${interimChunk}`.trim();
      setInterimText(liveBuf);

      if (pauseTimerRef.current !== null) window.clearTimeout(pauseTimerRef.current);
      const waitMs = finalChunk.trim() ? 650 : 1200;
      pauseTimerRef.current = window.setTimeout(() => {
        flushPendingUtterance();
      }, waitMs);
    };

    rec.onerror = (ev) => {
      if (genRef.current !== myGen) return;
      const err = ev?.error ?? '';
      if (err === 'not-allowed' || err === 'service-not-allowed' || err === 'audio-capture') {
        sessionActiveRef.current = false;
        wakeWordRef.current = false;
        setIsSessionActive(false);
        setWakeWordEnabled(false);
        setMicStatus('Blocked');
        return;
      }
      if (err !== 'aborted') {
        setMicStatus('Retry');
      }
    };

    rec.onend = () => {
      if (genRef.current !== myGen) return;
      if (sessionActiveRef.current || wakeWordRef.current) {
        restartTimerRef.current = window.setTimeout(() => {
          startRecognitionRef.current();
        }, 180);
      } else {
        setMicStatus('Idle');
      }
    };

    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      if (genRef.current === myGen) {
        setMicStatus('Retry');
        restartTimerRef.current = window.setTimeout(() => {
          startRecognitionRef.current();
        }, 350);
      }
    }
  }, [appendTurn, flushPendingUtterance, stopSpeechNow, teardownRecognition]);

  startRecognitionRef.current = startRecognition;

  const speakResponse = useCallback(
    (text: string, endCallAfter?: boolean) => {
      if (!voiceReplyRef.current || typeof window === 'undefined' || !('speechSynthesis' in window)) {
        if (endCallAfter) {
          sessionActiveRef.current = false;
          setIsSessionActive(false);
          if (!wakeWordRef.current) {
            teardownRecognition();
            setMicStatus('Idle');
          }
        }
        return;
      }

      stopSpeechNow();
      isSpeakingRef.current = true;
      setIsSpeaking(true);

      // Keep mic listening during speech for immediate barge-in interruption.
      if ((sessionActiveRef.current || wakeWordRef.current) && !recognitionRef.current) {
        startRecognitionRef.current();
      }

      const utterance = new SpeechSynthesisUtterance(text);
      const resolvedVoice = pickNaturalVoice(); if (resolvedVoice) { selectedVoiceRef.current = resolvedVoice; } const voice = selectedVoiceRef.current;
      if (voice) utterance.voice = voice;
      spokenTextRef.current = text;
      speechStartedAtRef.current = Date.now();
      utterance.rate = 1.02;
      utterance.pitch = 0.98;

      let completed = false;
      const finishSpeech = () => {
        if (completed) return;
        completed = true;
        if (speechWatchdogRef.current !== null) {
          window.clearTimeout(speechWatchdogRef.current);
          speechWatchdogRef.current = null;
        }
        isSpeakingRef.current = false;
        setIsSpeaking(false);
        if (endCallAfter) {
          sessionActiveRef.current = false;
          setIsSessionActive(false);
          if (!wakeWordRef.current) {
            teardownRecognition();
            setMicStatus('Idle');
          }
        } else if (sessionActiveRef.current || wakeWordRef.current) {
          startRecognitionRef.current();
        }
      };

      utterance.onend = finishSpeech;
      utterance.onerror = finishSpeech;

      // Guard against browser SpeechSynthesis getting stuck without firing onend.
      const estMs = Math.min(16000, Math.max(2500, text.length * 75));
      speechWatchdogRef.current = window.setTimeout(finishSpeech, estMs);

      window.speechSynthesis.speak(utterance);
    },
    [stopSpeechNow, teardownRecognition]
  );

  speakRef.current = speakResponse;

  const toggleCallSession = () => {
    if (isSessionActive) {
      sessionActiveRef.current = false;
      setIsSessionActive(false);
      clearTimers();
      pendingUtteranceRef.current = '';
      setInterimText('');
      stopSpeechNow();

      if (wakeWordRef.current) {
        restartTimerRef.current = window.setTimeout(() => startRecognition(), 200);
      } else {
        teardownRecognition();
        setMicStatus('Idle');
      }
      return;
    }

    sessionActiveRef.current = true;
    setIsSessionActive(true);
    startRecognition();
  };

  const toggleWakeWord = () => {
    const next = !wakeWordEnabled;
    wakeWordRef.current = next;
    setWakeWordEnabled(next);

    if (next) {
      startRecognition();
    } else if (!sessionActiveRef.current) {
      clearTimers();
      stopSpeechNow();
      teardownRecognition();
      setMicStatus('Idle');
    }
  };

  useEffect(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const preload = () => {
        const v = pickNaturalVoice();
        if (v) selectedVoiceRef.current = v;
      };
      preload();
      window.speechSynthesis.addEventListener?.('voiceschanged', preload);
      return () => {
        window.speechSynthesis.removeEventListener?.('voiceschanged', preload);
      };
    }
    return undefined;
  }, []);

  useEffect(() => {
    try {
      if (isSessionActive) {
        sessionStorage.setItem('smartrx_voice_active', '1');
        sessionActiveRef.current = true;
        startRecognitionRef.current();
      } else {
        sessionStorage.removeItem('smartrx_voice_active');
      }
    } catch {
      // ignore storage errors
    }
  }, [isSessionActive]);

  useEffect(() => {
    return () => {
      clearTimers();
      stopSpeechNow();
      teardownRecognition();
    };
  }, [clearTimers, stopSpeechNow, teardownRecognition]);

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

        <div className="flex flex-wrap items-center gap-2">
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
          <span className="text-[11px] text-slate-300">
            Mic: {isSpeaking ? 'Speaking (Barge-In)' : micStatus}
          </span>
        </div>
      </div>

      <div className="p-4 bg-slate-50/60">
        <div className="flex flex-col sm:flex-row gap-4 items-stretch">
          {/* Left Column: Prominent Talk to Agent button + Interactive AI Robot Avatar */}
          <div className="flex sm:flex-col items-center justify-between gap-2.5 sm:w-[168px] shrink-0">
            <button
              type="button"
              onClick={toggleCallSession}
              disabled={!speechSupported}
              className={`w-full inline-flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-xs font-bold tracking-wide shadow-sm transition-all cursor-pointer ${
                isSessionActive
                  ? 'bg-rose-600 text-white hover:bg-rose-700 ring-2 ring-rose-300/70'
                  : speechSupported
                  ? 'bg-emerald-700 text-white hover:bg-emerald-800 shadow-emerald-900/15'
                  : 'bg-slate-200 text-slate-500 cursor-not-allowed'
              }`}
            >
              <span
                className={`w-2.5 h-2.5 rounded-full bg-current ${
                  isSessionActive ? 'animate-ping' : 'animate-pulse'
                }`}
              />
              {isSessionActive ? 'Stop Call' : 'Talk to Agent'}
            </button>

            <button
              type="button"
              onClick={toggleCallSession}
              disabled={!speechSupported}
              title={isSessionActive ? 'Stop voice call' : 'Tap to talk to SmartRx Agent'}
              className={`group relative w-full sm:flex-1 min-h-[96px] rounded-2xl border-2 flex flex-col items-center justify-center gap-1.5 transition-all cursor-pointer overflow-hidden ${
                escalatedToRph
                  ? 'bg-amber-950/95 border-amber-400 shadow-md shadow-amber-500/20'
                  : isSpeaking
                  ? 'bg-[#111c19] border-amber-400/80 shadow-md shadow-amber-400/20'
                  : isSessionActive
                  ? 'bg-[#111c19] border-emerald-400 shadow-md shadow-emerald-500/25'
                  : 'bg-[#111c19] border-emerald-800/70 hover:border-emerald-400/80 hover:shadow-md'
              }`}
            >
              {(isSessionActive || isSpeaking || escalatedToRph) && (
                <span
                  className={`absolute w-16 h-16 rounded-full animate-ping opacity-20 ${
                    escalatedToRph
                      ? 'bg-amber-400'
                      : isSpeaking
                      ? 'bg-amber-300'
                      : 'bg-emerald-400'
                  }`}
                />
              )}

              <svg
                viewBox="0 0 64 64"
                className={`relative z-10 w-12 h-12 transition-transform duration-300 group-hover:scale-105 ${
                  isSpeaking ? 'animate-pulse' : ''
                }`}
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <line
                  x1="32"
                  y1="8"
                  x2="32"
                  y2="16"
                  stroke={escalatedToRph ? '#fbbf24' : '#34d399'}
                  strokeWidth="3"
                  strokeLinecap="round"
                />
                <circle
                  cx="32"
                  cy="7"
                  r="3.5"
                  fill={escalatedToRph ? '#fbbf24' : isSpeaking ? '#fcd34d' : '#34d399'}
                />
                <rect x="7" y="26" width="5" height="12" rx="2.5" fill={escalatedToRph ? '#f59e0b' : '#10b981'} />
                <rect x="52" y="26" width="5" height="12" rx="2.5" fill={escalatedToRph ? '#f59e0b' : '#10b981'} />
                <rect
                  x="13"
                  y="16"
                  width="38"
                  height="30"
                  rx="10"
                  fill="#0f2922"
                  stroke={escalatedToRph ? '#fbbf24' : isSpeaking ? '#fcd34d' : '#34d399'}
                  strokeWidth="2.5"
                />
                <rect x="19" y="23" width="26" height="13" rx="6.5" fill="#071511" />
                <circle
                  cx="26"
                  cy="29.5"
                  r="3"
                  fill={escalatedToRph ? '#fbbf24' : isSpeaking ? '#fcd34d' : '#6ee7b7'}
                />
                <circle
                  cx="38"
                  cy="29.5"
                  r="3"
                  fill={escalatedToRph ? '#fbbf24' : isSpeaking ? '#fcd34d' : '#6ee7b7'}
                />
                <path
                  d={isSpeaking ? 'M25 40.5 Q32 44.5 39 40.5' : 'M26 40.5 H38'}
                  stroke={escalatedToRph ? '#fbbf24' : '#34d399'}
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
                <path
                  d="M28 53 H36 M32 49 V57"
                  stroke={escalatedToRph ? '#fbbf24' : '#34d399'}
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
              </svg>

              <span
                className={`relative z-10 text-[10px] font-semibold uppercase tracking-wider ${
                  escalatedToRph
                    ? 'text-amber-200'
                    : isSpeaking
                    ? 'text-amber-200'
                    : isSessionActive
                    ? 'text-emerald-300'
                    : 'text-slate-300 group-hover:text-emerald-200'
                }`}
              >
                {escalatedToRph
                  ? 'RPh Needed'
                  : isSpeaking
                  ? 'Speaking...'
                  : isThinking
                  ? 'Thinking...'
                  : isSessionActive
                  ? 'Listening...'
                  : 'Tap to Speak'}
              </span>
            </button>
          </div>

          {/* Right Column: Input + Send + Response Panel */}
          <div className="flex-1 flex flex-col justify-between gap-3 min-w-0">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runAgentTurn(inputText);
                setInputText('');
              }}
              className="flex flex-col sm:flex-row gap-2"
            >
              <input
                type="text"
                value={interimText || inputText}
                onChange={(e) => {
                  setInterimText('');
                  setInputText(e.target.value);
                }}
                placeholder='Talk naturally, say "Hey SmartRx" (with Wake Word On), or say "open Intake" / "okay bye"...'
                className="flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/10"
              />

              <button
                type="submit"
                disabled={isThinking}
                className="rounded-xl bg-[#111c19] text-white px-5 py-2.5 text-xs font-semibold hover:bg-emerald-900 disabled:opacity-60 transition-colors cursor-pointer shrink-0"
              >
                {isThinking ? 'Thinking...' : 'Send'}
              </button>
            </form>

            {wakeWordEnabled && lastHeard && (
              <div className="text-[11px] text-slate-500 px-1 -mt-1">
                Heard: <span className="font-medium text-slate-700">{lastHeard}</span>
              </div>
            )}

            {latestResponse && (
              <div
                className={`flex-1 rounded-xl border px-4 py-3 text-xs flex flex-col justify-center ${
                  latestResponse.speaker === 'RPh Escalation'
                    ? 'bg-amber-50 border-amber-200 text-amber-950'
                    : 'bg-white border-slate-200 text-slate-800'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="font-semibold uppercase tracking-wider text-[10px] text-slate-500">
                    {latestResponse.speaker}
                  </span>
                  {latestResponse.stageAction && (
                    <span className="text-[10px] font-medium text-emerald-800">
                      Opened: {latestResponse.stageAction}
                    </span>
                  )}
                </div>
                <p className="leading-relaxed">{latestResponse.text}</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};



