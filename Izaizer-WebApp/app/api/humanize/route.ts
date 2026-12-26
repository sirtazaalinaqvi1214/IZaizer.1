import { NextRequest, NextResponse } from "next/server";
import { buildInput, EDITOR_PROMPT, FINAL_CHECK, getHumanizePrompt, POLISH_PROMPT, STRENGTH, TONES } from "@/lib/humanize-prompt";
import { findHabits, withoutEmDashes } from "@/lib/polish";
export const runtime = "nodejs";
export const maxDuration = 60;

class GeminiError extends Error {}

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
    const { text, tone, details: rawDetails } = await req.json();
    const details = typeof rawDetails === "string" ? rawDetails.trim() : "";
    if (typeof text !== "string" || text.trim().split(/\s+/).length < 20) return NextResponse.json({ error: "Please provide at least 20 words." }, { status: 400 });
    if (text.length > 18000) return NextResponse.json({ error: "Please keep the text under 18,000 characters." }, { status: 400 });
    if (details.length > 2000) return NextResponse.json({ error: "Please keep your details under 2,000 characters." }, { status: 400 });
    const key = process.env.GEMINI_API_KEY;
    if (!key) return NextResponse.json({ error: "The app is not connected to Gemini yet. Add GEMINI_API_KEY in your Vercel environment variables." }, { status: 503 });

    const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
    const generationConfig: Record<string, unknown> = { maxOutputTokens: 8192 };
    // Google advises leaving temperature at its default for Gemini 3 models.
    if (!/^gemini-3/.test(model)) generationConfig.temperature = 0.9;
    // Low thinking lets the model check its draft against the rules without a long wait.
    if (/^gemini-3/.test(model)) generationConfig.thinkingConfig = { thinkingLevel: "low" };

    const settings = `Tone: ${TONES.includes(tone) ? tone : "Natural"}\nRewrite strength: ${STRENGTH}`;
    const started = Date.now();
    const signal = AbortSignal.any([req.signal, AbortSignal.timeout(55000)]);
    const generate = async (system: string, input: string) => {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: "user", parts: [{ text: input }] }], generationConfig }),
        signal,
      });
      if (!response.ok || !response.body) {
        const data = await response.json().catch(() => null);
        throw new GeminiError(data?.error?.message || "Gemini request failed. Check your API key and model setting.");
      }
      return readGemini(response.body);
    };

    const collect = async (pieces: AsyncIterable<string>) => {
      let all = "";
      for await (const piece of pieces) all += piece;
      return all.trim();
    };

    // Pass 1: rewrite.
    let draft = await collect(await generate(`${await getHumanizePrompt()}\n\n${settings}\n\n${FINAL_CHECK}`, buildInput(text, details)));
    if (!draft) return NextResponse.json({ error: "The model returned an empty response. Please try again." }, { status: 502 });

    // Long texts can use up the time limit. Only start another pass if one as slow as the first would still finish.
    const passTime = (Date.now() - started) * 1.3;
    const hasTime = () => Date.now() - started + passTime < 50000;

    // Pass 2: edit against the source. If it fails, carry on with the draft we have.
    if (hasTime()) {
      try {
        draft = (await collect(await generate(`${EDITOR_PROMPT}\n\n${settings}`, buildInput(text, details, draft)))) || draft;
      } catch (error) { if (signal.aborted) throw error; }
    }

    // Pass 3: fix leftover habits. This is the pass the reader sees arrive.
    const finished = draft;
    async function* asIs() { yield finished; }
    let chunks = withoutEmDashes(asIs(), text);
    let first = await chunks.next();
    if (hasTime()) {
      try {
        const polished = withoutEmDashes(await generate(`${POLISH_PROMPT}\n\n${settings}`, buildInput(text, details, draft, findHabits(draft, text))), text);
        const start = await polished.next();
        if (!start.done) { chunks = polished; first = start; }
      } catch (error) { if (signal.aborted) throw error; }
    }

    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(encoder.encode(first.value ?? "")); },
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
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unable to process the text." }, { status: error instanceof GeminiError ? 502 : 500 });
  }
}
