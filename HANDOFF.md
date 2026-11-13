# Handoff notes

Read this first when continuing the work on another computer or in a new Claude session. It holds what the code and the git history do not say. No secrets are written here.

## What this is

StreamStudio: C++23 libobs backend plus an Electron, Vue, Pinia, Tailwind, PrimeVue frontend. Bun only, strict TypeScript, no comments in code, PascalCase file names. The owner writes Hungarian, so answer in Hungarian.

Latest published version at the time of writing: 0.3.14 (browser source fix). Repository: `spilo-music/StreamStudio`, branch `main`.

## Working rules the owner set

- Never add `Co-Authored-By: Claude` or any Claude attribution to commits or pull requests.
- Commit regularly and push.
- Never run destructive tests against the real `%APPDATA%\stream-studio-frontend` profile. Use a temporary `--user-data-dir` (Electron ignores an APPDATA override).
- Ask before publishing a release to the update server.
- Stream keys stay in memory only. Never print or commit client secrets.

## Files that are not in git (copy them by hand)

| File | Purpose |
|---|---|
| `oauth.local.json` (repository root) | Twitch and Google client ids for development. Only the Twitch client id is needed locally, the Twitch secret lives on the server |
| `obs.local.json` (repository root) | Path of the OBS Studio build tree, for example `{"obsDirectory": "C:/Users/<you>/Desktop/KETTONNA/obs-studio"}` |
| `~/.streamstudio/update-signing.pem` | Private key that signs updates. Without it nothing can be released |
| `~/.ssh/streamstudio_vps` (+ `.pub`, `config`) | SSH key for the update server |

## Everyday commands (repository root unless noted)

```bash
bun run setup              # install dependencies, generate protocol, configure CMake
bun run build              # release backend + frontend bundles
bun run test               # backend ctest + frontend tests
cd Frontend && bun run typecheck && bun run lint && bun test
cd Server && bun test      # gateway tests
cd Backend && ctest --preset windows-debug
bun run package            # installer in Installer/Release
```

Run the dev app against a throwaway profile:
`cd Frontend && bunx --bun electron . --user-data-dir=<temp dir> --remote-debugging-port=9444`

## How a release works

1. Raise `version` in `Frontend/package.json`, commit.
2. `bun run package`
3. `cd Installer && bun Scripts/Release.ts --notes "<line per change, starting with - >"`
4. `bun Scripts/Publish.ts` (uploads the signed update and verifies it)
5. Push to GitHub.

The notes text is shown in the "What's new" dialog after an update. Delete `Installer/Release/Updates` before a new release so an old manifest cannot be published by accident.

## Server (updates.strmstudio.hu)

- Host `deploy@212.73.137.229`, update files in `/srv/streamstudio-updates`.
- Sign-in gateway: systemd service `streamstudio-gateway`, runs `/opt/streamstudio-gateway/Gateway.mjs` (built from `Server/` with `bun run build`), listens on 127.0.0.1:47200.
- Gateway configuration `/etc/streamstudio/gateway.json` (root and the service user only) has `youtube` and `twitch` sections with client id and secret. Backups of earlier versions sit next to it as `.bak`.
- nginx site `/etc/nginx/sites-available/updates.strmstudio.hu` proxies `/api/youtube/` and `/api/twitch/` to the gateway with a request limit.
- To deploy a new gateway: build, copy `Server/Dist/Gateway.mjs` to the server, install it over `/opt/streamstudio-gateway/Gateway.mjs`, `sudo systemctl restart streamstudio-gateway`.

## Sign-in design

- Twitch: authorization code flow in an in-app window, redirect to `http://localhost` is caught before it loads, the gateway exchanges and refreshes the token. The Twitch app must be a Confidential client with `http://localhost` as redirect.
- Xbox: Microsoft device code, the code is prefilled and submitted in the in-app window.
- YouTube: still the device code in the system browser, because Google refuses sign-in in embedded windows. The OBS way (loopback listener plus a Desktop type Google client and a gateway endpoint) is not built yet.
- The in-app windows are `Frontend/Source/Main/Accounts/AuthWindow.ts`, with a preload that disables passkeys and rejects optional cookies.

## Other design notes

- Languages: the English text is the key (`t('Go Live')`). Catalogs are `Frontend/Source/Common/Locales/*.ts`. A test checks placeholders. The translations were written without native review.
- The update flow asks "Update / Later" before the main window opens and writes `whats-new.json` into the user data folder for the dialog after the restart.
- Browser sources start at canvas size and resize by pixels (backend `SetSourceGeometry`), so text stays sharp.
- Speed test is M-Lab NDT7 (`Frontend/Source/Main/System/NetworkProbe.ts`).

## Open items

- Real multi-platform live test (Twitch, YouTube, Kick, custom RTMP) has not been done by the assistant. Known suspects: a premature Live state after a reconnect, orphan YouTube broadcasts.
- YouTube sign-in like OBS (see above).
- Smaller security leftovers: the token is visible on the backend command line, the IPC protocol has no maximum message size.
- Audio sample rate and channel settings were removed because nothing used them. They need backend support (restart-only in libobs) to come back.
- `Backend/Tests` and the frontend tests are green at the time of writing, `Updates.test.ts` is occasionally slow under load.

## Tooling hints for the assistant

- Large heredocs with quotes inside the Bash tool sometimes fail to parse. Write files with the Write tool and run small Python patch scripts instead.
- UI checks work through the Chrome DevTools protocol on `--remote-debugging-port` against your own app window only.
