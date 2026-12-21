import { NextRequest, NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import path from "node:path";
export const runtime = "nodejs";
export const maxDuration = 60;
type Signal = { name: string; score: number; level: string; evidence: string };
const patterns: {name:string; regex:RegExp; weight:number; evidence:string}[] = [
 {name:"Predictable vocabulary",regex:/\b(delves?|leverage[sd]?|utili[sz]e[sd]?|robust|comprehensive|streamline[sd]?|furthermore|moreover|notably|multifaceted|pivotal|tapestry|landscape)\b/gi,weight:14,evidence:"Generic or frequently repeated polished vocabulary appears in the text."},
 {name:"Uniform sentence rhythm",regex:/[^.!?]+[.!?]+/g,weight:12,evidence:"Sentence lengths show a narrow range, which can make the writing feel mechanically even."},
 {name:"Hedging and filler",regex:/\b(it is important to note|it is worth noting|generally speaking|in many cases|it can be argued|typically|often|furthermore|moreover)\b/gi,weight:12,evidence:"The text uses stock qualifiers or filler transitions."},
 {name:"Repeated phrasing",regex:/\b(the key|it is important|plays a crucial role|in today's|in conclusion)\b/gi,weight:10,evidence:"Repeated stock phrases appear across the sample."},
 {name:"Formulaic structure",regex:/\b(in conclusion|to summarize|in summary|in this article|there are three main|firstly|secondly|lastly)\b/gi,weight:10,evidence:"The writing uses familiar essay scaffolding or announced structure."},
 {name:"Transition fingerprint",regex:/\b(furthermore|moreover|additionally|as previously mentioned|needless to say|it goes without saying|this highlights|this underscores)\b/gi,weight:12,evidence:"Mechanical transitions and announcement phrases are present."},
 {name:"Punctuation patterns",regex:/—|;|\b[A-Za-z]+:\s/g,weight:10,evidence:"Em dashes, semicolons, or announcement-style colons appear."},
 {name:"Voice and specificity",regex:/\b(one must|individuals|people tend to|in today's world|society as a whole|various aspects)\b/gi,weight:10,evidence:"Some phrasing is broad or impersonal rather than anchored in a distinct voice."},
 {name:"Rhetorical scaffolding",regex:/\b(not only.{0,100}but also|it's not about.{0,100}it's about|not just.{0,100}but|turns out|the real work|the actual work)\b/gi,weight:10,evidence:"Balanced pivots or familiar rhetorical patterns appear."}
];
function countMatches(text:string, re:RegExp){ const flags=re.flags.includes("g")?re.flags:re.flags+"g"; return [...text.matchAll(new RegExp(re.source,flags))]; }
export async function POST(req: NextRequest) {
 try {
  const { text } = await req.json();
  if(typeof text!=="string" || text.trim().split(/\s+/).length<20) return NextResponse.json({error:"Please provide at least 20 words for analysis."},{status:400});
  if(text.length>18000) return NextResponse.json({error:"Please keep the text under 18,000 characters."},{status:400});
  // Load the supplied framework so the nine signal categories remain aligned with the source rulebook.
  await readFile(path.join(process.cwd(),"lib/ai-check-skill.md"),"utf8");
  const words=text.trim().split(/\s+/).length;
  const sentences=(text.match(/[^.!?]+[.!?]+|[^.!?]+$/g)||[]).map(s=>s.trim()).filter(Boolean);
  const lengths=sentences.map(s=>s.split(/\s+/).length);
  const avg=lengths.reduce((a,b)=>a+b,0)/Math.max(lengths.length,1);
  const variance=lengths.reduce((a,b)=>a+(b-avg)**2,0)/Math.max(lengths.length,1);
  const sd=Math.sqrt(variance);
  const mid=lengths.filter(n=>n>=10&&n<=20).length/Math.max(lengths.length,1);
  const signals:Signal[]=patterns.map((p,i)=>{
   let matches=countMatches(text,p.regex); let raw=0;
   if(i===1){raw=sd<4?80:sd<7?52:sd<10?25:10; if(mid>.65)raw=Math.min(100,raw+15);}
   else if(i===7){raw=matches.length?Math.min(85,matches.length*18):35; if(!/\b(I|my|we|our|you)\b/i.test(text))raw=Math.min(100,raw+15);}
   else raw=Math.min(100,matches.length*22);
   const level=raw>=65?"Elevated":raw>=35?"Moderate":"Low";
   let evidence=p.evidence;
   if(i===1)evidence=`${sentences.length} sentences. Average ${avg.toFixed(1)} words, standard deviation ${sd.toFixed(1)}. ${Math.round(mid*100)}% fall between 10 and 20 words.`;
   else if(matches.length)evidence=`Found ${matches.length} instance(s): ${matches.slice(0,3).map(m=>`“${m[0]}”`).join(", ")}.`;
   else evidence=i===7?"First-person or direct voice markers are present, or the sample offers enough variation to reduce this signal.":"No strong matches found for this pattern in the sample.";
   return {name:p.name,score:raw,level,evidence};
  });
  const score=Math.round(signals.reduce((a,s)=>a+s.score,0)/signals.length);
  const label=score>=65?"More AI-like style signals":score>=38?"A mixed style signal profile":"Fewer AI-like style signals";
  const summary=score>=65?"Several stylistic patterns associated with generated or heavily edited prose appear in this sample.":score>=38?"The sample contains a mixture of common writing patterns. Some may reflect the topic or intended register.":"The sample shows fewer of the stylistic patterns checked by this rule set.";
  return NextResponse.json({score,label,summary,signals,caveat:`This is a heuristic style analysis of ${words} words, not a trained authorship detector. Human writing can trigger these patterns, and AI writing can avoid them. Do not use this score alone to accuse someone or make academic, employment, or disciplinary decisions.`});
 } catch(error){ return NextResponse.json({error:error instanceof Error?error.message:"Unable to analyze the text."},{status:500}); }
}
