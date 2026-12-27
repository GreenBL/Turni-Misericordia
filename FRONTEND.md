# Frontend maintenance

The production PWA uses classic JavaScript and release-scoped assets, preserving global declaration hoisting and offline caching. Edit files under src/js and src/css, then run node scripts/build-frontend.mjs and node scripts/check-frontend.mjs. For a new release, use a new assets/rXXXX directory, update APP_BUILD, index references, SW CACHE and FILE, and version.json in the same commit. Retain prior assets for clients still running older builds.

Static checks verify bundle/source equality, JavaScript syntax, startup scripts and matching release/cache references. They are not substitutes for browser/device tests. Test login persistence, guest, admin, booking, requests, notifications, calendar, export, keyboard and system back, offline startup, and themes before considering runtime regression validation complete.

## CSS

The four directories under `src/css/` correspond to the four stylesheet links in `index.html`, in this order.

- `early/` sets initial paint, access, and availability styles.
- `app/` contains shared tokens, common components, classic views, and the isolated beta styles.
- `foundation/` contains UI4 tokens, layouts, fragments, navigation, and the launch screen.
- `registro/` contains attendance and supervisor signature views.

The build joins each directory in numeric filename order. Use a unique two-digit prefix for each module. Edit the owning module when a component changes. Keep responsive and state variants with that component where possible. Check the existing selector and media condition before increasing specificity or adding `!important`. Hidden states, reduced motion, and screens that share legacy markup need particular care.

Run `node scripts/build-frontend.mjs` and `node scripts/check-frontend.mjs` from the repository root. Compare the weekly grid at phone and desktop widths and check the launch, sign-in, and supervisor screens in both themes.

## Browser checks

From the repository root, run `python scripts/check-browser.py` with Python Playwright and its Chromium browser installed. Set `CHROMIUM_PATH` to use an existing Chromium executable. Tests use an ephemeral loopback server and synthetic responses for Apps Script. They cover mobile and desktop navigation, role visibility, booking locks and hours, incomplete save responses, update guards and offline shell recovery. Live sessions, delivery of push notifications, data persistence on Sheets and installed iOS behavior still need separate verification.
