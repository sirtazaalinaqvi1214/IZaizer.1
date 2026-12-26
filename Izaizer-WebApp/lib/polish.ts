// Finds writing habits the model tends to leave behind, so the last pass gets exact sentences to fix.
// Most checks look at how a sentence is built, not at its topic, so they work on any kind of text.
const HABITS: { problem: string; regex: RegExp }[] = [
  { problem: "em dash", regex: /—/ },
  { problem: "says what something is not before saying what it is", regex: /\b(?:not|isn't|aren't|wasn't|weren't|doesn't|don't)\s+(?:just|only|merely|simply)\b|\b(?:it's|is|isn't|it is) (?:not )?about\b.{1,80}\bit's about\b|\b(?:isn't|is not)\b[^.!?]{1,80}[,;—]\s*(?:it's|it is)\b/i },
  { problem: "stock AI vocabulary", regex: /\b(?:delv(?:e|es|ing)|leverag(?:e|es|ing)|pivotal|testament|tapestry|robust|seamless(?:ly)?|multifaceted|underscor(?:e|es|ing)|showcas(?:e|es|ing)|foster(?:s|ing)?|crucial|vibrant|meticulous(?:ly)?|firsthand|ever-evolving|fast-paced|game-changer)\b/i },
  { problem: "stiff connector or recap", regex: /\b(?:furthermore|moreover|additionally|ultimately|in conclusion|in summary|overall,|that said,|it is (?:important|worth) (?:to note|noting))/i },
  { problem: "announces a point before making it", regex: /\b(?:the (?:true|real) (?:test|question|challenge|issue|work)|what (?:really|truly) matters|at the end of the day|turns out)\b/i },
  { problem: "comment tacked on with an -ing verb", regex: /,\s+(?:thereby |thus )?(?!including|during|according|regarding|concerning|depending|starting|beginning|morning|evening|nothing|something|anything|everything|being)[a-z]{2,}ing\b/ },
  { problem: "empty praise or hype", regex: /\b(?:exciting|remarkable|unprecedented|incredible|transformative|cutting-edge|endless|countless|powerful|profound|dizzying)\b/i },
  { problem: "list of three or more in a row; keep only if each item matters, and break up the even rhythm", regex: /[\p{L}'-]+(?: [\p{L}'-]+){0,3}, [\p{L}'-]+(?: [\p{L}'-]+){0,3},? (?:and|or) [\p{L}'-]+/u },
];
const CLOSER = /\b(?:rather than|instead of|must|should|need to|needs to|challenge|ensur(?:e|es|ing)|thrive|future|matters?|win out)\b/i;

const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
const RUN = 6;

const quotes = (text: string) => text.match(/"[^"]+"|“[^”]+”/g) ?? [];

export function findHabits(draft: string, source: string): string[] {
  // Direct quotations belong to someone else, so they are not flagged.
  let checked = draft;
  for (const quote of quotes(source)) checked = checked.split(quote.slice(1, -1)).join("");
  const sentences = (checked.match(/(?:[^.!?\n]|[.!?](?=\S))+[.!?]*/g) ?? []).map((x) => x.trim()).filter((x) => words(x).length > 1);
  const original = ` ${words(source).join(" ")} `;
  const hits: string[] = [];
  sentences.forEach((sentence, i) => {
    const problems = HABITS.filter((h) => h.regex.test(sentence)).map((h) => h.problem);
    const w = words(sentence);
    if (w.some((_, j) => j + RUN <= w.length && original.includes(` ${w.slice(j, j + RUN).join(" ")} `))) problems.push("still in the source's wording; say it a different way unless it is a name, title or fixed term");
    if (i > 0 && w[0] === words(sentences[i - 1])[0]) problems.push("opens with the same word as the sentence before");
    if (i === sentences.length - 1 && sentences.length > 2 && CLOSER.test(sentence)) problems.push("ends the piece on a general lesson");
    if (problems.length) hits.push(`- "${sentence}" (${problems.join("; ")})`);
  });
  const lengths = sentences.map((x) => words(x).length);
  if (lengths.length > 3 && Math.max(...lengths) - Math.min(...lengths) < 12) hits.unshift(`- WHOLE PIECE: the sentences are all about the same length (${lengths.slice(0, 20).join(", ")} words). Split one and join two others.`);
  return hits.slice(0, 40);
}

// Last safety net: turns any em dash the model still writes into a comma.
export function withoutEmDashes(text: string, source: string) {
  // A quotation containing one must stay exact, so leave such text alone.
  if (quotes(source).some((quote) => quote.includes("—"))) return text;
  return text.replace(/ *—+ */g, ", ");
}

const plain = (text: string) => text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").toLowerCase();
const numbers = (text: string) => (text.match(/\d[\d,.]*\d/g) ?? []).map((n) => n.replace(/,/g, ""));

// The model likes to split one paragraph into several. If the source is a single block, the result is too.
export function matchParagraphs(text: string, source: string) {
  return /\n/.test(source.trim()) ? text : text.replace(/\s*\n\s*/g, " ");
}

// Lists what a rewrite lost: quotations, numbers, a proper ending, or most of its length. Empty means it is safe.
export function findMissing(result: string, source: string): string[] {
  const missing: string[] = [];
  if (words(result).length < words(source).length * 0.5) missing.push("most of the content; the text is far too short");
  // A reply that stops mid-sentence is not finished.
  const ended = /[.!?…。؟۔]['"”’)\]]*\s*$/;
  if (ended.test(source) && !ended.test(result)) missing.push("a finished last sentence");
  const text = plain(result);
  // Ignore final punctuation, which can move when a quotation sits elsewhere in a sentence.
  // Short quoted words are often scare quotes, so only real quotations are checked.
  for (const q of quotes(source)) if (words(q).length > 3 && !text.includes(plain(q.slice(1, -1)).replace(/[.,!?]+$/, ""))) missing.push(`the exact quotation ${q}`);
  const kept = new Set(numbers(result));
  for (const n of new Set(numbers(source))) if (!kept.has(n)) missing.push(`the number ${n}`);
  return missing;
}
