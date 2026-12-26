import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';

const configured = process.env.AGRISHIELD_PUBLIC_API_ORIGIN;
let api;
try {
  api = new URL(configured);
} catch {
  throw new Error('AGRISHIELD_PUBLIC_API_ORIGIN must be an HTTPS API origin.');
}
if (api.protocol !== 'https:' || api.origin !== configured || ['localhost', '127.0.0.1', '[::1]'].includes(api.hostname)) {
  throw new Error('Use a canonical non-loopback HTTPS API origin with no path, query, or trailing slash.');
}

const frontend = new URL('../frontend/', import.meta.url);
const output = new URL('../dist/', import.meta.url);
const dashboard = new URL('dashboard/', output);
rmSync(output, { recursive: true, force: true });
mkdirSync(dashboard, { recursive: true });

// Explicit public-file allowlist: no model, private dataset, .env, backend,
// or unrelated generated files can enter the static deployment.
const publicFiles = [
  'index.html', 'dashboard.html', 'translations.js',
  'landing-assets/laboratory.css', 'landing-assets/tomato-1380.webp',
  'landing-assets/tomato-650.webp',
  'dashboard/index.html', 'dashboard/styles.css', 'dashboard/app.js',
  'dashboard/api-origin.js',
  'css/style.css', 'css/dashboard-premium.css', 'css/field-intelligence.css',
  'js/translateKey.js', 'js/aiErrorHandler.js', 'js/geminiAdvisory.js',
  'js/chatbotService.js', 'js/voiceAssistant.js', 'js/agrishield-ai.js', 'js/main.js',
];
for (const asset of publicFiles) {
  const target = new URL(asset, output);
  mkdirSync(new URL('./', target), { recursive: true });
  copyFileSync(new URL(asset, frontend), target);
}
writeFileSync(new URL('api-config.js', dashboard),
  'window.AGRISHIELD_PUBLIC_API_ORIGIN = ' + JSON.stringify(api.origin) + ';\n');
