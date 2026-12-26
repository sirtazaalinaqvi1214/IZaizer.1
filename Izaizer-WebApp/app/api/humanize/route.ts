import { NextRequest, NextResponse } from "next/server";
import { HUMANIZE_PROMPT, STRENGTHS, TONES } from "@/lib/humanize-prompt";
export const runtime = "nodejs";
export const maxDuration = 60;

type GeminiChunk = {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
};

// Yields text as Gemini produces it. Throws if the reply is blocked or cut short.
async function* readGemini(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += done ? decoder.decode() + "\n" : decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const chunk: GeminiChunk = JSON.parse(line.slice(5));
        const candidate = chunk.candidates?.[0];
        const text = candidate?.content?.parts?.filter((p) => !p.thought).map((p) => p.text || "").join("");
        if (text) yield text;
        const reason = chunk.promptFeedback?.blockReason || candidate?.finishReason;
        if (reason && reason !== "STOP") throw new Error(`The model stopped early (${reason}).`);
      }
      if (done) return;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export async function POST(req: NextRequest) {
  try {
    const { text, tone, strength } = await req.json();
    if (typeof text !== "string" || text.trim().split(/\s+/).length < 20) return NextResponse.json({ error: "Please provide at least 20 words." }, { status: 400 });
    if (text.length > 18000) return NextResponse.json({ error: "Please keep the text under 18,000 characters." }, { status: 400 });
    const key = process.env.GEMINI_API_KEY;
    if (!key) return NextResponse.json({ error: "The app is not connected to Gemini yet. Add GEMINI_API_KEY in your Vercel environment variables." }, { status: 503 });

    const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
    const generationConfig: Record<string, unknown> = { temperature: 0.75, maxOutputTokens: 8192 };
    // Flash-Lite already defaults to minimal thinking. Other Gemini 3 models default higher, which adds delay.
    if (/^gemini-3/.test(model) && !model.includes("flash-lite")) generationConfig.thinkingConfig = { thinkingLevel: "low" };

    const settings = `Tone: ${TONES.includes(tone) ? tone : "Natural"}\nRewrite strength: ${STRENGTHS[strength] ?? STRENGTHS.Balanced}`;
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: `${HUMANIZE_PROMPT}\n\n${settings}` }] },
        contents: [{ role: "user", parts: [{ text }] }],
        generationConfig,
      }),
      signal: AbortSignal.any([req.signal, AbortSignal.timeout(55000)]),
    });
    if (!response.ok || !response.body) {
      const data = await response.json().catch(() => null);
      return NextResponse.json({ error: data?.error?.message || "Gemini request failed. Check your API key and model setting." }, { status: 502 });
    }

    // Wait for the first piece of text, so early failures still return a normal JSON error.
    const chunks = readGemini(response.body);
    const first = await chunks.next();
    if (first.done) return NextResponse.json({ error: "The model returned an empty response. Please try again." }, { status: 502 });

    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(encoder.encode(first.value)); },
      async pull(controller) {
        try {
          const next = await chunks.next();
          if (next.done) controller.close(); else controller.enqueue(encoder.encode(next.value));
        } catch (error) { controller.error(error); }
      },
      async cancel() { await chunks.return(undefined); },
    });
    return new Response(stream, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unable to process the text." }, { status: 500 });
  }
}
