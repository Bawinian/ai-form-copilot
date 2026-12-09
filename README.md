# FormBuddy — Calm, Privacy-First Scholarship & Job Application Co-Pilot

FormBuddy helps students breeze through scholarships, internships, university portals, and long Q&A forms without anxiety, developer jargon, or handing personal info over to the cloud.

- **Zero Auto-Submit:** FormBuddy highlights saved facts in **emerald**, AI drafts in **amber**, and file uploads in **sky blue** — you stay 100% in control and click Submit yourself.
- **100% On-Device Privacy:** Personal details stay on your device (never pre-seeded with fake data, zero-exposure tokenized AI, on-device PII guardrails, and AES-GCM encrypted local backup sync between Web, Android, and Chrome).
- **Student-First Simplifiers:** Built-in 45+ plain-English **ELI5 Translator** for intimidating terms (FERPA Waivers, First-Gen, FAFSA/SAI, Visa Sponsorship, Unofficial Transcripts, EEO), live word-count **Essay Studio** (jot messy bullet points → polish into a natural draft), conditional field detection, and a **Calm Final Check** before submitting.
- **Works Everywhere:**
  1. **Responsive Web & Android App** (`src/`) — Mobile-friendly 2-pane switcher + Desktop Side-by-Side Split-Screen (`>= 900px`) + **Q&A Copy-Pack** for locked portals/PDFs.
  2. **Companion Chrome Side Panel Extension (Manifest V3)** (`extension/`) — Runs directly inside real Chrome tabs (Google Forms, Workday, Greenhouse, university SSO portals) with minimal `activeTab` permissions.

---

## Instant Reddit-Ready Test Links (After Deploying)

This repo includes a GitHub Pages workflow (`.github/workflows/deploy-web.yml`) and path-agnostic static build (`base: './'`) so you can publish a live HTTPS link for free on **GitHub Pages**, **Vercel**, or **Netlify**:

| What to Share | URL Path | Best For |
| :--- | :--- | :--- |
| **30-Second Scholarship Demo** | `/?demo=scholarship` | Dropping directly in Reddit posts (`r/scholarships`, `r/college`, `r/ADHD`) — lands straight in the interactive scholarship workspace with 1-tap Sample Student auto-fill, FERPA ELI5, conditional first-gen reveal, transcript upload check & essay studio! |
| **Internship Quick-Apply Demo** | `/?demo=internship` | Sharing on `r/csMajors` / `r/internships` — includes Work Authorization ELI5, Resume Upload check & Q&A drafting. |
| **Standalone Practice Portal** | `/demo-scholarship.html` | Letting **Chrome Extension** testers try real-tab injection on Google-Forms-style ARIA radios, conditional fields, file uploads, and a `contenteditable` rich-text essay box even if they don't have a real scholarship open. |

### Enable Free GitHub Pages Hosting (1 Minute)
1. Push `main` to GitHub.
2. Go to **Repository Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Your live demo goes up at `https://<your-username>.github.io/<repo-name>/?demo=scholarship` and `.../demo-scholarship.html`, and the workflow also packages `formbuddy-chrome-extension` as a downloadable CI artifact!

---

## Using the Chrome Side Panel Extension (3-Step Student Guide)

1. **Build the extension locally:**
   ```bash
   pnpm install
   pnpm build:extension
   ```
   This outputs a clean, ready-to-load Manifest V3 package to `dist-extension/`.
2. **Load into Chrome (for testing / beta testers):**
   - Open `chrome://extensions`
   - Toggle **Developer mode** on (top-right)
   - Click **Load unpacked** and select `dist-extension/`
   - Click the puzzle icon (🧩) top-right in Chrome and **Pin (📌) FormBuddy**.
3. **Test immediately:** Open `/demo-scholarship.html` (or any Google Form / scholarship / job page) and click the **FormBuddy** toolbar icon!

---

## Development & Verification Commands

```bash
pnpm install             # Install dependencies
pnpm dev                 # Local dev server (http://localhost:5173)
pnpm build               # Typecheck + production web bundle (dist/)
pnpm build:extension     # Build Manifest V3 Chrome Side Panel Extension (dist-extension/)
pnpm test                # Run core safety, privacy, ELI5, essay & extension verification tests
pnpm cap:sync            # Sync web build into Capacitor Android project
```

*(Optional)* Copy `.env.example` to `.env` and add `VITE_DEEPSEEK_API_KEY` for live cloud AI drafting — **FormBuddy also includes a full on-device smart drafting & ELI5 fallback so demos work immediately with zero API key.**
