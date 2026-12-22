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

  if (HARD_BLOCK_PATTERNS.some((rx) => rx.test(message))) {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json');
    res.end(
      JSON.stringify({
        reply:
          'That requires pharmacist authority—I cannot perform data/clinical verification, counselling, medical/interaction advice, or accept a verbal prescription. I am flagging this for the pharmacist.',
        escalateToRph: true,
        targetStage: 'Clinical Verification',
      })
    );
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json');
    res.end(
      JSON.stringify({
        error: 'GEMINI_API_KEY is not configured in Vercel Environment Variables.',
      })
    );
    return;
  }

  const q = body.queueContext || {};
  const systemInstruction =
    (body.systemGuardrail ||
      'You are SmartRx AI Agent acting strictly as a Pharmacy Assistant.') +
    ` Live queue context (synthetic demo): totalRx=${q.totalRx ?? 0}, overdue=${q.overdueCount ?? 0}, urgentWaiters=${q.urgentWaiters ?? 0}, highFlags=${q.highFlags ?? 0}, pickup=${q.pickupQueue ?? 0}. ` +
    'Answer naturally and concisely in 1-3 sentences. You may discuss general pharmacy assistant topics (walk-in flu shot availability policies, hours, refill intake, queue counts, general conversation). ' +
    'Never perform clinical/data verification, counselling, dosing/interaction advice, or accept verbal prescriptions from a doctor.';

  const contents = [
    ...(body.history || []).slice(-6).map((t) => ({
      role: t.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: t.content }],
    })),
    {
      role: 'user',
      parts: [{ text: message }],
    },
  ];

  try {
    const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const upstream = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemInstruction }] },
        contents,
        generationConfig: {
          temperature: 0.6,
          maxOutputTokens: 220,
        },
      }),
    });

    if (!upstream.ok) {
      const errText = await upstream.text();
      res.statusCode = 502;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: `Gemini API error: ${upstream.status}`, details: errText.slice(0, 300) }));
      return;
    }

    const data = (await upstream.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };

    const reply =
      data.candidates?.[0]?.content?.parts
        ?.map((p) => p.text || '')
        .join('')
        .trim() || 'I am here on the assistant line—how can I help with intake or queue status?';

    let targetStage: string | undefined;
    if (/pickup|ready/i.test(message)) targetStage = 'Pickup';
    else if (/refill|intake|upload|vaccin|flu/i.test(message)) targetStage = 'Intake';
    else if (/fill|queue|waiter|overdue/i.test(message)) {
      targetStage = (q.overdueCount ?? 0) > 0 ? 'Data Entry' : 'Filling';
    }

    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ reply, escalateToRph: false, targetStage }));
  } catch (err) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Agent request failed' }));
  }
}

