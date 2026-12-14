# RapidFill — Chrome Web Store & Microsoft Edge Add-ons Submission Kit

Ready-to-paste submission package for `public/rapidfill-extension-v1.0.0.zip`.

---

## 1. Store Listing Copy

- **Extension Name:** `RapidFill — AI Scholarship & Form Co-Pilot`
- **Short Summary (≤ 132 chars):**
  `Calm, privacy-first AI side panel for scholarships, jobs & forms. Purple laser auto-fill, zero auto-submit & PIN-encrypted sync.`
- **Category:** `Productivity`
- **Language:** `English`
- **Homepage / Website URL:** `https://rapidfill.pages.dev`
- **Privacy Policy URL:** `https://rapidfill.pages.dev/privacy`

### Detailed Store Description
> Stop re-typing your life story 30 times across scholarship portals, university admissions, and job applications.
>
> **RapidFill** is a calm, privacy-first AI Side Panel co-pilot designed for students and job seekers:
>
> - **⚡ Purple Laser Auto-Fill:** Save your personal & academic details once on your device and watch RapidFill's living purple laser fill matched inputs box-by-box — skipping right to what's still empty.
> - **🔒 Local-First & Ultra-Secure Inputs:** Your details live locally on your device by default. Sensitive items (IDs, cards, passcodes) are automatically grouped, masked, and locked on-device. When AI helps match a tricky box, it sees only placeholder key names (`{{UNIVERSITY}}`), never your raw values.
> - **☁️ Optional Zero-Knowledge Sync:** Move all your profiles between your phone, laptop, and browser extension using a private Sync Code + Master PIN (AES-256-GCM encrypted in your browser before upload).
> - **✋ Zero Auto-Submit:** RapidFill spotlights the final Submit button so you always review and click Submit yourself.
> - **🎯 Smart Scholarship Tools:** Multi-profile vaults, duplicate-tab detection, two-way page focus sync, and 1-tap saved key suggestions.

---

## 2. Permission Justifications (Copy-Paste for Chrome / Edge Review Form)

- **Single Purpose Statement:**
  `RapidFill helps users fill out web forms (scholarships, university admissions, and job applications) faster and more accurately from a local privacy-first Side Panel without auto-submitting.`
- **`activeTab` & `tabs`:**
  `Used to identify the currently open form tab, sync focus between the form and Side Panel, and alert users when they accidentally open duplicate tabs of the same application.`
- **`scripting` & `host_permissions (http://*/*, https://*/*)`:**
  `Required so the user can scan and fill form fields on any scholarship, university, or employer portal they visit (which span thousands of independent domains). Scripts only modify form fields when the user explicitly clicks Laser Fill or edits a field in the Side Panel.`
- **`https://rapidfill.pages.dev/*`:**
  `Used to communicate with RapidFill's rate-limited AI field-matching proxy (zero PII sent — key names only) and optional AES-256-GCM encrypted cloud sync.`
- **`sidePanel`:**
  `Displays the calm RapidFill co-pilot panel alongside the active form tab.`
- **`storage`:**
  `Stores user preferences and local profile metadata on-device.`
- **`contextMenus`:**
  `Provides a right-click "Apply with RapidFill 🦉" option on scholarship or job links in WhatsApp Web, Gmail, or Discord.`

---

## 3. Store Submission Links & Assets
- **Complete Step-by-Step Edge Store & Remote Google VM Guide:** See `EDGE_STORE_AND_VM_GUIDE.md`
- **Ready-to-Upload Store Graphics (`store-assets/`):**
  - `store-assets/edge-logo-300x300.png` (`300×300`)
  - `store-assets/edge-promo-440x280.png` (`440×280`)
  - `store-assets/screenshot-1-laser-fill-1280x800.png` (`1280×800`)
  - `store-assets/screenshot-2-chat-and-continue-1280x800.png` (`1280×800`)
  - `store-assets/screenshot-3-extension-and-mobile-1280x800.png` (`1280×800`)
- **Microsoft Edge Add-ons (100% FREE):** https://partner.microsoft.com/en-us/dashboard/microsoftedge/overview
- **Chrome Web Store (\$5 one-time fee):** https://chrome.google.com/webstore/devconsole
