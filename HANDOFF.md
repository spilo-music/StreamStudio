# Handoff notes

Read this first when continuing the work on another computer or in a new Claude session. It holds what the code and the git history do not say. No secrets are written here.

## What this is

StreamStudio: C++23 libobs backend plus an Electron, Vue, Pinia, Tailwind, PrimeVue frontend. Bun only, strict TypeScript, no comments in code, PascalCase file names. The owner writes Hungarian, so answer in Hungarian.

Latest published version at the time of writing: 0.3.17 (YouTube sign-in through the browser). Repository: `spilo-music/StreamStudio`, branch `main`.

## Working rules the owner set

- Never add `Co-Authored-By: Claude` or any Claude attribution to commits or pull requests.
- Commit regularly and push (ask before the push, the owner answers "Push").
- Never run destructive tests against the real `%APPDATA%\stream-studio-frontend` profile. Use a temporary `--user-data-dir` (Electron ignores an APPDATA override).
- Ask before publishing a release to the update server.
- Stream keys stay in memory only. Never print or commit client secrets. Secrets go to the server over ssh standard input, never on a command line.

## Files that are not in git (copy them by hand)

| File | Purpose |
|---|---|
| `oauth.local.json` (repository root) | Public client ids for development and for the shipped build: `twitch.clientId`, `youtube.clientId` (device flow, fallback) and `youtube.desktopClientId` (browser sign-in). No secret is needed locally, the secrets live on the server |
| `~/.streamstudio/update-signing.pem` | Private key that signs updates. Without it nothing can be released. Its public half is compiled into the app (`UpdatePublicKey.ts`) |
| `~/.ssh/streamstudio_vps` (+ `.pub`, `config`) | SSH key for the update server. Use `ssh -i ~/.ssh/streamstudio_vps -o IdentitiesOnly=yes deploy@212.73.137.229` |
| `obs.local.json` (optional) | Only to build against your own OBS Studio build tree instead of the bundled SDK, for example `{"obsDirectory": "C:/path/obs-studio"}`. A path that does not exist is ignored |

## OBS SDK (no OBS install or build needed)

`Scripts/ObsSdk.ts` downloads the official OBS Studio release (pinned version and SHA-256 inside the script) and the matching source archive, then builds `ThirdParty/Obs` (git-ignored): the runtime from the release zip, the libobs headers and `w32-pthreads` from the source zip, a minimal `obsconfig.h`, and `obs.lib` generated from the exports of `obs.dll` (`dumpbin` and `lib`). `bun run setup` and the build call it automatically, so the first run needs internet (about 260 MB). `Scripts/ObsRuntime.ts` copies the runtime into `Frontend/Resources/Backend`, which the installer packs. The finished app carries every OBS file, nothing is installed separately. To move to another OBS version change the version and both hashes in `ObsSdk.ts` and delete `ThirdParty`.

## Website (landing page)

The landing page is its own repository, `spilo-music/streamstudio-website` (Vue, Vite, TypeScript, Tailwind, built with the taste-skill design kit). It is not part of this repository any more; `/Website/` is git-ignored here so a local clone of it can sit inside this folder. Its README holds the commands and the build notes. Open items there: the real installer address in `Source/Content/Brand.ts`, and the kit's `gate.mjs` run on a machine where Chrome starts (on the development machine it ended with `GATE: ERROR`). The product pictures come from screenshots of the real app, taken through the Chrome DevTools protocol on a throwaway profile.

## Everyday commands (repository root unless noted)

```bash
bun run setup              # install dependencies, generate protocol, fetch the OBS SDK, configure CMake
bun run build              # release backend + frontend bundles
bun run test               # backend ctest + frontend tests
cd Frontend && bun run typecheck && bun run lint && bun test
cd Server && bun test      # gateway tests
cd Backend && ctest --preset windows-debug
bun run package            # installer in Installer/Release
```

Run the dev app against a throwaway profile:
`cd Frontend && bunx --bun electron . --user-data-dir=<temp dir> --remote-debugging-port=9444`

Line endings are LF everywhere (`.gitattributes`). A fresh Windows checkout may still give CRLF files if `core.autocrlf` is on, which makes Prettier complain. Convert with `sed -i 's/\r$//'` on the tracked files.

## How a release works

1. Raise `version` in `Frontend/package.json`, commit.
2. Delete `Installer/Release/Updates` so an old manifest cannot be published by accident.
3. `bun run package`
4. `cd Installer && bun Scripts/Release.ts --notes "<line per change, starting with - >"`
5. `bun Scripts/Publish.ts` (uploads the signed update and verifies it)
6. Push to GitHub.

The notes text is shown in the "What's new" dialog after an update. `Publish.ts` also uploads the installer (`Installer/Release/StreamStudio-Setup-<version>.exe`) as `/srv/streamstudio-updates/StreamStudio-Setup.exe`, served at `https://updates.strmstudio.hu/StreamStudio-Setup.exe` (an exact-match nginx location, always the latest version). Before publishing, start the new installer once (for example with `--log=<file>`) and check that its window opens: the installer loads its page from inside `app.asar`, where file names are case sensitive (this once broke 0.3.15).

## Server (updates.strmstudio.hu)

- Host `deploy@212.73.137.229`, update files in `/srv/streamstudio-updates`. The `deploy` user has passwordless `sudo`.
- Sign-in gateway: systemd service `streamstudio-gateway`, runs `/opt/streamstudio-gateway/Gateway.mjs` (built from `Server/` with `bun run build`), listens on 127.0.0.1:47200.
- Gateway configuration `/etc/streamstudio/gateway.json` (root and the service group `ssgateway` only, mode 640) has `youtube` (the TV and limited input client, device flow), `youtubeDesktop` (the Desktop client, browser sign-in) and `twitch` sections, each with `clientId` and `clientSecret`. Dated backups sit next to it.
- Endpoints: `/api/youtube/token` and `/refresh` (device flow), `/api/youtube/desktop/token` and `/desktop/refresh` (browser sign-in), `/api/twitch/token` and `/refresh`. nginx site `/etc/nginx/sites-available/updates.strmstudio.hu` proxies `/api/youtube/` and `/api/twitch/` to the gateway with a request limit.
- To deploy a new gateway: build, copy `Server/Dist/Gateway.mjs` to the server, back up and install it over `/opt/streamstudio-gateway/Gateway.mjs`, `sudo systemctl restart streamstudio-gateway`, then check the endpoints answer 400 to an invalid body.

## Sign-in design

- Twitch: authorization code flow in an in-app window, redirect to `http://localhost` is caught before it loads, the gateway exchanges and refreshes the token. The Twitch app must be a Confidential client with `http://localhost` as redirect.
- Xbox: Microsoft device code, the code is prefilled and submitted in the in-app window.
- YouTube: Google refuses sign-in in embedded windows, so the sign-in opens in the system browser and the app catches the answer on its own. `LoopbackRedirect.ts` listens on a random `127.0.0.1` port, the authorization request uses PKCE and the Desktop client, the gateway adds the secret on the code exchange and on refresh. Accounts linked this way carry `via: 'desktop'` so they refresh through the desktop endpoint. Without `youtube.desktopClientId` the app falls back to the old device code flow.
- The Google consent screen must have the owner's account as a test user while it is in Testing state. Other people need Google's verification (the YouTube scope is sensitive, expect weeks).
- The in-app windows are `Frontend/Source/Main/Accounts/AuthWindow.ts`, with a preload that disables passkeys and rejects optional cookies.

## Other design notes

- Languages: the English text is the key (`t('Go Live')`). Catalogs are `Frontend/Source/Common/Locales/*.ts`. A test checks placeholders. The translations were written without native review. A string with an apostrophe must be written with double quotes in the catalog.
- The update flow asks "Update / Later" before the main window opens and writes `whats-new.json` into the user data folder for the dialog after the restart.
- Browser sources start at canvas size and resize by pixels (backend `SetSourceGeometry`), so text stays sharp.
- Speed test is M-Lab NDT7 (`Frontend/Source/Main/System/NetworkProbe.ts`).
- The backend token reaches the backend through the `STREAMSTUDIO_TOKEN` environment variable, not the command line. The IPC server closes a client that sends more than 1 MB in one message (the library has no limit of its own, so the message is already received when it is dropped).
- Scenes can be renamed from the context menu (`Scene.Rename`). Sources can too (`Source.Rename`); a source's name is only unique within its own scene (the same name may exist in different scenes, same as `Source.Add`), so rename checks uniqueness scoped to `sceneName`.
- `SourcePropertiesDialog.vue` applies a List-type property (a dropdown: camera device, resolution, monitor, …) to the backend immediately on change, instead of batching it with the rest of the form until "OK". Native sources such as `dshow_input` have dependent dropdowns (choosing the camera changes which resolutions are valid; choosing a resolution changes which frame rates are valid), and libobs only recomputes those lists from `obs_source_properties` after the new value is actually applied to the source. Batching them meant a dependent field could be submitted with a stale value from before the dependency changed (e.g. a resolution valid for the previously selected camera), and the driver would silently negotiate the nearest mode it could instead of failing — this is the likely cause of a camera capture resolution not matching what was set (1920x1080 selected, ends up at some other low width in a report). The real cause turned out simpler, and still applies: `dshow_input`'s "Resolution" and "FPS" fields are only honoured by the driver once "Resolution/FPS Type" is "Custom" (`res_type` = 1); left at "Device Default" (0), they are visible and editable but inert, which is exactly how real OBS Studio behaves too, and easy to miss. `PropertyDependencies.ts` (`controllerPromotion`) now auto-switches `res_type` to Custom in the same request whenever the user touches `resolution` or `frame_interval` while it is still at Device Default, so picking a resolution just works instead of silently doing nothing.

## Open items

- Real multi-platform live test (Twitch, YouTube, Kick, custom RTMP) has not been done by the assistant. Known suspects: a premature Live state after a reconnect, orphan YouTube broadcasts.
- The Desktop client secret was pasted into a chat once. Consider creating a new secret in the Google Cloud Console and replacing it in `gateway.json`.
- Google verification of the consent screen for users outside the test list.
- Audio sample rate and channel settings were removed because nothing used them. They need backend support (restart-only in libobs) to come back.
- The real libobs paths for window, game and camera capture and some filters were not exercised one by one.
- `Backend/Tests` and the frontend tests are green at the time of writing (139 backend, 191 frontend, 15 server), `Updates.test.ts` is occasionally slow under load.

## Tooling hints for the assistant

- Large heredocs with quotes or backslashes inside the Bash tool sometimes fail to parse or lose the backslash. Write files with the Write tool and use the Edit tool for text with quotes.
- UI checks work through the Chrome DevTools protocol on `--remote-debugging-port` against your own app window only (for example evaluate `window.desktop.linkAccount('youtube')`).
- The tool permission guard refuses `git reset --hard`, killing processes and deleting folders. Use non-destructive alternatives or ask the owner.
