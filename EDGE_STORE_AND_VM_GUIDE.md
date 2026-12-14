# RapidFill — Microsoft Edge Add-ons & Remote Google VM Guide

Everything you need to **publish RapidFill to the Microsoft Edge Add-ons Store (\$0 free)**, **continue working remotely on a Google VM**, or **set up your sister's phone** — all self-contained right here in GitHub.

---

## Part 1: Publish to Microsoft Edge Add-ons Store (\$0 Free, 5 Minutes)

All required files are already built and committed in this repo:

| Store Field | File in This Repo | Exact Size |
|---|---|---|
| **Extension ZIP Package** | `public/rapidfill-extension-v1.0.0.zip` | POSIX `/` paths, 0 secret leaks |
| **Store Logo** | `store-assets/edge-logo-300x300.png` | `300 × 300` PNG |
| **Small Promo Tile** | `store-assets/edge-promo-440x280.png` | `440 × 280` PNG |
| **Screenshot 1 (Laser Fill + Split Pane)** | `store-assets/screenshot-1-laser-fill-1280x800.png` | `1280 × 800` PNG |
| **Screenshot 2 (Chat + Continue Strip)** | `store-assets/screenshot-2-chat-and-continue-1280x800.png` | `1280 × 800` PNG |
| **Screenshot 3 (Extension + Mobile)** | `store-assets/screenshot-3-extension-and-mobile-1280x800.png` | `1280 × 800` PNG |

### Step-by-Step in Microsoft Partner Center
1. **Sign In (\$0 Free):** Go to https://partner.microsoft.com/en-us/dashboard/microsoftedge/overview and sign in with any personal Microsoft account (Microsoft Edge Add-ons has **no registration fee**).
2. **Create New Extension → Packages:**
   - Click **Upload package** and select `public/rapidfill-extension-v1.0.0.zip`.
   - Wait ~10 seconds for validation (`manifest_version: 3`, icons & CSP verified).
3. **Properties:**
   - **Category:** `Productivity`
   - **Privacy Policy URL:** `https://rapidfill.pages.dev/privacy`
   - **Website URL:** `https://rapidfill.pages.dev`
   - **Support Contact:** Your email address
4. **Store Listings (English):**
   - **Extension Name:** `RapidFill — AI Scholarship & Form Co-Pilot`
   - **Short Description (≤ 132 chars):**
     ```text
     Calm, privacy-first AI side panel for scholarships, jobs & forms. Purple laser auto-fill, zero auto-submit & PIN-encrypted sync.
     ```
   - **Full Description:** Copy from `STORE_LISTING.md` (Section 1).
   - **Logo:** Upload `store-assets/edge-logo-300x300.png`.
   - **Screenshots:** Upload all 3 files from `store-assets/screenshot-*.png`.
   - **Small Promo Tile:** Upload `store-assets/edge-promo-440x280.png`.
5. **Notes for Certification (Paste This So Reviewers Approve Fast!):**
   ```text
   How to test RapidFill in 30 seconds:
   1. Open our public test form: https://getbootstrap.com/docs/5.3/examples/checkout/ (or https://httpbin.org/forms/post).
   2. Click the RapidFill toolbar icon (or the floating "Open RapidFill" pill at bottom-right) to open the Side Panel.
   3. Click "Laser Fill Form" — RapidFill fills matched fields from local demo/vault data using the purple laser animation and NEVER auto-submits.
   4. Click "← Chat" at top-left to test pasting links, uploading screenshots (100% on-device preview & QR detection), or switching profiles.
   5. Privacy note: No personal values are ever sent to AI — only placeholder key names ({{UNIVERSITY}}, {{EMAIL}}). Cloud Sync is optional and AES-256-GCM encrypted in the browser before upload.
   6. Mobile fallback: If chrome.sidePanel is unavailable (e.g., Edge Mobile Android), clicking the extension opens extension/sidepanel.html?targetTabId=<tabId> and shows a 1-tap "Form Tab" return pill.
   ```
6. **Permission Justifications:** Copy directly from `STORE_LISTING.md` (Section 2).
7. Click **Publish**! Reviews typically complete in **2–5 business days**. Once approved, copy your public **Edge Add-ons URL** and **Extension ID** (the 32-letter ID at the end of the URL).

---

## Part 2: Continuing Remotely on a Google VM (Linux / Cloud Shell / Compute Engine)

Every build script in this repo is now **100% cross-platform** (works identically on Linux VMs and Windows — zero PowerShell dependency!).

### First-Time Clone on Your Google VM
```bash
git clone https://github.com/Bawinian/ai-form-copilot.git
cd ai-form-copilot
corepack enable && corepack prepare pnpm@latest --activate
pnpm install --prefer-offline
```

### Pull Latest Updates Later
```bash
cd ai-form-copilot
git pull origin main
pnpm install --prefer-offline
```

### Rebuild Everything & Repack POSIX Extension ZIP (1 Command!)
```bash
pnpm exec tsc --noEmit
pnpm pack:ext    # Builds dist-extension/, audits 0 secret leaks, writes public/rapidfill-extension-v1.0.0.zip
pnpm build       # Builds web app into dist/ (automatically copies public/rapidfill-extension-v1.0.0.zip into dist/)
```

### Deploy Live to Cloudflare Pages (`https://rapidfill.pages.dev`) from Your VM
```bash
# Login once on the VM (opens browser OAuth URL you can paste on your phone/laptop):
npx wrangler login

# Deploy dist/ + functions/ live:
npx wrangler pages deploy dist --project-name rapidfill --branch main --commit-dirty=true
```
- **Cloudflare Infrastructure Already Configured (No Re-Setup Needed!):**
  - **Pages Project:** `rapidfill` (`https://rapidfill.pages.dev`)
  - **KV Namespace Binding:** `VAULT_SYNC_KV` (`af298c3b9bdb42a3aa208e7e77b0acab` — configured in `wrangler.toml`)
  - **Encrypted Production Secret:** `DEEPSEEK_API_KEY` (already uploaded to Cloudflare Pages; never store secrets in git!)
- **Only if running `pnpm dev` locally on the VM:** Create a local `.env` (gitignored) with `VITE_DEEPSEEK_API_KEY=your_key_here`.

---

## Part 3: How Your Sister Can Use RapidFill on Her Phone

### Option 1 — Instant 5-Second Phone App (Best for BOTH Android & iPhone Today!)
1. Send her **`https://rapidfill.pages.dev/app`**.
2. In **Chrome (Android)** or **Safari (iPhone)**, tap **Menu / Share → Add to Home Screen**.
3. She gets the full RapidFill app icon with Chat, `"Continue with …"` multi-application strip, 10%-shrink Owl Helper, floating purple Owl chip, and keyboard-docked Owl AI chat — **zero extensions or special browsers needed**.
4. To move her info between laptop and phone: tap **My Info → Sync Across Devices**, generate a Sync Code + Master PIN on one device, and enter them on the other (AES-256-GCM encrypted in the browser!).

### Option 2 — Extension on Android (For Strict Portals That Block In-App Previews)
- **Do NOT install Kiwi Browser** — Kiwi was discontinued and archived in early 2025 (no security updates, pulled from Play Store, and never supported Microsoft Edge Add-ons).
- **Use Microsoft Edge for Android** (free from Google Play Store):
  1. Once your extension is approved on Microsoft Edge Add-ons, open **Edge on Android**.
  2. Go to **Menu → Extensions**, OR open `edge://extensions/?id=<YOUR_32_LETTER_EDGE_EXTENSION_ID>` in the address bar and tap **Add**.
  3. On any scholarship page, tap the floating **`Open RapidFill`** pill (or the Edge extensions menu) — RapidFill automatically detects Edge Mobile, opens in **Mobile Tab Fallback Mode** (`?targetTabId=...`), fills the scholarship tab with **`⚡ Laser Fill`**, and gives her a 1-tap **`Form Tab`** button to jump straight back and click Submit!
