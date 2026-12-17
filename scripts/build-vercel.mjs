import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';

const configured = process.env.AGRISHIELD_PUBLIC_API_ORIGIN;
let api;
try {
  api = new URL(configured);
} catch {
  throw new Error('AGRISHIELD_PUBLIC_API_ORIGIN must be an HTTPS API origin.');
}
if (api.protocol !== 'https:' || api.origin !== configured) {
  throw new Error('Use a canonical HTTPS API origin with no path, query, or trailing slash.');
}

const output = new URL('../dist/', import.meta.url);
mkdirSync(output, { recursive: true });
for (const asset of ['index.html', 'styles.css', 'app.js']) {
  copyFileSync(new URL('../frontend/dashboard/' + asset, import.meta.url), new URL(asset, output));
}
writeFileSync(new URL('api-config.js', output),
  'window.AGRISHIELD_PUBLIC_API_ORIGIN = ' + JSON.stringify(api.origin) + ';\n');
