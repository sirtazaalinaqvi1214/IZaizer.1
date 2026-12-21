import { NextRequest, NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import path from "node:path";
export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const { text, tone = "Natural", strength = "Balanced" } = await req.json();
    if (typeof text !== "string" || text.trim().split(/\s+/).length < 20) return NextResponse.json({ error: "Please provide at least 20 words." }, { status: 400 });
    if (text.length > 18000) return NextResponse.json({ error: "Please keep the text under 18,000 characters." }, { status: 400 });
    const key = process.env.GEMINI_API_KEY;
    if (!key) return NextResponse.json({ error: "The app is not connected to Gemini yet. Add GEMINI_API_KEY in your Vercel environment variables." }, { status: 503 });
    const skill = await readFile(path.join(process.cwd(), "lib/humanize-skill.md"), "utf8");
    const research = await readFile(path.join(process.cwd(), "lib/research.md"), "utf8");
    const prompt = `You are the Izaizer writing assistant. Follow the supplied humanization framework as editing guidance, but preserve factual meaning, names, numbers, citations, and the author's intent. Do not invent personal experiences or evidence. Do not promise to bypass or defeat AI detectors. Return only the rewritten text, without a preamble. Tone: ${tone}. Rewrite strength: ${strength}. For Light, preserve sentence structure where possible. For Balanced, improve rhythm and wording while preserving the author's voice. For Strong, allow more substantial restructuring without changing claims.

HUMANIZATION FRAMEWORK:
${skill}

RESEARCH BACKGROUND:
${research}

TEXT TO EDIT:
${text}`;
    const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.75, maxOutputTokens: 8192 } }), signal: AbortSignal.timeout(55000) });
    const data = await response.json();
    if (!response.ok) return NextResponse.json({ error: data?.error?.message || "Gemini request failed. Check your API key and model setting." }, { status: 502 });
    const result = data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || "").join("\n").trim();
    if (!result) return NextResponse.json({ error: "The model returned an empty response. Please try again." }, { status: 502 });
    return NextResponse.json({ text: result });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unable to process the text." }, { status: 500 });
  }
}
