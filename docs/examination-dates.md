# Browser-only examination dates
Use the **Examination dates on this browser** disclosure in the crop workspace.
After the API returns a usable result (including an inconclusive one), **Save
examination date** records that device-local calendar date. Nothing is saved
automatically. One entry per date is kept, newest first, up to 14 dates.
No photos, original filenames, crop labels, model scores or account identifiers
are written by this feature. The date is not a diagnosis or proof of the result.
Storage is specific to a site origin and browser profile, not private to an
individual using a shared profile. **Clear saved dates** requires confirmation
and removes only this feature's storage. The rest of the examination remains
available if storage is blocked.

Build against a reserved test API origin, then run the Playwright Chromium fixture:
```sh
AGRISHIELD_PUBLIC_API_ORIGIN=https://api.example.invalid node scripts/build-vercel.mjs
node tests/examination-dates-browser.cjs
```
The test needs `playwright-core` and its matching Chromium, or set
`AGRISHIELD_PLAYWRIGHT_PACKAGE` to a trusted package exporting a compatible
`chromium` launcher. It uses loopback and intercepted synthetic health/prediction
responses, not deployed inference or any real crop data.
