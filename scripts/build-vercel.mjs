import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';

function isLoopbackTarget(host) {
  // URL.hostname is canonical: IPv4 shorthand/hex and dotted IPv6 are
  // normalized by the URL parser before this check. This is not a DNS lookup.
  const name = host.toLowerCase().replace(/\.+$/, '');
  return name === 'localhost' || name.endsWith('.localhost') ||
    /^127(?:\.\d{1,3}){3}$/.test(name) || name === '[::1]' ||
    /^\[::(?:ffff:(?:0:)?)?7f[0-9a-f]{2}:[0-9a-f]{1,4}\]$/.test(name);
}

const configured = process.env.AGRISHIELD_PUBLIC_API_ORIGIN;
let api;
try {
  api = new URL(configured);
} catch {
  throw new Error('AGRISHIELD_PUBLIC_API_ORIGIN must be an HTTPS API origin.');
}
if (api.protocol !== 'https:' || api.origin !== configured || isLoopbackTarget(api.hostname)) {
  throw new Error('Use a canonical non-loopback HTTPS API origin with no path, query, or trailing slash.');
}

// Optional public AI origin is independent of the prediction service.
const configuredAi = process.env.AGRISHIELD_PUBLIC_AI_ORIGIN;
let aiOrigin = null;
if (configuredAi) {
  let ai;
  try { ai = new URL(configuredAi); }
  catch { throw new Error('AGRISHIELD_PUBLIC_AI_ORIGIN must be a canonical HTTPS origin.'); }
  if (ai.protocol !== 'https:' || ai.origin !== configuredAi || isLoopbackTarget(ai.hostname)) {
    throw new Error('AGRISHIELD_PUBLIC_AI_ORIGIN must be a canonical non-loopback HTTPS origin.');
  }
  aiOrigin = ai.origin;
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
  'window.AGRISHIELD_PUBLIC_API_ORIGIN = ' + JSON.stringify(api.origin) + ';\n' +
  (aiOrigin ? 'window.AGRISHIELD_PUBLIC_AI_ORIGIN = ' + JSON.stringify(aiOrigin) + ';\n' : ''));
