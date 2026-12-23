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

    const listRes = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models?key=" + encodeURIComponent(apiKey)
    );
    if (!listRes.ok) {
      const listErr = (await listRes.text()).slice(0, 250);
      return res.status(502).json({ error: `ListModels HTTP ${listRes.status}`, detail: listErr });
    }

    const listJson: any = await listRes.json();
    const excludePattern = /(tts|audio|image|imagen|veo|embedding|aqa|robotics|computer-use|learnlm)/i;
    const available: string[] = (listJson?.models || [])
      .filter((m: any) => (m?.supportedGenerationMethods || []).includes("generateContent"))
      .map((m: any) => String(m?.name || "").replace(/^models\//, ""))
      .filter((n: string) => n.toLowerCase().includes("gemini") && !excludePattern.test(n));

    const preferredOrder = [
      ...available.filter((n) => n === "gemini-2.5-flash" || n === "gemini-2.0-flash"),
      ...available.filter((n) => n.includes("flash") && !n.includes("lite")),
      ...available.filter((n) => n.includes("pro")),
      ...available,
    ];
    const uniqueModels = Array.from(new Set(preferredOrder));

    if (!uniqueModels.length) {
      return res.status(502).json({ error: "No Gemini Vision models available for this API key." });
    }

    const prompt = [
      "Read ONLY what is explicitly visible in this prescription image. Never guess or invent missing values.",
      "Recognize Ontario/Canadian labels (OHIP, HCN, SCN, Health Card #) and distinguish patient vs prescriber address.",
      "Return JSON only with keys: patientName, dob, healthCard, phone, address, prescriberName, licenseNumber, prescriberAddress, prescriberPhone, prescriberFax, drugName, din, sigShort, prescribedQty, refills, dispenseQty, totalQty, daysSupply, interval, serviceDate, writtenDate, expiryDate."
    ].join("\n");

    let gRes: Response | null = null;
    let lastErr = "";

    for (const model of uniqueModels.slice(0, 6)) {
      const url =
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=` +
        encodeURIComponent(apiKey);

      const attempt = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }, { inlineData: { mimeType, data: base64Data } }] }],
          generationConfig: { temperature: 0, responseMimeType: "application/json" },
        }),
      });

      if (attempt.ok) {
        gRes = attempt;
        break;
      }

      lastErr = `${model} HTTP ${attempt.status}: ${(await attempt.text()).slice(0, 200)}`;
      if (attempt.status !== 404 && attempt.status !== 400) {
        return res.status(502).json({ error: `Gemini Vision HTTP ${attempt.status}`, detail: lastErr });
      }
    }

    if (!gRes) {
      return res.status(502).json({ error: "Gemini Vision failed on all candidate models", detail: lastErr });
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
    return res.status(200).json({ data });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || "Server Vision error." });
  }
}
