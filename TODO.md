# StreamStudio — review findings and backlog

Written after a deep, read-only review of the whole codebase (Backend, Frontend Main,
Frontend Renderer) on 2026-11-14. Each item cites the file(s) it was found in. The 7 critical
items and the recording-path hardening (originally listed under High/TODO) were fixed the same
day — marked **FIXED** below, with the regression test that proves it. Everything else is still
open.

## Bugs, ranked by how much damage they can do

### Critical — data loss, crash risk, or a broken core flow

1. **FIXED.** Typing a stream key is impossible in the Go Live dialog for any destination that
   isn't account-linked (custom RTMP/SRT, or Twitch/Kick/YouTube without OAuth).
   `Frontend/Source/Renderer/Components/Dialogs/StartStreamDialog.vue:249-266` — the key field was
   shown with `v-if="destination.key.trim() === '' && !accounts.isLinked(...)"`. The moment the
   user typed one character, the condition became false and Vue unmounted the field. Fixed by
   dropping the self-referential part of the condition, matching `Components/Settings/StreamPage.vue`.

2. **FIXED.** Stopping a stream or a recording released the OBS output before it had actually
   finished stopping. `Backend/Source/Obs/LibObsGateway.cpp` — `StopStream` and `StopRecording`
   called `obs_output_stop()` (asynchronous) and immediately released the output, without waiting
   for the "stop" signal. Fixed with a shared `WaitForOutputsToStop` helper that connects a
   one-shot "stop" signal handler, waits up to 5 seconds, and force-stops if the signal never
   arrives, before any `Reset()`/release happens. Verified against the real packaged app: 3
   record/stop cycles each produced a clean, ffmpeg-validated `.mkv` (previously `Stop` returned
   in ~4ms with no wait at all; now ~280ms, matching the real teardown time), and 5 rapid
   stream start/stop/start cycles against a refused connection completed with no hang, no crash,
   connection still alive throughout.

3. **FIXED.** The app never actually auto-reconnected a real stream.
   `Backend/Source/Obs/LibObsGateway.cpp` (`EmitStreamEvent`/`HandleOutputStop`) hard-coded
   `retriesExhausted = true` on every stream-stop event, so `StreamOutputManager`'s app-level
   reconnect worker (which only runs when `!event.retriesExhausted`) was dead code against the
   real gateway. Fixed by computing it from the actual `obs_output` stop code: only
   `OBS_OUTPUT_CONNECT_FAILED` and `OBS_OUTPUT_DISCONNECTED` (the two genuinely
   network-recoverable codes) now report `retriesExhausted = false`, so a real dropped connection
   now reaches the reconnect worker the same way `SimulatedObsGateway`'s test double always did.

4. **FIXED.** A missing scene-collection file silently discarded a good backup instead of
   restoring it. `Backend/Source/Storage/SecureFileStorage.cpp` — `Read()` returned success with
   `nullopt` whenever the primary file was simply absent, without ever trying `.bak`. Fixed:
   `Read()` now only short-circuits when the primary both succeeds *and* has a value; otherwise it
   falls through to the backup, exactly like the existing tamper-recovery path already did.
   Covered by a new test, `SecureFileStorageTests.FallsBackToTheBackupWhenThePrimaryIsMissing`.

5. **FIXED.** A collection that saved fine could become completely unreadable on the next launch.
   `Backend/Source/Collections/SceneCollectionService.cpp` enforces a max name length (256 bytes),
   max scene count (200) and max sources per scene (500) only when *restoring*; nothing stopped
   creating them in the first place. Fixed by sharing those same limits
   (`Backend/Include/StreamStudio/Scenes/CollectionLimits.hpp`) and enforcing them in
   `SceneManager::Create/Rename`/`Validated` and `SourceManager::Add/Rename`, so the normal
   `InvalidPayload` error now happens at creation time instead of silent data loss at the next
   restart. Covered by new tests in `SourceTests.cpp` and `CommandDispatcherTests.cpp`.

6. **FIXED** (hardening; see also the High-priority entry below, now folded in here).
   Any IPC client could make the backend write to an arbitrary path on disk via `Recording.Start`.
   `Backend/Source/Streaming/RecordingManager.cpp` now rejects network (UNC) paths, any path
   containing a literal `..` segment, and any extension outside the formats OBS can actually mux
   (`.mkv`, `.mp4`, `.mov`, `.flv`, `.ts`) — all checked before any directory is created or OBS is
   touched. Covered by the new `Backend/Tests/RecordingManagerTests.cpp`. (The same unvalidated-path
   pattern still applies to `Path`-type source properties — see `Backend/Source/Sources/SourcePropertyCatalog.cpp:385-388` — not fixed here.)

7. **FIXED.** Cancelling or relinking an Xbox sign-in while an old device-code poll was still
   outstanding could wipe a different, currently-linked Xbox account's tokens.
   `Frontend/Source/Main/Xbox/XboxAuth.ts` — the poll's success callback called
   `this.store.removeAll()` whenever its own generation no longer matched the current one, instead
   of just discarding its own stale result. Fixed by snapshotting the token in place *before* the
   poll starts and, on a stale resolution, rebuilding the store from that snapshot (and
   re-persisting it to the vault) instead of wiping everything. Covered by a new test in
   `Tests/Xbox.test.ts` (`XboxAuth generation race`), confirmed to fail against the old code and
   pass against the fix.

### High

8. **A downscale-filter-only change to the video settings is accepted but never actually applied.**
   `Backend/Source/Obs/LibObsGateway.cpp:2040-2060` (`ConfigureVideo`) — the "nothing changed" fast
   path compares width/height/fps but not the downscale filter, so changing only the filter stores
   the new setting but skips `obs_reset_video`, leaving the live canvas using the old filter until
   something else forces a real reset.

9. **Two voice-filter defaults/ranges don't match the real OBS plugins they wrap** (medium
   confidence — worth checking against the exact vendored libobs version).
   `Backend/Source/Audio/AudioFilterCatalog.cpp:11-26` — Noise Gate's thresholds are clamped to
   -60..0 dB where the real `noise_gate_filter` allows -96..0 (so a legitimate low threshold is
   rejected as "out of range"); the Compressor's default ratio is 4.0 where the real
   `compressor_filter` default is 10.0.

10. **A staged update isn't re-checked for tampering right before it's applied.**
    `Frontend/Source/Main/Updates/ApplyUpdate.ps1` extracts a component zip based only on
    `Test-Path`; the Ed25519 signature and per-file SHA-512 are only checked once, at download
    time, into `%LOCALAPPDATA%\StreamStudio-Updates` — a folder writable by anything else running
    as the same Windows user. Between "update downloaded, waiting for Install" and the user
    actually clicking it (which can span a restart), nothing stops that staged file from being
    swapped.

11. **A backend that keeps crashing on every restart never tells the user it's unrecoverable.**
    `Frontend/Source/Main/BackendSupervisor.ts` — `SupervisorState` has a `'Failed'` state in the
    contract (`Source/Common/BridgeContract.ts:15`) but the supervisor never publishes it; a
    crash-looping backend (corrupted install, missing DLL) just restarts forever with backoff
    capped at 15s, and the UI has no way to show "this isn't going to recover" versus normal
    startup jitter.

12. **The volume slider can silently drift from what the backend actually has.**
    `Frontend/Source/Renderer/Stores/AudioStore.ts` — `setVolume` is the one channel action that
    updates state optimistically but never rolls back on a failed `Audio.SetVolume` request (every
    sibling action — mute, monitoring, sync offset, device — does roll back). If the request fails,
    the fader stays wherever the user dragged it with no resync.

13. **Every "Go Live" to YouTube leaves one more orphaned broadcast on the account** (already a
    known item in `HANDOFF.md`). `Frontend/Source/Main/Accounts/ProviderClients.ts:453-505` —
    `YouTubeClient.prepare()` always creates a new `liveBroadcast`, never reuses or cleans up one
    from an earlier attempt.

### Medium

14. Rapid changes to two dropdown ("List") fields in the Properties dialog can race and make an
    earlier change appear to silently revert: no request-sequencing guard on
    `Frontend/Source/Renderer/Components/Dialogs/SourcePropertiesDialog.vue`'s `setValue`, unlike
    `StartStreamDialog.vue`'s category search, which already guards the same class of race with a
    token. This is the exact code path recently touched for the camera-resolution fix.
15. A fast disconnect-then-reconnect of the IPC or frame socket can leave a second, independent
    connection pending while the app thinks only the new one exists.
    `Frontend/Source/Renderer/Services/IpcClient.ts` / `FrameClient.ts` — `connect()`'s re-entry
    guard doesn't account for a still-pending async `open()` from a disconnect that happened a
    moment earlier. Moderate confidence; a concrete real-world trigger wasn't nailed down.
16. "Add Scene"'s suggested name can already exist (e.g. after deleting "Scene 2" from
    1/2/3, the next default is "Scene 3", which still exists), and hitting Enter without editing
    fails with a raw backend error. `Frontend/Source/Renderer/Components/Dialogs/AddSceneDialog.vue:12`
    — contrast with `AddSourceDialog.vue`, which does scan for a free name.
17. If starting an Xbox streaming session throws for any reason other than the three explicitly
    handled ones, the console-side session is left running with no local handle to close it later.
    `Frontend/Source/Main/Xbox/XboxService.ts:191-244`.
18. `Frontend/Source/Main/Diagnostics/Report.ts` redacts stream keys/tokens by pattern (rtmp URLs,
    32+ character strings); a short secret wouldn't be caught before the log tail is copied, despite
    the report's own text claiming otherwise.
19. `importPreviewSurface` (`Frontend/Source/Main/PreviewSurfaceHost.ts`, exposed through the
    preload bridge) imports renderer-supplied numeric handles as literal OS resource handles with
    no validation that they came from the backend. Only matters if the renderer's own JS is ever
    compromised, which this review did not check for, but it's a stronger-than-usual primitive to
    expose across the context-isolation boundary.
20. The simulated and real OBS gateways disagree on what happens when the active scene is removed
    (`SimulatedObsGateway` auto-promotes another scene to active; `LibObsGateway` clears the active
    scene to none) — code or tests written against one will not hold against the other.
21. `ReconnectPolicy`'s backoff never actually grows: `Backend/Source/Streaming/OutputSettingsService.cpp:59-62`
    sets `maxDelay` equal to `initialDelay`, so `DelayForAttempt`'s doubling loop
    (`Backend/Source/Streaming/ReconnectPolicy.cpp:9-18`) exits before it can double. Currently
    moot because of item 3 above, but a separate, real bug in the policy wiring.
22. `Frontend/Source/Renderer/Views/StudioView.vue` disposes the scenes/audio/output/connection
    stores on unmount but never the accounts/Xbox/updates stores, which also subscribe to events in
    their own `initialize()`. Not a live leak today (StudioView is never actually remounted), but a
    real asymmetry that would start leaking duplicate subscriptions the day that changes.

### Low / cosmetic

- `StartPreviewCapture` (`Backend/Source/Obs/LibObsGateway.cpp:2111-2113`) computes height from the
  requested width before rounding the width down to even, so the returned preview size can be
  very slightly off the true aspect ratio.
- `SecureFileStorage::Write` (`Backend/Source/Storage/SecureFileStorage.cpp:131-160`) doesn't clean
  up the temp file if the final rename fails.
- The Properties dialog's "Transform", "Crop" and "Blending" tab labels have no entry in any of the
  12 non-English locale catalogs, so every non-English user sees them in English (most other
  strings, including recently-added ones, are translated correctly).
- No check stops the same key combination from being assigned to two different hotkey actions in
  Settings → Hotkeys.
- `BridgeRegistrar.dispose()` never releases held shared-texture handles on quit (the OS reclaims
  them on process exit anyway, so low impact).

## TODO — missing or incomplete functionality

- Real multi-platform live streaming test, end to end, has still never been done (Twitch, YouTube,
  Kick, custom RTMP/SRT) — already called out in `HANDOFF.md`, and more urgent now given items 2
  and 3 above.
- Output/Video configuration and the list of stream destinations are not part of the saved scene
  collection, so they don't survive a backend restart the way scenes/sources/audio do.
- Enforce the same name-length/scene-count/sources-per-scene limits at `Scene.Create`/`Source.Add`
  time that the collection validator already enforces at restore time (turns bug #5 into a normal
  validation error instead of silent data loss).
- The same path hardening `Recording.Start` now has (no UNC, no `..`, allow-listed extensions)
  for `Path`-type source properties (local media files, browser source local file).
- Clean up or reuse a YouTube `liveBroadcast` from a previous attempt instead of creating a new one
  every time `Go Live` is pressed.
- A real "permanent failure" state for the backend supervisor, surfaced to the user, instead of an
  unbounded restart loop with no terminal state.
- Re-verify the staged update's signature/hash immediately before `ApplyUpdate.ps1` extracts it, not
  only at download time.
- A startup-time check for a half-applied update (today a power loss mid-apply relies entirely on
  that one attempt's own try/catch rollback).
- `noise_suppress_filter_v2`'s `nvafx` method (NVIDIA-accelerated) isn't offered, only `rnnoise`/`speex`.
- No confirmation before deleting a scene or a source (both irreversible); no undo for either.
- No duplicate-hotkey detection/warning in Settings → Hotkeys.
- GPU usage stat reads 0% on the development machine (known, `README.md`).
- Window, game and camera capture, and several filters, were added through the generic property
  pipeline but have never each been exercised one by one on real hardware (known, `README.md`/`HANDOFF.md`).
- Google's consent-screen verification for users outside the test list is still pending (known,
  `HANDOFF.md`); the once-pasted Desktop client secret should still be rotated.
- Diagnostics report redaction could key off known stored secrets directly, not only a length/URL
  heuristic.
