export default async function handler(req: any, res: any) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const apiKey = String(process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) {
    return res.status(500).json({ error: "GEMINI_API_KEY is not configured on the server." });
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    const imageDataUrl = String(body.imageDataUrl || "").trim();
    const mode = body.mode === "verify" ? "verify" : "extract";
    if (!imageDataUrl.startsWith("data:image/")) {
      return res.status(400).json({ error: "A valid data:image/* URL is required." });
    }

    const commaIdx = imageDataUrl.indexOf(",");
    if (commaIdx === -1) {
      return res.status(400).json({ error: "Malformed image data URL." });
    }

    const header = imageDataUrl.slice(0, commaIdx);
    const base64Data = imageDataUrl.slice(commaIdx + 1);
    const mimeType = (header.match(/data:([^;]+);base64/i) || [])[1] || "image/png";

    const baseKeys =
      "Keys: patientName,dob,healthCard,phone,address,prescriberName,licenseNumber,prescriberAddress,prescriberPhone,prescriberFax,drugName,din,sigShort,prescribedQty,refills,dispenseQty,totalQty,daysSupply,interval,serviceDate,writtenDate,expiryDate.";
    const prompt =
      mode === "verify"
        ? `Independent second-pass audit: re-read ALL visible text (patient demographics, prescriber, drug, SIG, quantities, dates) from this Canadian/Ontario Rx image as compact JSON. Use null if missing. Never copy clinic address into patient address. ${baseKeys}`
        : `Extract ONLY visible text from this Canadian/Ontario Rx image as compact JSON. Use null if missing. Distinguish patient vs prescriber address. ${baseKeys}`;

    const models = ["gemini-3.5-flash-lite", "gemini-3.6-flash", "gemini-3.8-flash"];
    const deadlineMs = Date.now() + 24000;
    let gRes: Response | null = null;
    let modelUsed = "";
    let lastErr = "";

    for (const model of models) {
      if (Date.now() > deadlineMs) break;

      const url =
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=` +
        encodeURIComponent(apiKey);

      const configs = [
        {
          temperature: 0,
          maxOutputTokens: 450,
          responseMimeType: "application/json",
          thinkingConfig: { thinkingLevel: "MINIMAL" },
        },
        {
          temperature: 0,
          maxOutputTokens: 450,
          responseMimeType: "application/json",
        },
      ];

      let modelDone = false;
      for (let cfgIdx = 0; cfgIdx < configs.length && !modelDone; cfgIdx++) {
        for (let attemptNum = 0; attemptNum < 2; attemptNum++) {
          const remainingMs = deadlineMs - Date.now();
          if (remainingMs < 1500) break;

          try {
            const attempt = await fetch(url, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              signal: AbortSignal.timeout(Math.min(9000, remainingMs)),
              body: JSON.stringify({
                contents: [{ parts: [{ text: prompt }, { inlineData: { mimeType, data: base64Data } }] }],
                generationConfig: configs[cfgIdx],
              }),
            });

            if (attempt.ok) {
              gRes = attempt;
              modelUsed = model;
              modelDone = true;
              break;
            }

            const errText = (await attempt.text()).slice(0, 200);
            lastErr = `${model} HTTP ${attempt.status}: ${errText}`;

            if (attempt.status === 400 && cfgIdx === 0) {
              break;
            }
            if (attempt.status === 503 && attemptNum === 0) {
              await new Promise((r) => setTimeout(r, 200));
              continue;
            }
            modelDone = true;
            break;
          } catch (fetchErr: any) {
            lastErr = `${model} timeout/error: ${fetchErr?.message || "aborted"}`;
            modelDone = true;
            break;
          }
        }
      }

      if (gRes) break;
    }

    if (!gRes) {
      return res.status(502).json({ error: "Gemini Vision failed", detail: lastErr });
    }

    const payload: any = await gRes.json();
    const rawText = String(payload?.candidates?.[0]?.content?.parts?.[0]?.text || "").trim();
    if (!rawText) {
      return res.status(502).json({ error: "Empty Gemini Vision response.", model: modelUsed });
    }

    const bt = String.fromCharCode(96).repeat(3);
    const cleaned = rawText
      .replace(new RegExp("^" + bt + "json\\s*", "i"), "")
      .replace(new RegExp(bt + "$", "i"), "")
      .trim();

    let data: any;
    try {
      data = JSON.parse(cleaned);
    } catch {
      return res.status(502).json({
        error: "Invalid JSON from Gemini Vision.",
        model: modelUsed,
        detail: cleaned.slice(0, 200),
      });
    }

    return res.status(200).json({ data, model: modelUsed, mode });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || "Server Vision error." });
  }
}
