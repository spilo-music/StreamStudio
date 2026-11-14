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

8. **FIXED.** A downscale-filter-only change to the video settings was accepted but never actually
   applied. `Backend/Source/Obs/LibObsGateway.cpp` (`ConfigureVideo`) — the "nothing changed" fast
   path compared width/height/fps but not the downscale filter. Fixed by also comparing
   `current.scale_type` against the requested filter in that check.

9. **FIXED.** Two voice-filter defaults/ranges didn't match the real OBS plugins they wrap.
   `Backend/Source/Audio/AudioFilterCatalog.cpp` — Noise Gate's thresholds were clamped to -60..0
   dB where the real `noise_gate_filter` allows -96..0 (so a legitimate low threshold was
   rejected as "out of range"); the Compressor's default ratio was 4.0 where the real
   `compressor_filter` default is 10.0. Both corrected; covered by two new tests in
   `AudioFilterTests.cpp`.

10. **FIXED.** A staged update wasn't re-checked for tampering right before it was applied.
    `Frontend/Source/Main/Updates/ApplyUpdate.ps1` extracted a component zip based only on
    `Test-Path`, trusting the one-time check done at download time into
    `%LOCALAPPDATA%\StreamStudio-Updates` — a folder writable by anything else running as the same
    Windows user. Fixed: `plan.json` now also carries each component's `size` and `sha512`
    (`UpdateService.ts`), and `ApplyUpdate.ps1` re-checks both with `Get-FileHash` immediately
    before extracting, failing (and rolling back, via the existing catch path) on a mismatch.
    Covered by an extended assertion in `Updates.test.ts`; the `.ps1` was parse-checked with
    PowerShell's own parser.

11. **FIXED.** A backend that kept crashing on every restart never told the user it was
    unrecoverable. `Frontend/Source/Main/BackendSupervisor.ts` — `SupervisorState` has a `'Failed'`
    state in the contract but the supervisor never published it. Fixed: a new
    `consecutiveFailures` counter (reset only once a run stays up for `stableUptimeMs`) now
    publishes `'Failed'` and stops auto-restarting after `maxConsecutiveFailures` (default 5,
    configurable) unstable runs in a row. Covered by a new test in `BackendSupervisor.test.ts`.

12. **FIXED.** The volume slider could silently drift from what the backend actually has.
    `Frontend/Source/Renderer/Stores/AudioStore.ts` — `setVolume` was the one channel action that
    updated state optimistically but never rolled back on a failed `Audio.SetVolume` request.
    Fixed to capture and restore the previous value on error, matching every sibling action.

13. **FIXED.** Every "Go Live" to YouTube left one more orphaned broadcast on the account (already
    a known item in `HANDOFF.md`). `Frontend/Source/Main/Accounts/ProviderClients.ts` —
    `YouTubeClient.prepare()` always created a new `liveBroadcast`. Fixed: it now lists the
    account's upcoming broadcasts first and reuses (updates via `PUT`) one that is still
    `created`/`ready`/`testStarting`/`testing` instead of creating a new one every time; only
    creates fresh when none is reusable. Covered by three new tests in
    `Tests/YouTubeBroadcastReuse.test.ts`.

### Medium

14. **FIXED.** Rapid changes to two dropdown ("List") fields in the Properties dialog could race
    and make an earlier change appear to silently revert: no request-sequencing guard on
    `Frontend/Source/Renderer/Components/Dialogs/SourcePropertiesDialog.vue`'s `setValue`. Fixed
    with the same kind of token `StartStreamDialog.vue`'s category search already used: a stale
    response (one whose request is no longer the latest) is now ignored instead of overwriting
    `draft`/`saved` with outdated data.
15. A fast disconnect-then-reconnect of the IPC or frame socket can leave a second, independent
    connection pending while the app thinks only the new one exists.
    `Frontend/Source/Renderer/Services/IpcClient.ts` / `FrameClient.ts` — `connect()`'s re-entry
    guard doesn't account for a still-pending async `open()` from a disconnect that happened a
    moment earlier. Moderate confidence; a concrete real-world trigger wasn't nailed down. Not
    fixed.
16. **FIXED.** "Add Scene"'s suggested name could already exist (e.g. after deleting "Scene 2" from
    1/2/3, the next default was "Scene 3", which still existed), and hitting Enter without editing
    failed with a raw backend error. `Frontend/Source/Renderer/Components/Dialogs/AddSceneDialog.vue`
    now scans existing names and picks the next free "Scene N", matching `AddSourceDialog.vue`.
17. **FIXED.** If starting an Xbox streaming session threw for any reason other than the three
    explicitly handled ones, the console-side session was left running with no local handle to
    close it later. `Frontend/Source/Main/Xbox/XboxService.ts` — the polling loop is now wrapped
    in a single try/catch that always calls `stopSession` on any failure, not just the three it
    checked before. Covered by a new test in `Tests/Xbox.test.ts`, confirmed to fail against the
    old code.
18. `Frontend/Source/Main/Diagnostics/Report.ts` redacts stream keys/tokens by pattern (rtmp URLs,
    32+ character strings); a short secret wouldn't be caught before the log tail is copied, despite
    the report's own text claiming otherwise. Not fixed.
19. `importPreviewSurface` (`Frontend/Source/Main/PreviewSurfaceHost.ts`, exposed through the
    preload bridge) imports renderer-supplied numeric handles as literal OS resource handles with
    no validation that they came from the backend. Only matters if the renderer's own JS is ever
    compromised, which this review did not check for, but it's a stronger-than-usual primitive to
    expose across the context-isolation boundary. Not fixed.
20. **FIXED.** The simulated and real OBS gateways disagreed on what happens when the active scene
    is removed (`SimulatedObsGateway` auto-promoted another scene to active; `LibObsGateway` cleared
    the active scene to none). Aligned the simulated gateway to match the real one — removing the
    active scene now leaves no scene active, in both. Covered by a new test,
    `CommandDispatcherTests.LeavesNoSceneActiveWhenTheActiveSceneIsRemoved`.
21. **FIXED** (done incidentally while fixing item 3, since both touch the same reconnect wiring).
    `ReconnectPolicy`'s backoff never actually grew: `Backend/Source/Streaming/OutputSettingsService.cpp`
    set `maxDelay` equal to `initialDelay`. Fixed to `initialDelay * 8`, so the doubling loop in
    `ReconnectPolicy::DelayForAttempt` now actually doubles before hitting the cap.
22. **FIXED.** `Frontend/Source/Renderer/Views/StudioView.vue` disposed the scenes/audio/output/connection
    stores on unmount but never the accounts/Xbox/updates stores, which also subscribe to events in
    their own `initialize()`. Added a `dispose()` to each of the three stores (unsubscribe and clear
    the subscription) and wired them into `StudioView.vue`'s `onBeforeUnmount`.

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
