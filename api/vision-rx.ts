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

    const prompt =
      "Extract ONLY visible text from this Canadian/Ontario Rx image as compact JSON. Use null if missing. Distinguish patient vs prescriber address. Keys: patientName,dob,healthCard,phone,address,prescriberName,licenseNumber,prescriberAddress,prescriberPhone,prescriberFax,drugName,din,sigShort,prescribedQty,refills,dispenseQty,totalQty,daysSupply,interval,serviceDate,writtenDate,expiryDate.";

    const models = ["gemini-3.6-flash", "gemini-3.8-flash", "gemini-2.5-flash"];
    let gRes: Response | null = null;
    let modelUsed = "";
    let lastErr = "";

    for (const model of models) {
      const url =
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=` +
        encodeURIComponent(apiKey);

      for (let attemptNum = 0; attemptNum < 2; attemptNum++) {
        const attempt = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }, { inlineData: { mimeType, data: base64Data } }] }],
            generationConfig: {
              temperature: 0,
              maxOutputTokens: 450,
              responseMimeType: "application/json",
              thinkingConfig: { thinkingBudget: 0 },
            },
          }),
        });

        if (attempt.ok) {
          gRes = attempt;
          modelUsed = model;
          break;
        }

        const errText = (await attempt.text()).slice(0, 200);
        lastErr = `${model} HTTP ${attempt.status}: ${errText}`;

        if (attempt.status === 503 && attemptNum === 0) {
          await new Promise((r) => setTimeout(r, 350));
          continue;
        }
        break;
      }

      if (gRes) break;
    }

    if (!gRes) {
      return res.status(502).json({ error: "Gemini Vision failed", detail: lastErr });
    }

    const payload: any = await gRes.json();
    const rawText = String(payload?.candidates?.[0]?.content?.parts?.[0]?.text || "").trim();
    if (!rawText) {
      return res.status(502).json({ error: "Empty Gemini Vision response." });
    }

    const bt = String.fromCharCode(96).repeat(3);
    const cleaned = rawText
      .replace(new RegExp("^" + bt + "json\\s*", "i"), "")
      .replace(new RegExp(bt + "$", "i"), "")
      .trim();

    const data = JSON.parse(cleaned);
    return res.status(200).json({ data, model: modelUsed });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || "Server Vision error." });
  }
}
