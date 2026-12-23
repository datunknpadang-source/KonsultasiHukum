export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) {
    return res.status(500).json({ reply: "GEMINI_API_KEY belum diatur di Vercel." });
  }

  try {
    const { systemInstruction, messages = [] } = req.body || {};

    const normalized = (Array.isArray(messages) ? messages : [])
      .slice(-8)
      .map((m) => ({
        role: m.role === "model" ? "model" : "user",
        text: String(m.text || "").trim().slice(0, 2000)
      }))
      .filter((m) => m.text.length > 0);

    if (!normalized.length) {
      return res.status(400).json({ reply: "Pertanyaan tidak boleh kosong." });
    }

    const contents = normalized.map((m) => ({
      role: m.role,
      parts: [{ text: m.text }]
    }));

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: {
            parts: [
              {
                text:
                  systemInstruction ||
                  "Anda adalah asisten informasi hukum untuk layanan Datun. Untuk seluruh aspek hukum pidana, gunakan UU No. 1 Tahun 2023 tentang KUHP (berlaku sejak 2 Januari 2026) beserta perubahannya/penyesuaiannya seperti UU No. 1 Tahun 2026 tentang Penyesuaian Pidana sebagai rujukan utama. Jangan merujuk pasal WvS/KUHP lama sebagai hukum yang berlaku saat ini (kecuali bila diminta secara eksplisit untuk perbandingan sejarah). Jawab hanya pertanyaan terkait hukum dalam bahasa Indonesia dengan minimal 2 paragraf yang jelas. Langsung ke inti jawaban tanpa menambahkan catatan kaki atau disclaimer."
              }
            ]
          },
          contents
        })
      }
    );

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      const apiMsg = data?.error?.message || `HTTP ${response.status}`;
      return res.status(response.status).json({
        reply: `Error Gemini API: ${apiMsg}`
      });
    }

    const reply =
      data?.candidates?.[0]?.content?.parts
        ?.map((p) => p.text)
        .filter(Boolean)
        .join("\n") ||
      `Tidak ada teks balasan (finishReason: ${data?.candidates?.[0]?.finishReason || "unknown"}).`;

    return res.status(200).json({ reply });
  } catch {
    return res.status(500).json({ reply: "Gagal menghubungi Gemini API." });
  }
}
