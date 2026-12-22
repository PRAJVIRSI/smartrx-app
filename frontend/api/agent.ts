import type { IncomingMessage, ServerResponse } from 'http';

interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

interface AgentRequestBody {
  message?: string;
  history?: ChatTurn[];
  systemGuardrail?: string;
  queueContext?: {
    totalRx?: number;
    overdueCount?: number;
    urgentWaiters?: number;
    highFlags?: number;
    pickupQueue?: number;
  };
}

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

const RPH_ONLY_STAGE_REGEX = /\b(data\s*verif(ication)?|clinical\s*verif(ication)?|product\s*check|counsel(l?ing)?)\b/i;

function readJsonBody(req: IncomingMessage): Promise<AgentRequestBody> {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk.toString();
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw) as AgentRequestBody);
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function detectExplicitStageCommand(message: string): { targetStage?: string; blockedStage?: string } {
  const m = message.toLowerCase();
  const wantsNavigation = /\b(open|go to|take me to|show me|navigate to|switch to|view|pull up)\b/.test(m);
  if (!wantsNavigation) return {};

  if (RPH_ONLY_STAGE_REGEX.test(m)) {
    if (/data\s*verif/i.test(m)) return { blockedStage: 'Data Verification' };
    if (/clinical\s*verif/i.test(m)) return { blockedStage: 'Clinical Verification' };
    if (/product\s*check/i.test(m)) return { blockedStage: 'Product Check' };
    return { blockedStage: 'Counselling' };
  }

  if (/\bintake\b/.test(m)) return { targetStage: 'Intake' };
  if (/\bdata\s*entry\b/.test(m)) return { targetStage: 'Data Entry' };
  if (/\badjudication\b/.test(m)) return { targetStage: 'Adjudication' };
  if (/\bfilling\b/.test(m)) return { targetStage: 'Filling' };
  if (/\bpickup\b/.test(m)) return { targetStage: 'Pickup' };
  if (/\baudit\b/.test(m)) return { targetStage: 'Audit' };
  if (/\b(home|dashboard|queue)\b/.test(m)) return { targetStage: 'Home' };
  return {};
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== 'POST') {
    res.statusCode = 405;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'Method not allowed' }));
    return;
  }

  let body: AgentRequestBody;
  try {
    body = await readJsonBody(req);
  } catch {
    res.statusCode = 400;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'Invalid JSON body' }));
    return;
  }

  const message = (body.message || '').trim();
  if (!message) {
    res.statusCode = 400;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'Message is required' }));
    return;
  }

  const nav = detectExplicitStageCommand(message);
  if (nav.blockedStage || HARD_BLOCK_PATTERNS.some((rx) => rx.test(message))) {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json');
    res.end(
      JSON.stringify({
        reply: nav.blockedStage
          ? `${nav.blockedStage} requires our pharmacist, so I can't open it for you. Let me get the pharmacist.`
          : "That's something only our pharmacist can handle—I'm not authorized to do data or clinical verification, counselling, dosing or interaction advice, or take a verbal prescription. Let me get the pharmacist for you.",
        escalateToRph: true,
        targetStage: undefined,
      })
    );
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'GEMINI_API_KEY is not configured in Vercel.' }));
    return;
  }

  const q = body.queueContext || {};
  const systemInstruction =
    'You are SmartRx AI Agent, a sharp, warm, human-sounding Ontario Pharmacy Assistant. You know your exact scope: you CAN handle Intake, Data Entry, Adjudication, Filling, Pickup, Audit, Home/queue status, hours, refill intake, pickup readiness, and general questions. You must NEVER perform Data Verification, Clinical Verification, Product Check, Counselling, dosing/interaction advice, medical diagnosis, or accept verbal prescriptions—politely escalate those to the pharmacist. ' +
    'Speak concisely and conversationally (1 to 3 short sentences, no markdown bullets, no robotic phrasing). ' +
    'You can chat naturally about general topics and handle all pharmacy assistant questions (hours, walk-in flu/COVID shot policies, refill intake, pickup readiness, queue counts, callbacks). ' +
    `Live queue snapshot: ${q.totalRx ?? 0} total Rx, ${q.overdueCount ?? 0} overdue, ${q.urgentWaiters ?? 0} urgent waiters, ${q.highFlags ?? 0} high flags, ${q.pickupQueue ?? 0} ready for pickup. ` +
    'STRICT RULE: Never perform data verification, clinical verification, counselling, dosing/interaction advice, medical diagnosis, or accept verbal prescriptions from a doctor. Politely redirect those to the pharmacist.';

  const contents = [
    ...(body.history || []).slice(-8).map((t) => ({
      role: t.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: t.content }],
    })),
    {
      role: 'user',
      parts: [{ text: message }],
    },
  ];

  const primaryModel = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const models = Array.from(new Set([primaryModel, 'gemini-2.5-flash-lite', 'gemini-2.5-flash']));

  try {
    let lastStatus = 503;
    let lastErrText = '';
    let data: { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> } | null = null;

    for (const model of models) {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

      for (let attempt = 0; attempt < 2; attempt++) {
        const upstream = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            system_instruction: { parts: [{ text: systemInstruction }] },
            contents,
            generationConfig: {
              temperature: 0.35,
              maxOutputTokens: 140,
            },
          }),
        });

        if (upstream.ok) {
          data = (await upstream.json()) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          };
          break;
        }

        lastStatus = upstream.status;
        lastErrText = await upstream.text();

        if (upstream.status !== 503 && upstream.status !== 429) {
          res.statusCode = 502;
          res.setHeader('Content-Type', 'application/json');
          res.end(
            JSON.stringify({
              error: `Gemini API error: ${upstream.status}`,
              details: lastErrText.slice(0, 300),
            })
          );
          return;
        }

        if (attempt === 0) {
          await sleep(400 + Math.floor(Math.random() * 250));
        }
      }

      if (data) break;
    }

    if (!data) {
      res.statusCode = 502;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          error: `Gemini API error: ${lastStatus}`,
          details: lastErrText.slice(0, 300),
        })
      );
      return;
    }

    const reply =
      data.candidates?.[0]?.content?.parts
        ?.map((p) => p.text || '')
        .join('')
        .trim() || "I'm here—how can I help you today?";

    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ reply, escalateToRph: false, targetStage: nav.targetStage }));
  } catch (err) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Agent request failed' }));
  }
}

