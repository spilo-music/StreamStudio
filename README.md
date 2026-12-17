# StreamStudio 2.0 for macOS

[Migration checklist and status](RustRewriteTODO.md) · [Windows baseline](https://github.com/spilo-music/StreamStudio/tree/main)

This branch is a Rust and Tauri 2 prototype. The original Vue StudioView from main loads at startup, including the scene and source panels, mixer, preview, settings and dialogs. NativeStudio connects the Pinia stores to Tauri. Scene edits persist in the local WebView profile. The Metal compositor mixes screen, camera, movie and bitmap layers at 1920 × 1080. Streaming, accounts, updates, global hotkeys, audio monitoring, filters and custom encoder profiles still need native services. The original Windows backend and installer remain on main. TypeScript migration tests still use selected legacy services.

## Local development

Use macOS 15+, Rust stable (2024 edition), Apple Command Line Tools with Swift, and Bun 1.3+. Run from the repository root.

```sh
bun run setup
bun run dev
```

Choose **Create test clip** to check the hardware H.264 encoder without granting screen or microphone access. This writes a two-second 1080p60 MP4 with stereo AAC to Movies/StreamStudio. The top strip flashes white at 0.5 and 1.5 seconds, accompanied by short tones. This button requires a hardware encoder. It does not measure live capture throughput.

Run `cargo test -p studio-engine` for the portable clock, signal and preview buffer tests. After building the renderer, run `cargo test -p streamstudio encode_calibration_clip -- --ignored --nocapture` on a Mac to write a temporary clip and verify that a second write cannot overwrite it. The test prints the file path for playback checks.

## Scenes and sources

Use the original Scenes and Sources panels to add, rename, reorder and remove items while stopped. StreamStudio saves the active scene, source settings, visibility, lock state, list order and selected display in `streamstudio.scenes.v1` in local storage. Invalid documents are copied to a timestamped recovery key before defaults are restored. Clearing the app's WebView data removes the scenes.

- **Display Capture** uses the display selected under **Find displays**.
- **Window Capture** uses **Find windows** and an explicit choice in Stream Preview. The app checks the owner process and window ID before capture. Select the window again after switching scenes or restarting. Window titles and process IDs are excluded from the saved scene.
- **Video Capture Device** lists cameras in Properties. Choose one explicitly. Preview or Record requests macOS camera access. The saved ID never falls back to another device.
- **Media Source** accepts local MP4, MOV and M4V files with a video track readable by AVFoundation. Files loop without their audio tracks. Keep the files in place. The scene stores absolute paths.
- **Text**, **Color Source** and **Image** are independent layers. Choose a PNG, JPEG or WebP up to 8 MB for a logo. The stored bitmap is 40 × 40 pixels.

The first source in the list appears on top. Drag rows while stopped to change the stacking order. A scene supports multiple movies and one of each other type. Display and Window Capture are mutually exclusive. Hide both to work with just the other sources. Keep at most 16 visible layers including the optional title.

During preview or recording, choose **Edit layout**. Drag an unlocked source or use its resize handles. Hold Shift to stretch or Option to bypass snapping. Geometry is saved in 1920 × 1080 coordinates. Editing shows a scaled canvas while the GPU continues rendering the full recording. Choose **Done** to return to the native preview.

## Audio and recording

Unmute Desktop Audio or Microphone in the original mixer before pressing **Record**. Both default to muted. During recording, adjust gain (0–200%), mute or set the channel delay (0–2000 ms) in audio settings. An input left off at startup requires a new recording. The peak and RMS meters report the loudest packet in each 50 ms interval. Each input clock adjusts the resampled packet length by up to one sample to compensate for slow drift. The Rust mixer places mono or stereo PCM16, packed PCM24 or Float32 packets on the video timeline, resamples to 48 kHz, sums the two inputs and clamps the result before AAC encoding. It buffers 250 ms of sound to accommodate late packets. The recording contains a single stereo mix. Starting a recording automatically stops silent preview. Stop recording before opening the MP4 in Movies/StreamStudio. Record only content you have permission to capture.

Run `bun run test` for the Rust and frontend suites. Run `bun run lint` after building the UI. The Windows PowerShell updater tests run only on Windows. The old Electron main and preload sources are outside the Tauri build and type checks.

### Optional acoustic test

Place a headphone cup near the default microphone and allow microphone and screen capture access. Run `STREAMSTUDIO_REQUIRE_LOOPBACK=1 cargo test -p streamstudio live_audio_inputs -- --ignored --nocapture`. The test plays three quiet 100 ms tones, compares their midpoints in the incoming system and microphone streams, and requires all three offsets to stay below 20 ms in magnitude. Analysis uses approximately 5 ms windows. Only the generated reference WAV is temporarily written to disk. The test does not change the default output or volume. Without the environment flag, missing acoustic coupling is reported separately from input delivery.

## Native preview and live recording checks

A Metal-backed Core Image context composites into pooled BGRA buffers shared by the preview and encoder. The macOS preview imports the resulting IOSurface as a Metal texture, then copies it on the GPU into a CAMetalLayer drawable. The Vue renderer supplies the panel bounds. Captured pixels stay out of JavaScript on the Metal path. The preview keeps up to eight textures keyed by IOSurface ID and allows one GPU command in flight. A separate worker warms up VideoToolbox before capture and passes captured surfaces to the H.264 encoder. The writer schedules 60 frames per second, reusing the previous image during gaps or static content. The log separates repeats from video and audio queue overflows. If native presentation fails, the status changes to **Canvas fallback** and the renderer requests downsampled CPU frames.

On a Mac with a graphical session, run these checks separately after `bun run ui`.

```sh
cargo run --locked -- --live-preview-test
cargo run --locked -- --live-display-test
STREAMSTUDIO_TEST_SECONDS=60 cargo run --locked -- --live-sync-test
```

Run `STREAMSTUDIO_TEST_SECONDS=5 cargo run --locked -- --live-layer-test` to enumerate cameras without opening them and exercise two looping videos, text, background, layout mode and live resizing. It writes temporary files and prints the output path.

The other debug checks verify four studio panels, seven settings pages and two mixer channels. Both 1080p checks add a Metal title. All three checks create a moving color pattern in a dedicated window owned by StreamStudio. The first captures that window directly at 960 × 540. The other two select its display, include only that window, crop to its bounds and scale the result to 1920 × 1080. The source window is 640 × 360 points. All disable cursor, system audio and microphone capture. If the source cannot be identified, the test stops. macOS may require screen recording permission.

The sync check detects the white patch at the top center of the captured image and feeds a 50 ms, 1 kHz tone to the mixer at the original capture timestamp. Compare the first white frame of each pulse with the first decoded PCM16 sample above 1000 in absolute amplitude. Check for matching counts, less than 20 ms of skew and frame timestamps at n/60 seconds. This measures the recording pipeline. Physical input latency and independent device clock drift require separate checks.

Each run stops after four seconds by default (override with `STREAMSTUDIO_TEST_SECONDS`, 4–120) and prints the temporary MP4 path, Metal submissions and presentations observed before teardown. A successful exit requires a finalized file and a nonzero Metal presentation count. Check playback separately for full-frame bars and a moving green marker. Preview counts measure a separate path from encoded video frames.

## Windows 0.3.28 reference

The remaining sections describe the historical Windows implementation on main. Its build commands do not apply to this branch.


A Windows desktop streaming application built on libobs (OBS Studio's core library). A native C++ backend owns capture, encoding and output. An Electron + Vue + Tailwind frontend owns the UI. The two are separate processes joined by a versioned JSON protocol over a loopback WebSocket.

Only the shell of the frontend exists (one demo view with connection state and live stats). The product UI is meant to be written on top of it.

## Status of this scaffold

| Area | State |
| --- | --- |
| Protocol schema and TS/C++ generator | Built and used by both sides |
| C++ backend | Compiled with MSVC against both the simulated gateway and a real libobs 33 build; 139 GoogleTest tests pass (they use the simulated gateway) |
| Frontend (Electron, Vue, Pinia, Tailwind) | Typecheck, ESLint and Prettier clean, 191 `bun test` tests pass (the sign-in gateway in `Server/` has 15 more), production build works |
| End to end | Electron launches, supervises the backend, UI shows live stats, backend crash is recovered, killing Electron leaves no orphaned backend |
| `bun run dev`, `bun run package` | Run once; Vite, Electron and backend start; `win-unpacked` output launches and connects |
| Real libobs integration (`LibObsGateway`) | Compiled and run against an OBS Studio 33 build tree: D3D11 video, WASAPI audio with real level meters, display capture on the real monitor, and recording to MKV (x264 + AAC) were verified. Window, game, camera and media sources are created through the same code path but were not each exercised |
| Preview | A real picture, drawn into a `<canvas>` inside the page: the backend streams H.264 over a WebSocket and the renderer decodes it with WebCodecs, so menus, dialogs and dropdowns render on top of it like any other element. Verified with a colour source and a display capture |
| GPU usage stat | Implemented through PDH counters, but the test machine reported 0 % |
| `clang-format` check | Config is included, but `clang-format` is not installed here, so the C++ format check never ran |
| Streaming to a real RTMP/SRT server | Not verified (recording to disk is) |

## Requirements

- Windows 10/11 x64
- Bun 1.3+
- CMake 3.28+
- Visual Studio 2022 or 2026 with the C++ workload. The presets use the `Visual Studio 18 2026` generator. For VS 2022 change `generator` in `Backend/CMakePresets.json` to `Visual Studio 17 2022`
- Optional: `clang-format` on PATH for `bun run lint`
- Optional: an installed OBS Studio build for real streaming (see below)

## Quick start

```bash
bun run setup
bun run dev
```

| Script | What it does |
| --- | --- |
| `bun run setup` | Installs dependencies, generates the protocol, configures CMake |
| `bun run dev` | Builds the Debug backend, starts Vite (HMR for the renderer), and starts Electron. It rebuilds and restarts Electron when the main or preload sources change |
| `bun run build` | Regenerates the protocol and builds the Release backend, then the Electron main, preload and renderer bundles |
| `bun run package` | Release build, then electron-builder into `Frontend/Release/win-unpacked`, with the backend as an extra resource |
| `bun run test` | Builds and runs the GoogleTest suite through CTest, then `bun test` |
| `bun run lint` | ESLint and Prettier, plus a `clang-format` check when available |
| `bun run protocol` | Regenerates the TypeScript and C++ protocol types |

The backend exe is written to `Frontend/Resources/Backend/StreamStudioBackend.exe`, where Electron looks for it in development. The packaged app reads it from `resources/Backend`.

## Website

The landing page lives in its own repository, `spilo-music/streamstudio-website` (Vue, Vite, TypeScript, Tailwind). Its README explains the commands and how it is built.

## Layout

```
StreamStudio/
  Backend/              C++23, CMake
    Include/StreamStudio/<Module>/    headers
    Source/<Module>/                  implementations
    Tests/                            GoogleTest
  Frontend/             Electron, Vue 3, Pinia, Tailwind (Bun only)
    Source/Main/        window, backend supervisor, bridge registration
    Source/Preload/     typed contextBridge
    Source/Common/      bridge contract shared by main, preload and renderer
    Source/Renderer/    Components, Views, Stores, Services, Types, Styles
    Tests/
  Shared/Protocol/      Protocol.json is the single source of truth
  Scripts/              Bun scripts behind the root commands
```

## Architecture

```
Electron main ──spawns/supervises──▶ StreamStudioBackend.exe
     │  ▲                                  │
     │  └── health check, restart, ────────┤ libobs (video/audio threads)
     │      graceful System.Shutdown        │
     ▼                                      ▼
Renderer (Vue) ◀──── WebSocket, JSON, ────▶ IpcServer ─▶ CommandDispatcher ─▶ handlers ─▶ managers ─▶ IObsGateway
                     token in URL                           ▲
                                        EventQueue ◀── StreamOutputManager, SceneManager, StatsPublisher
```

### Backend

- **`ObsContext`** owns an `IObsGateway` for its whole life: it initializes on creation and shuts down in its destructor (RAII).
- **`IObsGateway`** is the seam to libobs. `LibObsGateway` is the real one (video/audio reset, module loading, scenes, sources, encoders, outputs, display). `SimulatedObsGateway` is used when libobs is not linked, or with `--simulate-obs`. It makes the whole stack runnable and testable without OBS.
- **Managers behind interfaces**: `SceneManager`, `SourceManager`, `StreamOutputManager`, `RecordingManager`, `AudioMixerService`, `PreviewService`. They take their dependencies through constructors.
- **`StreamOutputManager`** runs a state machine (`Idle`, `Starting`, `Live`, `Reconnecting`, `Stopping`, `Failed`). When libobs reports an unexpected stop it retries with exponential backoff (`ReconnectPolicy`: `maxAttempts`, `initialDelay`, `maxDelay`). A stop request cancels a pending retry.
- **Threading**: libobs callbacks never block. Managers publish to `IEventSink`; `EventPublisher` puts serialized events on a thread-safe `EventQueue` and a dedicated thread broadcasts them. `StatsPublisher` samples FPS, dropped frames, bitrate, CPU and GPU on an interval.
- **Errors** cross module boundaries as `std::expected<T, Error>` with the protocol's `ErrorCode`. Exceptions are caught at the dispatcher boundary and turned into `Internal` errors.
- **Shutdown**: `System.Shutdown`, Ctrl+C, or the parent process exiting (`--parent-pid`, watched with a process handle) all go through one `ShutdownSignal`, then threads are stopped and joined in order.
- **Configuration**: command line (`--port`, `--token`, `--parent-pid`, `--log-dir`, `--config`, `--simulate-obs`) with an optional JSON file. A token is mandatory.

### Frontend

- **Main process**: `BackendSupervisor` (spawn, health check by `System.Ping`, restart with `ExponentialBackoffPolicy`, graceful stop with a kill fallback) is built from small interfaces (`IProcessLauncher`, `IBackendClient`, `IBackoffPolicy`), so it is unit tested with fakes.
- **Security defaults**: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, CSP meta tag, navigation and `window.open` locked down, single-instance lock. The renderer only sees the typed `window.desktop` bridge.
- **Auth**: Electron generates a random port and token for each run and passes them to the backend. The backend rejects any WebSocket whose URL lacks the token (close code 4401), so other local web pages cannot drive it.
- **Renderer**: `IpcClient` (behind `IIpcClient`) is typed from the generated `CommandMap`/`EventMap`, with request timeouts and automatic reconnect with backoff. `ConnectionStore` (Pinia) holds the connection state, supervisor status and stats. Services are injected into stores through a Pinia plugin, not globals.
- **Theme**: PrimeVue 4 (Aura preset, pinned to the free 4.x line; 5.x needs a licence key) with a custom near-black and green preset in `Frontend/Source/Renderer/Theme/StudioPreset.ts`, plus Tailwind tokens in `tailwind.config.ts`. Controls are borderless.
- **Studio UI**: `Views/StudioView.vue` is a borderless widget grid: top bar (connection, Settings, Record, Go Live), Session, Stream Preview, Scenes, Sources and Audio Mixer cards. Dialogs for Add Scene, Add Source and an OBS-style Settings window (General, Stream, Output, Audio, Video, Hotkeys, Advanced) use PrimeVue `Dialog`. Stream, recording path and hotkeys take effect; the other pages are persisted to localStorage (the stream key is not) but not yet consumed by the backend. Icons come from `lucide-vue-next`. Motion uses GSAP through `MotionService` (widget reveal, list and toast enter/leave, settings page fades, badge pop); Settings → General → Animations switches it off and also disables CSS transitions via a `reduce-motion` class. Sources are owned by the backend (`Source.List`, `Source.GetProperties`, `Source.SetProperties`, `Source.SetFlags`): each kind advertises OBS-style property definitions (real monitor, window and camera lists on Windows, plus transform, crop and blending), and the renderer builds the Properties dialog from them. Properties are validated and stored, but only a libobs build would turn them into captured pixels. The native preview is an OS child window that paints above web content, so `PreviewCanvas` detaches it while a dialog is open.

## IPC protocol

Version `1`, JSON text frames over `ws://127.0.0.1:<port>/?token=<token>`.

```json
{ "version": 1, "id": "…", "type": "request",  "command": "Scene.Create", "payload": { "name": "Game" } }
{ "version": 1, "id": "…", "type": "response", "ok": true,  "payload": {} }
{ "version": 1, "id": "…", "type": "response", "ok": false, "error": { "code": "NotFound", "message": "…" } }
{ "version": 1, "type": "event", "event": "Stats.Updated", "payload": { "fps": 60, … } }
```

`Shared/Protocol/Protocol.json` defines enums, structs, commands (request and response) and events. `bun run protocol` generates:

- `Shared/Protocol/Generated/ProtocolTypes.ts`
- `Backend/Include/StreamStudio/Generated/ProtocolTypes.hpp`

Both are committed, so either side can be built alone. Change the schema, regenerate, and both sides fail to compile if they disagree. The generator only writes a file when its content changed, so unrelated builds are not invalidated.

Commands: `System.Ping`, `System.GetInfo`, `System.Shutdown`, `Scene.List/Create/Remove/Rename/Activate`, `Source.Add/Remove/List/GetProperties/SetProperties/SetFlags`, `Stream.Start/Stop`, `Recording.Start/Stop`, `Audio.List/SetVolume/SetMuted`, `Preview.GetInfo/Start/Stop` (the frames themselves arrive as binary messages on the separate frame socket).
Commands also cover `Audio.ListDevices` (real Windows capture endpoints, and for output only monitor endpoints, through Core Audio) and `Audio.SetDevice` (per mixer channel; the chosen device is remembered and re-applied on connect).

Events: `Stats.Updated`, `Stream.StateChanged`, `Scene.ListChanged`, `Audio.LevelsUpdated` (peak and RMS in dB per channel, 20 Hz; synthetic signal in the simulated gateway, `obs_volmeter` in the libobs gateway, which is not compiled here).

## Preview: options and trade-offs

The compositor output has to reach the Electron window on Windows. Options evaluated:

| Option | Latency | CPU/GPU cost | Robustness | Verdict |
| --- | --- | --- | --- | --- |
| Native window (a Win32 window hosting a libobs display, parented to or owned by Electron's window) | Lowest | Lowest | Poor in practice: Chromium composites the page on top of child windows, and an owned popup floats above the page, so any menu, dropdown or dialog over the preview has to hide it | Tried, then replaced |
| Shared GPU texture (D3D11 shared handle imported by Electron's offscreen/GPU path) | Low | Low | Fragile: depends on Electron/Chromium internals that change between releases | Not implemented |
| **Frame streaming** (libobs renders the main output, a hardware or software H.264 encoder compresses it, the backend sends the packets on a second, dedicated WebSocket, the renderer decodes them with WebCodecs and draws a canvas) | Low: x264 ultrafast at 1600x900 takes about 0.7 of one core | Moderate: 1 to 3 MB/s | Best. The preview is ordinary page content, so it can never cover or be covered wrongly | **Implemented** |

**Multistream.** Settings, Streaming holds a list of destinations (Twitch, YouTube, Kick or custom RTMP, RTMPS and SRT) that can be switched on and off. Go Live opens a modal with every enabled destination and its own fields (title and category for Twitch and Kick, title, description and visibility for YouTube) and then streams to all of them with one shared encode (`Stream.StartMulti`, up to eight destinations). Each destination reports its own state (`Stream.DestinationsChanged`), shown as chips in the preview footer; one failing destination does not stop the others. Stream keys stay in memory only. Verified against two local RTMP servers, also through the real UI. Linking platform accounts (to fetch stream keys and push titles and categories) is the next step.

**Development.** `bun run dev` builds the backend in Release (a Debug build of the backend is noticeably slower and made the preview stutter), starts the Vite dev server and restarts Electron when the main process or preload change; backend changes need a restart of `bun run dev`.

**Hall of mirrors.** Capturing the display that shows the preview makes the preview show itself endlessly (OBS has the same effect). The window is therefore excluded from capture with `setContentProtection` (Windows `WDA_EXCLUDEFROMCAPTURE`) while a Display Capture is visible (Settings, General, Hide from screen capture: Automatic, Always or Never). While it is hidden, screenshots of the window (Snipping Tool) are blocked too, so choose Never when you need one. It also keeps the stream key and settings dialogs off the stream.

**Shared texture path (default).** On Windows with the libobs gateway the preview does not encode anything: a main-rendered callback copies the canvas texture into a ring of four D3D11 textures created with NT shared handles, the handles are duplicated into the Electron main process, imported with Electron's `sharedTexture` API (Electron 45) and sent to the renderer, which draws them with `VideoFrame` straight onto the preview canvas at the displayed size (high quality smoothing). Over the frame socket the backend sends only a 10 byte signal per frame (kind 4, texture index, sequence). Measured here: command to visible pixel 31 ms median (the encoded path needed 50 ms), backend CPU 0.13 cores instead of 0.44, and full 1:1 quality with no chroma subsampling or compression artifacts. Changing the canvas size or fps recreates the textures (the renderer re-imports on `Video.Configure` with `previewReset`). If the import fails, or `STREAMSTUDIO_PREVIEW_MODE=FrameStream` is set, the encoded H.264 path below is used.

Flow: the renderer sends `Preview.Start` with width 1920 and 60 fps; the backend starts a custom `streamstudio_preview` libobs output and answers with the frame size. Encoders are tried in order `jim_nvenc`, `obs_x264`, `h264_texture_amf` (x264 is preferred over AMF because the AMF texture encoder on older Radeon cards added about 400 ms of latency, which made source dragging feel laggy, while x264 adds about 80 ms; software is capped at 1600 px wide, ultrafast, zero latency, one keyframe per second, CBR sized from resolution and fps); if none starts, a raw RGBA video callback is the fallback. The frames use their own WebSocket server (`--frame-port`, same auth token) on purpose: IXWebSocket fragments large messages without a lock across the fragments and shares one compression buffer per connection. Per-message deflate is disabled on both servers and every text send is serialised. Wire formats on the frame socket: raw `[1][width u32 LE][height u32 LE][RGBA]`; H.264 `[3][flags u8, bit 0 = keyframe][timestamp us u64 LE][Annex-B data, keyframes prefixed with SPS/PPS]`. `FrameBroadcaster` keeps only the latest raw frame; encoded packets go through a bounded queue and, on overflow, are dropped until the next keyframe. The renderer converts the Annex-B packets to AVCC with an `avcC` description (this Electron build ignores the Annex-B config flag), decodes with a WebCodecs `VideoDecoder` (hardware preferred, low latency), coalesces output into `requestAnimationFrame` and draws it with `drawImage`, closing every `VideoFrame`. Measured here (Radeon RX 470, 3440x1440 display capture): 60 draws per second at 1920x1080. `Preview.Stop` ends the stream. The simulated gateway produces an animated raw test pattern through the same socket.

All source kinds in the Add Source list run on real libobs, including Browser (the `obs-browser` plugin with CEF; it needs `Qt6Core/Gui/Widgets` and `obs-frontend-api`, which `ObsRuntime` stages next to the other OBS DLLs). Verified with pixel statistics: display, window, image, text, media, colour and browser sources render; game capture needs a running game and camera capture needs a camera.

Output and Video settings are applied by the backend (`Output.Configure`, `Video.Configure`, sent on connect, before every start and 0.4 s after a settings change): encoder (Automatic tries NVENC, AMF, x264 and falls back when one cannot start), audio bitrate, keyframe interval, recording container and quality, reconnect policy, canvas resolution, output resolution with the chosen downscale filter, and fps. Reconnecting uses libobs' own output reconnect (the UI shows Reconnecting and Live again) and falls back to Failed when the retries run out or reconnecting is off. Video settings are refused while streaming or recording and restart the preview. Recordings go to the chosen folder (relative folders live in Videos) as `<timestamp>.<format>`. Verified against a minimal local RTMP server (connect, publish, 2 s keyframes, audio, drop and reconnect) and with real recordings at 1280x720 per encoder.

Layout: the Stream Preview takes the space and is always shown at the canvas aspect ratio (letterboxed like in OBS), so resizing the window never crops or distorts it. In wide windows (aspect 16:10 and up) Scenes, Sources and the Audio Mixer sit in a column on the right and the session stats (uptime, fps, bitrate, dropped frames, CPU) in the preview footer; in narrower windows they move into a dock under the preview with the mixer strips side by side. The preview scaling default is now Fit.

Performance: the preview encodes at the size it is shown at (the displayed width times the pixel ratio, in 160 px steps, 640 to 1920) and pauses completely while the window is hidden or covered; the x264 preview is limited to two threads and the backend runs at above normal priority. Recordings use constant quality (CRF for x264, CQP for AMF and NVENC, 20 or 16) instead of a fixed bitrate. On the 4 core development machine this took the stuttering recording case (x264 recording plus preview) from a 99% CPU load with 64 ms draw gaps to about 77% with 29 ms gaps, and the preview alone from 0.74 to 0.46 backend cores.

Scenes, sources (settings, transform, flags, order), audio devices and the per-scene mixer are saved automatically (1 s after the last change and on exit) and restored at startup by `SceneCollectionService`. The file lives in the Electron user data folder (`--data-dir`), is encrypted with Windows DPAPI for the current user (plus app specific entropy, a tamper check built into the blob), written atomically with a `.bak` copy, and the folder is limited to the owner and SYSTEM. Loading treats the file as untrusted: size, version, counts and name lengths are validated, and anything unreadable is ignored. The stream key is never saved. DPAPI protects against other users, other machines and copied files, not against malware running as the same Windows user.

Audio devices: the Desktop Audio list shows every playback device (speakers, headphones, virtual Sonar or Arctis outputs, HDMI), except virtual microphone outputs, and starts with the system default labelled with its real name. The system default is what normally carries the sound you hear, so it is the default choice; the earlier monitor-only list left Desktop Audio on an HDMI output that carried nothing. The device choice is saved with the scene collection only (collections written before this change ignore the saved playback device).

New sources start in the centre of the canvas. The Sources list reorders by drag and drop (or Move Up/Down/Top/Bottom in the context menu) through `Source.SetOrder`. Each Audio Mixer strip has a speaker (mute), a headphone and a gear button; the gear opens the channel's audio settings (device, delay and the voice filters). The mixer also has a headphone button per channel (`Audio.SetMonitoring`, libobs monitoring on the default device) and keeps volume, mute and monitoring per scene (`SceneAudioProfiles`): a new scene starts from the active scene's levels and switching scenes restores each scene's own mix.

Sources can be selected, moved and resized directly in the preview like in OBS: `PreviewOverlay` draws the selected source box with eight handles on top of the canvas, clicking picks the topmost visible source, corner handles keep the aspect ratio (Shift stretches), dragging snaps to the canvas edges and centre (Alt disables snapping). The backend serves the boxes with `Source.GetLayout` and applies a rectangle with `Source.SetGeometry` (scale, or bounds when a bounding box is set, plus position by alignment); locked and rotated sources are outline only. The red box is clamped to the preview, so its edges stay visible when a source extends past the canvas. `STREAMSTUDIO_PREVIEW_ENCODER` forces one encoder id for diagnostics.

Settings → Video → Preview scaling picks `Fill` (default, covers the whole preview and crops the edges that do not fit) or `Fit` (whole canvas, letterboxed); both are plain CSS `object-fit` on the canvas.

## Linked accounts (Twitch, YouTube)

Settings, Streaming shows an Account row for Twitch and YouTube destinations. Connect starts the sign-in: for Twitch an in-app window opens, for YouTube the Google page opens in your browser and the app picks up the answer on its own (nothing to type); if no Desktop client id is configured, YouTube falls back to the device code flow where the app shows a code to enter. Once linked, the stream key and server are fetched automatically at Go Live, the title and category are pushed to the platform, and no key needs to be typed. Twitch categories are searched live in the Go Live dialog. For YouTube a stream and a broadcast (auto start, auto stop) are created and bound with the chosen visibility.

Release builds bundle your `oauth.local.json` as the default sign-in configuration (`bun run package` copies it into `resources/oauth.default.json`, git-ignored), so people who download the installer can press Connect without setting anything up. A file in the user data folder still wins, which lets anyone use their own client IDs. Anything inside a distributed app can be extracted, so only put client IDs there that are meant for public apps: the Twitch client must be a public client without a secret, and the Google secret is treated as non-confidential by Google for installed apps.

Setup for development: copy `oauth.local.example.json` to `oauth.local.json` (git-ignored) next to this README and fill in the client IDs (Twitch needs only the client ID, Google needs the `desktopClientId` for the browser sign-in and optionally the older `clientId`; the secrets live on the gateway, `clientSecret` is only for developing without it). The file is looked up via `STREAMSTUDIO_OAUTH_FILE`, the user data folder, then the project folder. Tokens are stored encrypted with the OS (Electron safeStorage, DPAPI on Windows) in the user data folder and never reach the renderer.

### Sign-in gateway

Google needs the client secret for the code exchange and for refreshing, and a secret inside an installer can be read by anyone. So the app ships only the public client ids. The YouTube token exchange and refresh go to `https://updates.strmstudio.hu/api/youtube/token` and `/refresh` (device flow) and `/api/youtube/desktop/token` and `/desktop/refresh` (browser sign-in), a small Node service (`Server/`, built with `bun run build` to `Server/Dist/Gateway.mjs`) that adds the secret and forwards the request to Google.

- It listens on 127.0.0.1 only; nginx proxies the two paths with a request limit per address. It accepts only JSON posts under 4 KB with a device code or refresh token in a strict format, and returns only the standard token fields. It logs the method, path and status, never a body.
- The secret lives in `/etc/streamstudio/gateway.json` on the server (readable by root and the service user only). The service runs as the `ssgateway` system user with systemd sandboxing.
- Device sign-in allows only the `youtube` scope; Google rejects `youtube.force-ssl` there.
- Twitch works like OBS: the app opens Twitch's own sign-in page in an in-app window (separate throwaway session), the redirect to `http://localhost` is caught before it loads, and the code is exchanged at `/api/twitch/token` (refresh at `/api/twitch/refresh`). The Twitch app must be a Confidential client with `http://localhost` as its redirect URL; its secret sits in the `twitch` section of `gateway.json`, next to `youtube`.
- YouTube signs in through the system browser, because Google refuses sign-in inside embedded windows. The app listens on a random `127.0.0.1` port (`LoopbackRedirect.ts`), sends the user to Google with a Desktop type client and PKCE, and the gateway adds the secret (`youtubeDesktop` section of `gateway.json`) on the code exchange and on refresh. The Desktop client id goes into `oauth.local.json` as `youtube.desktopClientId`. Without it the app uses the device code flow.
- A client secret in `oauth.local.json` (developer machines) still works and is then used directly. `Frontend/Scripts/StageOauth.ts` never copies a secret into a build.

## Languages

Settings, General, Language switches the whole app between English (default), Magyar, Français, Deutsch, Español, Italiano, Português, Polski, Türkçe, Русский, 日本語, 한국어 and 简体中文. The choice applies as soon as OK is pressed and is also used by the native windows (update prompt, quit confirmation, tray menu), which read it from `language.json` in the user data folder at startup.

How it works: the English text is the key. Code and templates write `t('Go Live')` or `t('Version {version} is ready', { version })`; `Frontend/Source/Common/Locales/<Language>.ts` maps English text to the translation, and a text without an entry falls back to English. A test checks that every translation keeps the placeholders of its English text. Backend error messages stay in English.

## Automatic settings

Settings, General, Run Auto Settings measures the computer and the connection and fills in the output settings. It reads the processor threads, memory, graphics vendor and display size, then runs an upload test against the nearest Measurement Lab (M-Lab NDT7) server, about eight seconds, with the throughput and round trip time measured by the server and the first 1.5 seconds ignored as warm-up. If a server does not answer it tries the next of three. M-Lab publishes the results, including the IP address, as open data. The bitrate is the measured upload times a safety share (70 percent, less on a jittery line) divided by the number of enabled destinations, capped by the lowest platform limit. Resolution and frame rate are the lower of what the bitrate and the hardware can carry. The result is shown as a before and after table and nothing changes until you apply it and press OK.

## Installer

`bun run package` builds the backend, the app and then `Installer/Release/StreamStudio-Setup-<version>.exe`, a single branded setup program (Electron and Vue, same look as the app). It has a welcome screen, install folder and shortcut options, a progress screen and a finish screen. Run again on a machine that has the app and it offers update, repair and uninstall.

How it works:

- The program files are a zip appended to the end of the setup exe. The installer reads it in place, extracts into `<folder>.installing`, then swaps it into place, so a failed update keeps the old version.
- It installs per user (default `%LOCALAPPDATA%\Programs\StreamStudio`), needs no administrator rights, and refuses system folders, drive roots and folders that already hold other files. A folder is only ever removed if it carries the `StreamStudio.install.json` marker.
- It writes shortcuts and an Apps and features entry under `HKCU`. The uninstall command is `StreamStudio.exe --uninstall`, which loads the same wizard from `resources/Uninstaller`, so no second copy of the installer is stored.
- Uninstall can optionally delete settings, scenes and connected accounts.
- Silent mode for scripts and tests: `StreamStudio-Setup-<version>.exe --silent --dir=<folder> --no-desktop-shortcut --no-start-menu --no-launch --log=<file>`, and `StreamStudio.exe --uninstall --silent [--remove-data]`.
- `bun Scripts/MakeIcon.ts` in `Installer/` regenerates the icon and splash from `Assets/*.svg`.

## Automatic updates

The installed app checks `https://updates.strmstudio.hu/latest.json` (Settings, General, Updates) about 45 seconds after start and then every six hours, and downloads only the parts that changed. A portable or development run never updates itself: it needs the `StreamStudio.install.json` marker next to the exe.

Parts (`Installer/Scripts/Components.ts`): `app` (`resources/app.asar`, about 15 MB zipped), `backend` (`resources/Backend`, about 200 MB zipped) and `uninstaller`. A part is identified by a content hash, so a part that did not change between two versions is never downloaded again. The Electron runtime itself is not updated in place: if it changes, the manifest differs in `runtime` and the app offers the full installer instead.

Trust model:

- `latest.json` is signed with an Ed25519 key. The private key lives only on the release machine (`%USERPROFILE%\.streamstudio\update-signing.pem`, outside the repository); the public key is compiled into the app (`Main/Updates/UpdatePublicKey.ts`). A manifest with a bad signature is ignored.
- Every part has a SHA-512 and a size in the signed manifest and is checked while downloading. Install paths in the manifest must stay under `resources/` and may not contain `..`.
- The server only ever hosts files. It holds no key, so a compromised server cannot publish an update.
- If the server is down the app keeps working and tries again later.

Applying: the app downloads to `%LOCALAPPDATA%\StreamStudio-Updates`, verifies, and on "Restart and update" starts a hidden PowerShell script and quits. After the app and backend have exited the script moves each target to `*.old`, unpacks the new part, writes `resources/components.json` and relaunches the app. If anything fails it puts the old files back and the app reports it on the next start. The script uses the Windows `tar.exe`, or .NET zip extraction when the path has accented letters (`tar.exe` cannot open those).

Releasing a version:

1. `bun Installer/Scripts/GenerateUpdateKey.ts` once (writes the private key outside the repository and the public key into the source). Back the private key up.
2. Raise `version` in `Frontend/package.json` and run `bun run package`.
3. `bun Installer/Scripts/Release.ts --notes "What changed"` (add `--installer-url https://...` for the download page). This writes `Installer/Release/Updates/` with `latest.json`, `latest.json.sig` and the changed part zips. Upload that folder to the update server with `bun Installer/Scripts/Publish.ts` (scp over the key `~/.ssh/streamstudio_vps` to `/srv/streamstudio-updates`; the part zips go first, then the signature and manifest are swapped in with `mv`, and the script fetches the manifest back over https and checks its signature and file sizes). The server is an nginx site for `updates.strmstudio.hu` (Let's Encrypt via certbot, GET and HEAD only, request and connection limits per address).

For testing, `STREAMSTUDIO_UPDATE_URL=http://127.0.0.1:<port>/` points the app at a local server (plain http is accepted only for localhost).

## Xbox console as a source

Settings, Xbox signs in with a Microsoft account (device code, same flow as Twitch), lists the consoles on the account and lets you add one with Add Source, Xbox Console. It is the same remote streaming that the Xbox app and xbox.com use, so no capture card is needed. The picture is limited to what that service sends (up to 1080p, already compressed).

How it works:

- The main process (`Main/Xbox`) signs in with `xal-node`, asks the Xbox service to start a home streaming session for the chosen console, and relays the WebRTC offer, answer and candidates. Tokens are stored encrypted (safeStorage) and never reach the renderer or the page.
- A small loopback server (127.0.0.1, port 47993, falls back to a free port) serves the player page from `Dist/XboxPlayer`. It checks the Host header, only accepts JSON posts and sends a strict content policy.
- An Xbox source is a normal libobs browser source that loads `http://127.0.0.1:47993/xbox/player?console=<id>&quality=<720|1080>`. The page runs the WebRTC peer connection (H.264 video, Opus audio, the chat, control, input and message data channels) and the browser source captures its picture and sound. Audio is routed through StreamStudio.
- The source stops its session when it is hidden, and the page reconnects on its own if the link drops.

The protocol handling follows the MIT licensed Greenlight project (github.com/unknownskl/greenlight), see `THIRD_PARTY_NOTICES.md`. This is not an official Microsoft feature and can break when Microsoft changes the service.

## Getting libobs

Nothing has to be installed or built by hand. By default `bun run setup` (and every build) runs `Scripts/ObsSdk.ts`, which downloads the official OBS Studio release (a pinned version, checked against a SHA-256, about 260 MB on the first run) and builds `ThirdParty/Obs` (git-ignored) from it: the runtime, the libobs headers, a minimal `obsconfig.h` and an `obs.lib` generated from the exports of `obs.dll`. The backend links that, and `Scripts/ObsRuntime.ts` stages the runtime into `Frontend/Resources/Backend`, so the installer carries every OBS file and the finished app needs no separate OBS. To change the OBS version, edit the version and both hashes in `ObsSdk.ts` and delete `ThirdParty`.

Other ways to point the build at libobs:

1. **An OBS Studio checkout you built yourself.** Build OBS Studio as its docs describe into `build_x64`, then put its location in `obs.local.json` (git-ignored) next to `package.json` (a path that does not exist is ignored and the bundled SDK is used):
   ```json
   { "obsDirectory": "C:/path/to/obs-studio" }
   ```
   or set the `STREAMSTUDIO_OBS_DIR` environment variable. `bun run build` then passes `-DSTREAMSTUDIO_OBS_DIR` to CMake, links `obs.lib` and stages the runtime (the DLLs, the plugins this app uses and `data/libobs`) into `Frontend/Resources/Backend`. The staged layout mirrors OBS 33 (`bin/64bit`, `core/<plugin>`, `data/libobs`) and the backend exe lives in `bin/64bit`.
2. **An installed SDK**: `cmake --install` OBS, then `cmake --preset windows-release -DCMAKE_PREFIX_PATH=<prefix>`. This route only configures the build; stage the runtime yourself.

`STREAMSTUDIO_LIBOBS_MODE` is `AUTO` (default: use libobs if found, otherwise warn and use the simulated gateway), `ON` (fail if missing) or `OFF`. Pass `--simulate-obs` at runtime to force the simulated gateway.

The backend reports `obsAvailable` through `System.GetInfo`. Source property schemas come straight from libobs (`obs_source_properties`), with the transform, crop and blending controls added on top. The Browser source uses the CEF-based `obs-browser` plugin from the bundled OBS runtime, which is staged next to the other plugins.

## GPL v2 implications of linking libobs

libobs is licensed under the **GNU GPL v2 or later**. This is a summary, not legal advice; have counsel review before distributing.

- **The backend becomes a GPL work.** Linking `libobs` into `StreamStudioBackend.exe` makes the combined program a derivative under the GPL. If you distribute that binary, you must offer the complete corresponding source of the backend (including your own code) under GPL-compatible terms, and keep the license notices. Internal use without distribution does not trigger this.
- **Bundled OBS components carry their own licenses.** x264 (GPL), FFmpeg (LGPL or GPL depending on build) and other `obs-deps` pieces apply to anything you ship alongside libobs.
- **The Electron frontend is a separate program.** It talks to the backend over a socket using a documented protocol, which the FSF treats as separate programs unless the two are tightly coupled. That boundary is why the process split also helps license hygiene. Shipping both in one installer is an aggregate. The frontend can stay under a different license as long as it does not link GPL code, but the GPL source obligation still covers the backend. Do not move GPL code into the frontend.
- **Other dependencies** are permissive: nlohmann/json (MIT), IXWebSocket (BSD-3), GoogleTest (BSD-3), Electron/Vue/Pinia/Tailwind (MIT).
- If the GPL does not suit your distribution plans, the realistic alternative is to drive a separately installed OBS Studio over obs-websocket instead of linking libobs.

## Known limitations

- Windows only. The backend uses Win32 for the parent watcher, the stats sampler and the device enumeration.
- `std::expected` needs C++23, so the backend builds with `/std:c++latest` semantics (CMake `CXX_STANDARD 23`) rather than strict C++20.
- The first backend startup takes about a second before the socket listens. The supervisor polls for it, so this does not show in the UI, but external clients should retry.
- The UI can take a moment to notice a hard-killed backend before it flips to disconnected; the reconnect loop then recovers on its own.
- Packaging produces an unsigned `win-unpacked` directory with the default Electron icon. Code signing, an installer target and an app icon are not set up.
