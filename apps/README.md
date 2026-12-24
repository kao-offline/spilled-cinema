# Apps

- `../spilled/app` is the main rebuilt SvelteKit web UI.
- `server` contains the node runtime, security/auth surface, and server-facing contracts.
- `dashboard` contains the retained legacy Vite dashboard and current hosted deployment.
- `client/extension` contains the Chrome bridge used by the deployed legacy dashboard to talk to a local runtime.
- `client/native` contains the Electron shell that starts the local server and opens the legacy dashboard.
- `extractor` contains the Next.js extractor and browser extension workflow.
- `node` is the legacy internal runtime location kept temporarily for compatibility during the reorganization.
