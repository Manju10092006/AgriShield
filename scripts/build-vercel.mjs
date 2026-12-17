import { copyFileSync, cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';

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

const frontend = new URL('../frontend/', import.meta.url);
const output = new URL('../dist/', import.meta.url);
const dashboard = new URL('dashboard/', output);
rmSync(output, { recursive: true, force: true });
mkdirSync(dashboard, { recursive: true });

copyFileSync(new URL('index.html', frontend), new URL('index.html', output));
cpSync(new URL('landing-assets/', frontend), new URL('landing-assets/', output), { recursive: true });
for (const asset of ['index.html', 'styles.css', 'app.js']) {
  copyFileSync(new URL('dashboard/' + asset, frontend), new URL(asset, dashboard));
}
writeFileSync(new URL('api-config.js', dashboard),
  'window.AGRISHIELD_PUBLIC_API_ORIGIN = ' + JSON.stringify(api.origin) + ';\n');
