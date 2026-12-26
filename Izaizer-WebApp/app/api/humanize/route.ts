import { NextRequest, NextResponse } from "next/server";
import { buildInput, FINAL_CHECK, getHumanizePrompt, NOTES_PROMPT, POLISH_PROMPT, STRENGTH, TONES } from "@/lib/humanize-prompt";
import { findHabits, findMissing, withoutEmDashes } from "@/lib/polish";
export const runtime = "nodejs";
export const maxDuration = 60;

class GeminiError extends Error {}

type GeminiReply = {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  error?: { message?: string };
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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
    const generationConfig: Record<string, unknown> = { maxOutputTokens: 16384 };
    // Google advises leaving temperature at its default for Gemini 3 models.
    if (!/^gemini-3/.test(model)) generationConfig.temperature = 0.9;
    // Low thinking lets the model check its draft against the rules without a long wait.
    if (/^gemini-3/.test(model)) generationConfig.thinkingConfig = { thinkingLevel: "low" };

    const settings = `Tone: ${TONES.includes(tone) ? tone : "Natural"}\nRewrite strength: ${STRENGTH}`;
    const started = Date.now();
    const signal = AbortSignal.any([req.signal, AbortSignal.timeout(55000)]);
    const elapsed = () => Date.now() - started;
    // Returns a whole reply. Throws if it is blocked, cut short or empty. Retries when Gemini is busy.
    const generate = async (system: string, input: string, tries = 3): Promise<string> => {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: "user", parts: [{ text: input }] }], generationConfig }),
        signal,
      });
      const data: GeminiReply | null = await response.json().catch(() => null);
      if (!response.ok) {
        const busy = response.status === 429 || response.status >= 500;
        if (busy && tries > 1 && elapsed() < 35000) {
          await wait((4 - tries) * 1500);
          return generate(system, input, tries - 1);
        }
        throw new GeminiError(response.status === 429 ? "Gemini's usage limit was reached. Please try again in a minute." : data?.error?.message || "Gemini request failed. Check your API key and model setting.");
      }
      const candidate = data?.candidates?.[0];
      const reason = data?.promptFeedback?.blockReason || candidate?.finishReason;
      if (reason && reason !== "STOP") throw new GeminiError(`The model stopped early (${reason}).`);
      const reply = candidate?.content?.parts?.filter((p) => !p.thought).map((p) => p.text || "").join("").trim();
      if (!reply) throw new GeminiError("The model returned an empty response. Please try again.");
      return reply;
    };

    // Pass 1: notes. Later passes work from these, never from the source, so they cannot copy its sentences.
    const notes = await generate(NOTES_PROMPT, `SOURCE:\n${text}`);
    // Pass 2: write the piece from the notes.
    const writing = Date.now();
    let draft = await generate(`${await getHumanizePrompt()}\n\n${settings}\n\n${FINAL_CHECK}`, buildInput(notes, details));
    const passTime = (Date.now() - writing) * 1.3;

    // Pass 3: fix what the checks find. It runs once more if facts are still missing.
    let issue = "";
    let missing = findMissing(draft, text);
    for (let round = 0; round === 0 || (round === 1 && missing.length); round++) {
      // Long texts can use up the time limit, so only start if there is room to finish.
      if (elapsed() + passTime > 52000) { issue = "time"; break; }
      try {
        const problems = [...missing.map((m) => `- MISSING: ${m}`), ...findHabits(draft, text)];
        const next = await generate(`${POLISH_PROMPT}\n\n${settings}`, buildInput(notes, details, draft, problems));
        const lost = findMissing(next, text);
        if (lost.length <= missing.length) { draft = next; missing = lost; } else issue = "facts";
      } catch (error) {
        if (req.signal.aborted) throw error;
        console.warn("Edit pass failed:", error instanceof Error ? error.message : error);
        issue = "gemini";
      }
    }
    if (missing.length) issue = "missing";

    return new Response(withoutEmDashes(draft, text), { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Issue": issue } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unable to process the text." }, { status: error instanceof GeminiError ? 502 : 500 });
  }
}
