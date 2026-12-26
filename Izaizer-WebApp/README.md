# Izaizer

Izaizer is a web application with two writing tools: Humanizer and AI Text Analysis. It is built with Next.js and is deployable as a single project on Vercel.

## Features
- Rewrite text in three passes (notes, a fresh write-up, a check against the draft) with a tone control, using the guidance in `lib/humanize-skill.md` and `lib/humanize-prompt.ts`. `lib/polish.ts` finds leftover habits for the last pass to fix.
- Analyze stylistic signals across nine categories using the supplied AI-check framework in `lib/ai-check-skill.md`.
- Responsive interface, copy actions, sample text, word count, and clear analysis caveats.
- Gemini API key stays server-side.

## Run locally
1. Install Node.js 18.17+ (Node 20 recommended).
2. Run `npm install`.
3. Copy `.env.example` to `.env.local` and add your Gemini API key.
4. Run `npm run dev`, then open http://localhost:3000.

## Deploy to Vercel
Import this repository as one Next.js project. Leave Root Directory as `./`, Framework Preset as Next.js, Build Command as `next build` (or default), and Output Directory blank/default. Add `GEMINI_API_KEY` and optionally `GEMINI_MODEL` in Project Settings → Environment Variables, then redeploy.

## API
- `POST /api/humanize` with `{ text, tone, details? }`. `details` holds true facts from the author. Returns the finished rewrite as plain text; errors are JSON.
- `POST /api/detect` with `{ text }`

## Important limitation
AI-text detection is inherently uncertain. The analysis reports stylistic signals, not proof of authorship. Humanizer output is a model-generated rewrite and should be reviewed for factual accuracy and personal voice.

## Source and license
The humanization and analysis rulebooks in `lib/` are included from the supplied `humanize-main` project. That upstream project is MIT-licensed; see `LICENSE`. Izaizer's web application code is a separate implementation.
