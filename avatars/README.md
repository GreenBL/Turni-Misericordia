# Avatar catalog

Add a square PNG (recommended 256×256, no personal data) to this folder, then append an entry to `catalog.json`:

```json
{"id":"new-avatar","name":"Nome avatar","level":12,"file":"new-avatar.png"}
```

IDs must be unique, filenames must be local PNG basenames, and level must be 1–100. Do not remove IDs that are in use. The app reloads the catalog on startup, caches successful requests, and falls back to initials if an image is unavailable. The four included 64×64 images are illustrative placeholders. Selection is device-local; no upload or backend writes. Avatar catalog changes do not require editing index.html. Bump the service worker cache/version for a forced release if desired.
