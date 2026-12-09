# Frontend maintenance

The production PWA uses classic JavaScript and release-scoped assets, preserving global declaration hoisting and offline caching. Edit files under src/js and src/css, then run node scripts/build-frontend.mjs and node scripts/check-frontend.mjs. For a new release, use a new assets/rXXXX directory, update the build script release, APP_BUILD, index references, SW CACHE and FILE, and version.json in the same commit. Retain prior assets for clients still running older builds.

Static checks verify bundle/source equality, JavaScript syntax, startup scripts and matching release/cache references. They are not substitutes for browser/device tests. Test login persistence, guest, admin, booking, requests, notifications, calendar, export, keyboard and system back, offline startup, and themes before considering runtime regression validation complete.
