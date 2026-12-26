// Finds writing habits the model tends to leave behind, so the last pass gets exact sentences to fix.
const HABITS: { problem: string; regex: RegExp }[] = [
  { problem: "em dash", regex: /—/ },
  { problem: "says what something is not before saying what it is", regex: /\b(?:not|isn't|aren't|wasn't|weren't|doesn't|don't)\s+(?:just|only|merely|simply)\b|\b(?:it's|is|isn't|it is) (?:not )?about\b.{1,80}\bit's about\b|\b(?:isn't|is not)\b[^.!?]{1,80}[,;—]\s*(?:it's|it is)\b/i },
  { problem: "stock AI vocabulary", regex: /\b(?:delv(?:e|es|ing)|leverag(?:e|es|ing)|pivotal|testament|tapestry|robust|seamless(?:ly)?|multifaceted|underscor(?:e|es|ing)|showcas(?:e|es|ing)|foster(?:s|ing)?|crucial|vibrant|meticulous(?:ly)?|firsthand|ever-evolving|fast-paced|game-changer)\b/i },
  { problem: "stiff connector or recap", regex: /\b(?:furthermore|moreover|additionally|ultimately|in conclusion|in summary|overall,|that said,|it is (?:important|worth) (?:to note|noting))/i },
  { problem: "announces a point before making it", regex: /\b(?:the (?:true|real) (?:test|question|challenge|issue|work)|what (?:really|truly) matters|at the end of the day|turns out)\b/i },
  { problem: "analysis tacked on with an -ing verb", regex: /,\s*(?:highlighting|underscoring|emphasizing|reflecting|ensuring|showcasing|symbolizing|demonstrating)\b/i },
];

const quotes = (text: string) => text.match(/"[^"]+"|“[^”]+”/g) ?? [];

export function findHabits(draft: string, source: string): string[] {
  // Direct quotations belong to someone else, so they are not flagged.
  let checked = draft;
  for (const quote of quotes(source)) checked = checked.split(quote.slice(1, -1)).join("");
  const hits: string[] = [];
  for (const sentence of checked.match(/[^.!?\n]+[.!?]*/g) ?? []) {
    const problems = HABITS.filter((h) => h.regex.test(sentence)).map((h) => h.problem);
    if (problems.length) hits.push(`- "${sentence.trim()}" (${problems.join("; ")})`);
  }
  return hits.slice(0, 40);
}

// Last safety net: turns any em dash the model still writes into a comma, as the text streams.
export async function* withoutEmDashes(chunks: AsyncIterable<string>, source: string) {
  // A quotation containing one must stay exact, so leave such text alone.
  const keep = quotes(source).some((quote) => quote.includes("—"));
  let held = "";
  for await (const chunk of chunks) {
    if (keep) { yield chunk; continue; }
    const text = held + chunk;
    // Hold back a trailing dash or space until the next chunk shows what follows it.
    const tail = text.match(/[ —]+$/)?.[0] ?? "";
    held = tail;
    const ready = text.slice(0, text.length - tail.length).replace(/ *—+ */g, ", ");
    if (ready) yield ready;
  }
  const rest = held.replace(/[ —]+/g, "");
  if (rest) yield rest;
}
