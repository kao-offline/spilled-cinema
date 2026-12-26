# SpilledCinema Extractor

This app contains the extractor UI and capture workflow used to isolate players and send them into the wider SpilledCinema ecosystem.

## Run

```bash
npm run dev -w apps/extractor
```

## Related pieces

- `../../spilled/app`
  Main rebuilt user-facing library UI.
- `../client/extension`
  Chrome bridge used by the legacy dashboard for local-runtime access.
- `../dashboard`
  Retained legacy dashboard and current hosted deployment.
- `../server`
  Local/server runtime that backs downloads, auth, and node behavior.
