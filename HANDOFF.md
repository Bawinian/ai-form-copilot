# FormBuddy (AI Form-Filler & Application Co-Pilot) — Project Handoff & Roadmap

> **Purpose:** Complete context for continuing development in Antigravity Remote Mode. Covers product vision, UX philosophy, architecture, what is already built, and the exact next steps.

---

## 1. Product Vision & Target Audience
- **Who it's for:** Complete beginners, people with ADHD, executive function challenges, and physical disabilities who feel overwhelmed by repetitive web applications (scholarships, jobs, grants, university admissions).
- **Core Rule — Zero Jargon, Calm UX:**
  - Never expose developer terms (`WebView`, `DOM`, `Vault`, `Layer 1`, `{{TOKENS}}`, latency stats) in the user-facing UI.
  - The app must feel as simple and inviting as **ChatGPT Mobile**: open straight to a calm chat box (*"What are we applying for today?"*) on a warm off-white desk canvas (`#F4F2EE`) with soft indigo (`#4F46E5`), emerald (`#10B981`), and amber (`#F59E0B`) accents.
- **Signature UX Pattern — The "Floating Subject Card":**
  - Opened links/forms **must NOT** take over 100% edge-to-edge of the screen like a separate browser trap.
  - Instead, the webpage sits inside an **inset, rounded (`22px`), softly shadowed workspace card** with generous horizontal & vertical margins so the warm `#F4F2EE` desk canvas is visible on all four sides — making the form feel like a shared document on a desk that you and FormBuddy are working on together.
  - While filling, the FormBuddy prompt dock sits **below** the card (both the field being filled and the helper stay visible together).
  - Returning to Chat (`← Chat`) **keeps the card mounted** (never clears filled fields) and docks it as a compact live mini-card at the top of the chat thread.

---

## 2. Architecture & Privacy Guardrails
- **Stack:** React 19 + Vite 6 + TypeScript + Capacitor 7 (`@capacitor/android`) + `@google/genai` (v2.32.0), managed with **`pnpm`** (always use `pnpm`, never `npm`).
- **Two-Layer Triage Engine:**
  - **Layer 1 (`src/services/layer1Matcher.ts`):** Local `$0` / 0-token deterministic regex matcher for standard fields (`FIRST_NAME`, `LAST_NAME`, `EMAIL`, `PHONE`, `UNIVERSITY`, `MAJOR`, `GPA`, `GRADUATION_YEAR`, `LINKEDIN_URL`, etc.).
  - **Layer 2 (`src/services/geminiCopilot.ts`):** Stateless `@google/genai` (`client.interactions.create`, `store: false`, structured JSON schema) using `gemini-3.8-flash` / `gemini-3.5-flash-lite` for open-ended essays and complex field mapping.
- **Hybrid Chat Router (`src/services/chatRouter.ts`):**
  - **Lane 1 (`$0` / instant):** Local URL detection opens a Subject Card immediately.
  - **Lane 2 (`gemini-3.5-flash-lite`, stateless):** Warm, concise 1–2 sentence replies using only the last 4 messages + field *names* (no raw PII values). Extracts multi-fact updates (`"my gpa is 4.2 and my reference is Dr. Lin"`) into `save_to_info`, returns 1–3 quick-tap chips, and can open the active card (`open_active_card: true`).
  - **Offline / No-Key Fallback:** Gracefully parses `"my X is Y"` updates and responds warmly even without an API key.
- **Zero-Exposure Privacy (`src/services/tokenizer.ts`):**
  - Raw personal data stays strictly on-device. Cloud AI only receives scraped field labels and `{{TOKEN}}` placeholder names, then values are hydrated locally.
  - **Manual Submit Only:** Automated form submissions are strictly disabled. Visual safety highlights: **Green (`#10B981`)** = verified saved info, **Amber (`#F59E0B`)** = AI draft to double-check.
- **Monetization / Key Model:**
  - **Built-in Subscriber AI + Optional BYOK Override:** Subscribers get built-in AI out of the box (currently wired to `VITE_GEMINI_API_KEY` in `.env` for local dev), while power users can optionally paste their own key in **AI & Privacy** (`getEffectiveApiKey()`).
  - **CRITICAL Security TODO Before Play Store:** Move the shared subscriber key behind a tiny serverless proxy (Cloudflare Worker / Firebase Function) with subscription auth — never ship a raw `VITE_GEMINI_API_KEY` inside a public APK.

---

## 3. What Is Already Built & Verified
- [x] React + Vite + TypeScript + Capacitor 7 project scaffolded with `pnpm` (`tsc --noEmit` passes with 0 errors).
- [x] GitHub Actions Debug APK workflow (`.github/workflows/build.yml`).
- [x] **ChatGPT-Simple Multi-Chat System** (`src/services/threads.ts`, `src/components/ChatHome.tsx`, `src/App.tsx`):
  - Multiple persisted chat threads in `localStorage` with `+ New Chat`, auto-titling, per-chat form progress, and delete.
  - Pre-seeded **Future Innovators Fellowship** demo chat for 1-tap testing.
- [x] **Floating Subject Card Workspace** (`src/components/SubjectCardWorkspace.tsx`, `src/components/DemoPortal.tsx`, `src/engine/domBridge.ts`):
  - Inset rounded card with margins, expand/shrink toggle, modern framework DOM value dispatch, green/amber highlights, one-question-at-a-time guided buddy dock, Calm Final Check screen, and **live vault sync** (updating GPA in chat immediately updates the open form card).
  - Preserves all filled fields when switching back to Chat or switching threads.
- [x] **Zero-Jargon My Info & AI/Privacy Settings** (`src/components/MyInfoView.tsx`, `src/components/SettingsView.tsx`, `src/services/vault.ts`).

---

## 4. Next Steps (Phase 2 Roadmap)
1. **Real Live WebView Integration (Android Capacitor):**
   - Replace the sandbox `DemoPortal` inside `SubjectCardWorkspace` with a real inset Android WebView / In-App Browser bridge that injects `scrapeFormFields` & `buildWebViewInjectionScript()` via `evaluateJavascript()` on real scholarship/job URLs (while keeping the Demo Portal available for testing).
2. **Android Share Sheet Intake (`ACTION_SEND`):**
   - Configure `AndroidManifest.xml` intent filters for `text/plain` (shared links/text) and `image/*` (shared screenshots/flyers) to launch straight into a new FormBuddy chat thread.
3. **On-Device Encrypted Storage (Android Keystore + SQLCipher):**
   - Swap the `localStorage` backend in `src/services/vault.ts` to encrypted native storage while keeping the exact same TypeScript interface.
4. **On-Device Screenshot-to-Action (0 Vision Tokens):**
   - Integrate Google ML Kit Text & Barcode scanning on Android so shared flyer/screenshot images extract URLs, emails, and deadlines on-device.
5. **Client-Side File Auto-Compressor:**
   - Add client-side image/PDF downsampling (< 500 KB) for portal upload fields.
6. **Serverless AI Proxy for Subscribers:**
   - Deploy a lightweight proxy endpoint for the shared subscriber DeepSeek key so no master API key is bundled in the public APK (and rotate dev API keys before shipping).
7. **Android Port Reminder (Remove Dev-Only Proxies):**
   - Remove the dev-only `/api/form-proxy` and `/api/asset-proxy` middlewares from `vite.config.ts` once forms load inside native Capacitor Android `WebView` (real origin loads 100% of external CSS/fonts natively and supports native pinch-to-zoom + optional zero-DOM native badge overlay).
8. **Build & Sideload First Android APK:**
   - Verify `.github/workflows/build.yml` produces `app-debug.apk` cleanly on GitHub Actions and test on a physical Android device.

---

## 5. Quick Dev Commands
```bash
pnpm install
pnpm dev          # Local dev server on http://localhost:5173
pnpm build        # Typecheck + production bundle
pnpm cap:sync     # Build + sync Capacitor Android project
```
Copy `.env.example` to `.env` and set `VITE_DEEPSEEK_API_KEY` (or paste a key in **☰ → AI & Privacy**).
