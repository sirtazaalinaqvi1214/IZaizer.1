import { NextRequest, NextResponse } from "next/server";
import { analyzeText } from "@/lib/detect";
export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const { text } = await req.json();
    if (typeof text !== "string" || text.trim().split(/\s+/).length < 20) return NextResponse.json({ error: "Please provide at least 20 words for analysis." }, { status: 400 });
    if (text.length > 18000) return NextResponse.json({ error: "Please keep the text under 18,000 characters." }, { status: 400 });
    return NextResponse.json(analyzeText(text));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unable to analyze the text." }, { status: 500 });
  }
}
