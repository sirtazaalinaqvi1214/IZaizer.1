import { NextRequest, NextResponse } from "next/server";
import { buildInput, EDITOR_PROMPT, FINAL_CHECK, getHumanizePrompt, POLISH_PROMPT, STRENGTH, TONES } from "@/lib/humanize-prompt";
import { findHabits, findMissing, matchParagraphs, withoutEmDashes } from "@/lib/polish";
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
    const generationConfig: Record<string, unknown> = { temperature: 0.75, maxOutputTokens: 8192 };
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

    // Pass 1: rewrite.
    let draft = await generate(`${await getHumanizePrompt()}\n\n${settings}\n\n${FINAL_CHECK}`, buildInput(text, details));
    let missing = findMissing(draft, text);
    let issue = "";

    // Long texts can use up the time limit. Only start another pass if one as slow as the first would still finish.
    const passTime = elapsed() * 1.3;
    // Runs an edit and keeps it only if it loses no facts and passes the given test.
    const improve = async (system: string, problems: string[], better: (next: string) => boolean) => {
      if (elapsed() + passTime > 52000) { issue = "time"; return; }
      try {
        const next = await generate(`${system}\n\n${settings}`, buildInput(text, details, draft, problems));
        const lost = findMissing(next, text);
        if (lost.length < missing.length || (lost.length === missing.length && better(next))) { draft = next; missing = lost; }
      } catch (error) {
        if (req.signal.aborted) throw error;
        console.warn("Edit pass failed:", error instanceof Error ? error.message : error);
        issue = "gemini";
      }
    };

    // Pass 2: edit the whole piece.
    await improve(EDITOR_PROMPT, [], () => true);
    // Pass 3: repair what the checks find. Kept only if fewer problems are left. Skipped if there are none.
    const habits = findHabits(draft, text);
    if (habits.length || missing.length) await improve(POLISH_PROMPT, [...missing.map((m) => `- MISSING: ${m}`), ...habits], (next) => findHabits(next, text).length < habits.length);
    if (missing.length) issue = "missing";

    return new Response(withoutEmDashes(matchParagraphs(draft, text), text), { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Issue": issue } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unable to process the text." }, { status: error instanceof GeminiError ? 502 : 500 });
  }
}
