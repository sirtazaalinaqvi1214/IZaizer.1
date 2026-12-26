"use client";

import { useMemo, useRef, useState } from "react";
import { ArrowRight, Check, ChevronDown, Clipboard, FileText, Gauge, Info, LoaderCircle, RefreshCw, ScanSearch, ShieldCheck, Sparkles, WandSparkles } from "lucide-react";
import { analyzeText, type Detection } from "@/lib/detect";

type Mode = "humanize" | "detect";
const examples = [
  "In today's fast-paced world, it is important to note that effective communication plays a crucial role in achieving success. Furthermore, leveraging the right strategies can help individuals streamline their workflow and deliver comprehensive results.",
  "I started using a new workflow last month. It saved me time, but the setup took longer than I expected. I kept one part and changed the rest."
];

export default function Home() {
  const [mode, setMode] = useState<Mode>("humanize");
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");
  const [tone, setTone] = useState("Natural");
  const [details, setDetails] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [detection, setDetection] = useState<Detection | null>(null);
  const count = useMemo(() => input.trim() ? input.trim().split(/\s+/).length : 0, [input]);
  const outCount = useMemo(() => output.trim() ? output.trim().split(/\s+/).length : 0, [output]);

  const request = useRef<AbortController | null>(null);

  function reset() { request.current?.abort(); request.current = null; setLoading(false); setNotice(""); setOutput(""); setDetection(null); setError(""); }
  function changeMode(next: Mode) { reset(); setMode(next); }
  async function run() {
    if (!input.trim()) { setError("Paste some text first."); return; }
    if (count < 20) { setError("Please enter at least 20 words for a useful result."); return; }
    if (input.length > 18000) { setError("Please keep the text under 18,000 characters."); return; }
    reset();
    if (mode === "detect") { setDetection(analyzeText(input)); return; }
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    let text = "";
    try {
      const response = await fetch("/api/humanize", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: input, tone, details }), signal: controller.signal });
      if (!response.ok || !response.body) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.error || "Something went wrong. Please try again.");
      }
      const issues: Record<string, string> = {
        missing: "Check this one: a number, quote or ending may differ from your draft",
        time: "Long text, so the final check was skipped",
        facts: "The final check was thrown out because it changed a fact",
        gemini: "Gemini was busy, so the final check was skipped",
      };
      setNotice(issues[response.headers.get("X-Issue") || ""] || "");
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      while (true) {
        const { done, value } = await reader.read();
        if (controller.signal.aborted) return;
        text += done ? decoder.decode() : decoder.decode(value, { stream: true });
        setOutput(done ? text.trim() : text);
        if (done) break;
      }
    } catch (e) {
      if (controller.signal.aborted) return;
      setError(text ? "The rewrite stopped before it finished. Please try again." : e instanceof Error ? e.message : "Request failed.");
    } finally {
      if (request.current === controller) { request.current = null; setLoading(false); }
    }
  }
  async function copy(text: string) { if (!text) return; await navigator.clipboard.writeText(text); }
  const activeResult = mode === "humanize" ? Boolean(output) : Boolean(detection);

  return <main className="shell">
    <header className="topbar"><a className="brand" href="#"><span className="brand-mark">i</span><span>izaizer<span className="brand-dot">.</span></span></a><nav><a href="#workspace">Workspace</a><a href="#how">How it works</a></nav><a className="top-cta" href="#workspace">Start writing <ArrowRight size={15}/></a></header>
    <section className="hero"><div className="eyebrow"><span className="pulse"/> YOUR WORDS, WITH A HUMAN TOUCH</div><h1>Write like <em>you.</em><br/>Not like a machine.</h1><p className="hero-copy">Make your writing feel natural. Then take a closer look at the patterns that can make text sound AI-generated.</p><div className="hero-pills"><span><WandSparkles size={14}/> Humanize text</span><span><ScanSearch size={14}/> Analyze writing</span><span><ShieldCheck size={14}/> Private by design</span></div></section>
    <section className="workspace" id="workspace">
      <div className="workspace-head"><div><div className="section-kicker">THE WRITING STUDIO</div><h2>What are we working on?</h2></div><div className="mode-switch"><button className={mode === "humanize" ? "selected" : ""} onClick={() => changeMode("humanize")}><Sparkles size={15}/> Humanizer</button><button className={mode === "detect" ? "selected" : ""} onClick={() => changeMode("detect")}><ScanSearch size={15}/> AI detector</button></div></div>
      <div className="editor-grid">
        <div className="panel input-panel"><div className="panel-head"><div><span className="step">01</span><strong>{mode === "humanize" ? "Your draft" : "Text to analyze"}</strong></div><button className="subtle-btn" onClick={() => {reset();setDetails("");setInput(examples[0]);}}>Try sample <ArrowRight size={13}/></button></div><textarea value={input} onChange={e => setInput(e.target.value)} placeholder="Paste your text here. Give us a paragraph, an essay, an email, or a first draft..."/><div className="panel-foot"><span><FileText size={13}/> {count} words</span><button onClick={() => {reset();setDetails("");setInput("");}}>Clear text</button></div></div>
        <div className="panel output-panel"><div className="panel-head"><div><span className="step">02</span><strong>{mode === "humanize" ? "Your humanized version" : "Analysis report"}</strong></div><span className="live-tag"><span/> LIVE WORKSPACE</span></div>
          {!activeResult && !loading && <div className="empty-state"><div className="empty-icon">{mode === "humanize" ? <WandSparkles size={23}/> : <Gauge size={23}/>}</div><strong>{mode === "humanize" ? "Your rewrite will appear here" : "Your writing report will appear here"}</strong><p>{mode === "humanize" ? "Choose a tone, add a real detail or two, and let Izaizer work through your draft." : "Run an analysis to see stylistic signals, examples, and an overall assessment."}</p></div>}
          {loading && !output && <div className="loading-state"><LoaderCircle className="spin" size={27}/><strong>Working on your rewrite...</strong><p>Three passes: notes, a fresh write-up, then a check against your draft. This can take up to a minute.</p></div>}
          {mode === "humanize" && output && <><div className="result-text">{output}</div><div className="result-meta"><span>{outCount} words{notice && ` · ${notice}`}</span><button className="copy-btn" onClick={() => copy(output)}><Clipboard size={14}/> Copy result</button></div></>}
          {mode === "detect" && detection && <div className="report"><div className="score-row"><div className="score-ring" style={{"--score": `${detection.score}%`} as React.CSSProperties}><div><b>{detection.score}</b><small>/ 100</small></div></div><div><span className="report-label">STYLE SIGNAL INDEX</span><h3>{detection.label}</h3><p>{detection.summary}</p></div></div><div className="signal-list">{detection.signals.map((s) => <div className="signal" key={s.name}><div className="signal-top"><strong>{s.name}</strong><span>{s.level}</span></div><div className="bar"><i style={{width: `${s.score}%`}}/></div><p>{s.evidence}</p></div>)}</div><div className="caveat"><Info size={15}/><p>{detection.caveat}</p></div><button className="copy-btn report-copy" onClick={() => copy([`Style signal index: ${detection.score}/100`,detection.label,detection.summary,...detection.signals.map(s=>`${s.name}: ${s.level} — ${s.evidence}`),detection.caveat].join("\n\n"))}><Clipboard size={14}/> Copy report</button></div>}
        </div>
      </div>
      {mode === "humanize" && <div className="controls"><div className="control"><label htmlFor="tone">VOICE & TONE</label><div className="select-wrap"><select id="tone" value={tone} onChange={e=>setTone(e.target.value)}>{["Natural","Professional","Academic","Conversational","Confident","Warm","Concise"].map(x=><option key={x}>{x}</option>)}</select><ChevronDown size={15}/></div></div><div className="control-note"><Info size={15}/><span>We preserve your meaning and key details. Always review the final wording.</span></div></div>}
      {mode === "humanize" && <div className="details"><label htmlFor="details">YOUR REAL DETAILS (OPTIONAL)</label><textarea id="details" rows={3} maxLength={2000} value={details} onChange={e=>setDetails(e.target.value)} placeholder="What do you know that a generic version would miss? A moment that got you started, a project, a name, a number, an opinion."/><p>Only add things that are true. Izaizer uses them in the rewrite and never makes up its own.</p></div>}
      {error && <div className="error"><Info size={15}/>{error}</div>}
      <button className="run-btn" onClick={run} disabled={loading}>{loading ? <><LoaderCircle className="spin" size={17}/> Processing</> : mode === "humanize" ? <><Sparkles size={17}/> Humanize my text <ArrowRight size={16}/></> : <><ScanSearch size={17}/> Analyze my text <ArrowRight size={16}/></>}</button>
      <p className="privacy-note"><ShieldCheck size={13}/> Your text is processed to generate this result. It is not stored by this app.</p>
    </section>
    <section className="how" id="how"><div className="section-kicker">A BETTER WRITING WORKFLOW</div><h2>Clarity in. Confidence out.</h2><div className="how-grid"><article><span>01</span><WandSparkles size={20}/><h3>Humanize</h3><p>Adjust rhythm, word choice, and structure while keeping the point you wanted to make.</p></article><article><span>02</span><ScanSearch size={20}/><h3>Analyze</h3><p>Review nine groups of stylistic signals and see the specific patterns behind each finding.</p></article><article><span>03</span><RefreshCw size={20}/><h3>Refine</h3><p>Use the feedback as an editing guide. Your judgement and context still matter most.</p></article></div></section>
    <footer><a className="brand" href="#"><span className="brand-mark">i</span><span>izaizer<span className="brand-dot">.</span></span></a><span>Made for clearer, more personal writing.</span><span>© {new Date().getFullYear()} Izaizer</span></footer>
  </main>;
}
