# StreamStudio — review findings and backlog

Written after a deep, read-only review of the whole codebase (Backend, Frontend Main,
Frontend Renderer) on 2026-11-14. Each item cites the file(s) it was found in. None of these
have been fixed yet unless noted.

## Bugs, ranked by how much damage they can do

### Critical — data loss, crash risk, or a broken core flow

1. **Typing a stream key is impossible in the Go Live dialog for any destination that isn't
   account-linked** (custom RTMP/SRT, or Twitch/Kick/YouTube without OAuth).
   `Frontend/Source/Renderer/Components/Dialogs/StartStreamDialog.vue:249-266` — the key field is
   shown with `v-if="destination.key.trim() === '' && !accounts.isLinked(...)"`. The moment the
   user types one character, the condition becomes false and Vue unmounts the field, losing
   focus and the rest of the keystrokes. The durable copy of the same field in
   `Components/Settings/StreamPage.vue` does not have this bug (it doesn't gate on the key's own
   value). This is the single highest-impact item here: it breaks "use a custom RTMP server" and
   "stream without connecting an account" outright.

2. **Stopping a stream or a recording releases the OBS output before it has actually finished
   stopping.** `Backend/Source/Obs/LibObsGateway.cpp` — `StopStream` (~1775-1786) and
   `StopRecording` (~1825-1831) call `obs_output_stop()`, which is asynchronous, and then
   immediately release the output object (`Reset(...)` calls `obs_output_release()`) without
   waiting for the "stop" signal or calling `obs_output_force_stop()`. Compare with
   `StopPreviewCapture` (~2158-2175), which does this correctly with a synchronous force-stop.
   For recording this is deterministic (every "Stop Recording" risks a truncated/corrupt file,
   trailer not flushed); for streaming it risks a crash if Start is called again quickly after
   Stop, since `StreamOutputManager`'s "already active" guard has already flipped to `Idle` before
   the real output has torn down.

3. **The app never actually auto-reconnects a real stream.** `Backend/Source/Obs/LibObsGateway.cpp:485`
   (`EmitStreamEvent`) hard-codes `retriesExhausted = true` on every event, for every reason a
   stream stops. `StreamOutputManager::OnEvent` only starts its own reconnect worker when
   `!event.retriesExhausted`, so against the real gateway that branch is dead code — it only runs
   against `SimulatedObsGateway`, which correctly passes `false`. The whole `ReconnectPolicy` /
   reconnect worker machinery has never been exercised in production. This matches the open item
   in `HANDOFF.md` about "a premature Live state after a reconnect" — same root cause.

4. **A missing scene-collection file silently discards a good backup instead of restoring it.**
   `Backend/Source/Storage/SecureFileStorage.cpp:119-129` — when the primary file is simply
   absent, `Read()` returns success with `nullopt` and returns immediately, without ever trying
   the `.bak` file. The backup path is only reached when the primary exists but fails to decrypt.
   If the primary ever goes missing (interrupted rename, manual deletion, antivirus quarantine),
   every scene, source, and audio setting is lost even though a good backup sits right next to it.

5. **A collection that saves fine can become completely unreadable on the next launch, losing
   everything, not just the part that was too big.** `Backend/Source/Collections/SceneCollectionService.cpp:152-181`
   enforces a max name length (256 bytes), max scene count (200), and max sources per scene (500)
   when *restoring*, but `SceneManager::Create/Rename` and `SourceManager::Add/Rename`
   (`Backend/Source/Scenes/SceneManager.cpp`, `SourceManager.cpp`) only check for an empty name —
   nothing stops creating scene #201 or a very long name. That state saves without complaint, and
   on the next restart `Validate()` rejects the *whole document* as "unexpected content" and
   throws away every scene and source in the collection.

6. **Any IPC client can make the backend write to an arbitrary path on disk.**
   `Backend/Source/Ipc/Handlers/RecordingCommandHandler.cpp` → `Backend/Source/Streaming/RecordingManager.cpp:30-55`
   — `Recording.Start`'s `path` is used close to as-is: any absolute or UNC path is accepted, its
   parent directories are created, and OBS starts writing there. This needs the IPC auth token,
   so it isn't reachable from outside the app today, but there is no allow-list/root restriction
   if that boundary is ever crossed (e.g. a future web-based remote control). The same
   unvalidated-path pattern applies to `Path`-type source properties (local media files, browser
   source local file) — see `Backend/Source/Sources/SourcePropertyCatalog.cpp:385-388`.

7. **Cancelling or relinking an Xbox sign-in while an old device-code poll is still outstanding can
   wipe a different, currently-linked Xbox account's tokens.**
   `Frontend/Source/Main/Xbox/XboxAuth.ts:106-114` — the poll's success callback calls
   `this.store.removeAll()` whenever its own generation no longer matches the current one, but
   nothing actually cancels the in-flight Microsoft poll on cancel/relink. If the user approves the
   device code and then clicks Cancel before the poll ties off, it fires later and deletes
   everything, not just the abandoned attempt.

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
- An allow-listed root directory for `Recording.Start` and for `Path`-type source properties,
  instead of accepting any filesystem path from an IPC payload.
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
