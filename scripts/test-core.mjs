import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build as viteBuild } from 'vite';

const rootDir = process.cwd();
const tmpTestDir = path.join(rootDir, '.tmp-test-bundle');

// Minimal localStorage polyfill for Node unit tests
const memStore = new Map();
globalThis.localStorage = {
  getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
  setItem: (k, v) => { memStore.set(k, String(v)); },
  removeItem: (k) => { memStore.delete(k); },
  clear: () => { memStore.clear(); },
};

async function bundleServices() {
  fs.rmSync(tmpTestDir, { recursive: true, force: true });
  fs.mkdirSync(tmpTestDir, { recursive: true });
  const entryFile = path.join(tmpTestDir, 'entry.ts');
  fs.writeFileSync(
    entryFile,
    `
    export * from '../src/services/vault.ts';
    export * from '../src/services/fieldHelpers.ts';
    export * from '../src/services/layer1Matcher.ts';
    export * from '../src/services/piiGuard.ts';
    export * from '../src/services/aiCopilot.ts';
    export * from '../src/services/chatRouter.ts';
    export { sanitizePreviewHtml, looksLikeModernSpaUrl } from '../src/services/formFetcher.ts';
    export { extractWordLimitHint } from '../src/engine/domBridge.ts';
    `
  );

  await viteBuild({
    configFile: false,
    publicDir: false,
    logLevel: 'silent',
    build: {
      outDir: tmpTestDir,
      emptyOutDir: false,
      lib: {
        entry: entryFile,
        formats: ['es'],
        fileName: () => 'bundle.mjs',
      },
      rollupOptions: {
        external: ['@capacitor/core'],
      },
    },
  });

  return import(pathToFileURL(path.join(tmpTestDir, 'bundle.mjs')).href);
}

async function runTests() {
  let passed = 0;
  const test = async (name, fn) => {
    try {
      await fn();
      console.log(`  ✓ ${name}`);
      passed++;
    } catch (err) {
      console.error(`  ✗ ${name}`);
      console.error(err);
      process.exitCode = 1;
    }
  };

  console.log('\n🧪 Running FormBuddy Core & Extension Verification Suite...\n');
  const mod = await bundleServices();

  await test('Default vault is empty (no Jordan Rivera fake PII leak)', () => {
    assert.deepEqual(mod.DEFAULT_VAULT_ENTRIES, []);
    localStorage.clear();
    assert.deepEqual(mod.loadVault(), []);
    assert.ok(mod.DEMO_SAMPLE_VAULT.length >= 10, 'Isolated demo sample profile exists');
  });

  await test('HTML preview sanitizer strips <script>, inline handlers, and javascript: URIs', () => {
    const dirty = `<div><script>alert(localStorage.getItem('x'))</script><img src=x onerror="steal()"><a href="javascript:alert(1)">hi</a><input name="email"></div>`;
    const clean = mod.sanitizePreviewHtml(dirty);
    assert.ok(!/<script/i.test(clean), 'script tag removed');
    assert.ok(!/onerror=/i.test(clean), 'inline event handler removed');
    assert.ok(!/javascript:/i.test(clean), 'javascript: URI removed');
    assert.ok(clean.includes('<input name="email">'), 'form input preserved');
  });

  await test('PII guardrail flags SSNs, passwords, passports, while allowing GPA & school', () => {
    assert.equal(mod.detectSensitivePii('My SSN is 123-45-6789').isSuspicious, true);
    assert.equal(mod.detectSensitivePii('my password is supersecret').isSuspicious, true);
    assert.equal(mod.detectSensitivePii('passport no: A9928312').isSuspicious, true);
    assert.equal(mod.detectSensitivePii('My GPA is 3.87 at UT Austin').isSuspicious, false);
  });

  await test('AES-GCM encrypted vault backup export & import round-trips securely', async () => {
    localStorage.clear();
    const entries = [
      { key: 'FIRST_NAME', label: 'First Name', category: 'personal', value: 'Maya' },
      { key: 'GPA', label: 'Cumulative GPA', category: 'academic', value: '3.92' },
    ];
    const encrypted = await mod.exportVaultBackup(entries, 'my-secret-pass-2026');
    const parsed = JSON.parse(encrypted);
    assert.equal(parsed.encrypted, true);
    assert.ok(!encrypted.includes('Maya'), 'plaintext hidden in encrypted backup');

    await assert.rejects(() => mod.importVaultBackup(encrypted, 'wrong-pass'), /Wrong passphrase/);

    const restored = await mod.importVaultBackup(encrypted, 'my-secret-pass-2026');
    assert.equal(restored.find((e) => e.key === 'FIRST_NAME')?.value, 'Maya');
    assert.equal(restored.find((e) => e.key === 'GPA')?.value, '3.92');
  });

  await test('Local $0 resume/bio extractor parses name, email, phone, school, GPA & links', () => {
    const bio = `Maya Chen
maya.chen@state.edu | (512) 555-0194
University of Texas at Austin — B.S. Computer Science, GPA: 3.87, Class of 2027
https://linkedin.com/in/maya-chen https://github.com/mayachen`;
    const items = mod.extractProfileFromText(bio);
    const byKey = new Map(items.map((x) => [x.key, x.value]));
    assert.equal(byKey.get('FIRST_NAME'), 'Maya');
    assert.equal(byKey.get('LAST_NAME'), 'Chen');
    assert.equal(byKey.get('EMAIL'), 'maya.chen@state.edu');
    assert.equal(byKey.get('GPA'), '3.87');
    assert.equal(byKey.get('GRADUATION_YEAR'), '2027');
    assert.ok(byKey.get('UNIVERSITY')?.includes('University of Texas'));
    assert.ok(byKey.get('LINKEDIN_URL')?.includes('linkedin.com/in/maya-chen'));
  });

  await test('ELI5 student jargon simplifier translates FERPA, First-Gen, Visa, FAFSA & Transcripts', () => {
    const makeField = (label, type = 'radio_group', isFileUpload = false) => ({
      selector: '#x', id: 'x', name: 'x', type, tagName: 'input', label, placeholder: '', required: false, currentValue: '', isFileUpload,
    });
    const ferpa = mod.getFieldGuidance(makeField('FERPA Recommendation Waiver'));
    assert.equal(ferpa.isJargon, true);
    assert.ok(ferpa.normalChoice?.toLowerCase().includes('waive'));

    const visa = mod.getFieldGuidance(makeField('Work Authorization & Visa Sponsorship'));
    assert.equal(visa.isJargon, true);

    const transcript = mod.getFieldGuidance(makeField('Unofficial Transcript (PDF)', 'file', true));
    assert.equal(transcript.isJargon, true);
    assert.ok(transcript.whereToFind?.toLowerCase().includes('portal'));
  });

  await test('Word-limit parser handles range and max formats accurately', () => {
    assert.deepEqual(mod.extractWordLimitHint('Describe a challenge (100–250 words)'), { min: 100, max: 250 });
    assert.deepEqual(mod.extractWordLimitHint('First-Gen Reflection (max 150 words)'), { max: 150 });
    assert.deepEqual(mod.extractWordLimitHint('Keep your answer up to 300 words.'), { max: 300 });
  });

  await test('Layer 1 matcher fills standard fields and leaves file uploads & essays untouched', () => {
    const fields = [
      { selector: '#fn', id: 'fn', name: 'firstName', type: 'text', tagName: 'input', label: 'First Name', placeholder: '', autocomplete: 'given-name', required: true, currentValue: '' },
      { selector: '#file', id: 'file', name: 'resume', type: 'file', tagName: 'input', label: 'Resume PDF', placeholder: '', required: false, currentValue: '', isFileUpload: true },
      { selector: '#essay', id: 'essay', name: 'essay', type: 'textarea', tagName: 'textarea', label: 'Leadership Essay', placeholder: '', required: true, currentValue: '' },
    ];
    const res = mod.runLayer1Matcher(fields, mod.DEMO_SAMPLE_VAULT);
    assert.equal(res.matched.length, 1);
    assert.equal(res.matched[0].value, '{{FIRST_NAME}}');
    assert.equal(res.unmatched.length, 2);
  });

  await test('Offline smart essay co-pilot drafts & polishes bullets with zero API key', async () => {
    const essayField = {
      selector: '#essay', id: 'essay', name: 'leadershipEssay', type: 'textarea', tagName: 'textarea',
      label: 'Describe a leadership challenge (100–250 words)', placeholder: '', required: true, currentValue: '',
      wordLimit: { min: 100, max: 250 },
    };
    const settings = { apiKey: '', model: 'deepseek-chat', zeroExposureMode: true };

    const draftRes = await mod.chatWithFormBuddyField({
      field: essayField,
      userMessage: 'Draft a warm answer using my background',
      fieldHistory: [],
      currentFieldStatus: 'empty',
      vault: mod.DEMO_SAMPLE_VAULT,
      settings,
    });
    assert.ok(typeof draftRes.fill_value === 'string' && mod.countWords(draftRes.fill_value) >= 35);

    const polished = await mod.chatWithFormBuddyField({
      field: essayField,
      userMessage: 'Polish my bullet points',
      fieldHistory: [],
      currentFieldStatus: 'filled',
      currentFieldValue: '- freshman students struggled before midterms\n- started weekly peer study lab\n- grew to 45 students',
      vault: mod.DEMO_SAMPLE_VAULT,
      settings,
    });
    assert.ok(typeof polished.fill_value === 'string' && polished.fill_value.includes('peer study lab'));
  });

  await test('Chat router opens bare URLs directly (no approval friction) & routes 1-question mode to assistant pane', async () => {
    const settings = { apiKey: '', model: 'deepseek-chat', zeroExposureMode: true };
    const bareRes = await mod.routeChatMessage({
      userText: 'forms.gle/abc123',
      recentHistory: [],
      vault: [],
      settings,
      activeCardSummary: null,
    });
    assert.equal(bareRes.linkPreview?.url, 'https://forms.gle/abc123');
    assert.equal(bareRes.ctaLabel, 'Open Form');

    const oneQ = await mod.routeChatMessage({
      userText: 'Do just 1 question',
      recentHistory: [],
      vault: [],
      settings,
      activeCardSummary: 'Meridian Scholarship (5/12 filled)',
    });
    assert.equal(oneQ.open_active_card, true);
    assert.equal(oneQ.open_active_card_pane, 'assistant');
  });

  await test('Chrome Extension dist-extension/ package is valid Manifest V3 with minimal permissions & PNG icons', () => {
    const extDir = path.join(rootDir, 'dist-extension');
    const manifest = JSON.parse(fs.readFileSync(path.join(extDir, 'manifest.json'), 'utf8'));
    assert.equal(manifest.manifest_version, 3);
    assert.deepEqual(manifest.permissions, ['activeTab', 'scripting', 'sidePanel', 'storage']);
    assert.equal(manifest.host_permissions, undefined, 'no scary blanket host_permissions');
    for (const rel of ['background.js', 'content.js', 'sidepanel.html', 'icons/icon16.png', 'icons/icon48.png', 'icons/icon128.png']) {
      const full = path.join(extDir, rel);
      assert.ok(fs.existsSync(full), `${rel} exists`);
      assert.ok(fs.statSync(full).size > 100, `${rel} is non-empty`);
    }
    const pngSig = fs.readFileSync(path.join(extDir, 'icons/icon128.png')).subarray(0, 8);
    assert.deepEqual(Array.from(pngSig), [137, 80, 78, 71, 13, 10, 26, 10], 'valid PNG header');
  });

  fs.rmSync(tmpTestDir, { recursive: true, force: true });
  console.log(`\n✅ All ${passed} core & extension verification tests passed!\n`);
}

runTests().catch((err) => {
  fs.rmSync(tmpTestDir, { recursive: true, force: true });
  console.error(err);
  process.exit(1);
});
