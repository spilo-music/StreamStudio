# StreamStudio 2.0 for macOS

[Migration checklist and status](RustRewriteTODO.md) · [Windows baseline](https://github.com/spilo-music/StreamStudio/tree/main)

| Component | Technologies |
| --- | --- |
| Desktop and media engine | Rust 2024, Tauri 2 |
| Studio UI | Vue 3, TypeScript, Pinia, Tailwind CSS, PrimeVue |
| macOS capture and output | ScreenCaptureKit, Metal, Core Image, VideoToolbox, AudioToolbox |

The default branch is the macOS prototype. The original Vue StudioView from main loads at startup, including the scene and source panels, mixer, preview, settings and dialogs. NativeStudio connects the Pinia stores to Tauri. Scene edits persist in the local WebView profile. The Metal compositor mixes screen, camera, movie and bitmap layers using 1920 × 1080 scene coordinates. The output resolution and frame rate are configurable. Accounts and updates still need native services. The original Windows backend and installer remain on main. TypeScript migration tests still use selected legacy services.

## Rust workspace

- `Crates/StudioEngine` owns the session lifecycle, portable video profiles, timing, audio processing and streaming. `Session.rs` serializes start and stop and reserves idle access for calibration.
- `Platforms/MacOS` implements Apple capture, Metal rendering and encoding. Run `cargo test --locked -p studio-macos` on macOS without building the UI.
- `Apps/Desktop` connects the Vue renderer to the engine and macOS adapter through Tauri 2.

Run `bun run check:architecture` to check package boundaries, legacy bridge imports and known Electron and OBS dependencies.

## Dependency inventory

Run `bun install --frozen-lockfile` in the root, `Frontend` and `Server` and build once to cache Rust packages. From the root, run `bun Scripts/DependencyInventory.ts > /tmp/StreamStudioLicenses.json` for the host Cargo graph and installed Bun packages. The report lists declared licenses. Review distribution terms and other targets separately. Run `bun audit` in each of the three Bun projects after dependency updates.

## Local development

Use macOS 15+, Rust stable (2024 edition), Apple Command Line Tools with Swift, and Bun 1.3+. Run from the repository root.

```sh
bun run setup
bun run dev
```

Open **Preview options** in the Stream Preview header and choose **Create test clip** to check the hardware H.264 encoder without granting screen or microphone access. This writes a two-second 1080p60 MP4 with stereo AAC to Movies/StreamStudio. The top strip flashes white at 0.5 and 1.5 seconds, accompanied by short tones. This button requires a hardware encoder. It does not measure live capture throughput.

Run `cargo test -p studio-engine` for the portable clock, signal and preview buffer tests. Run `cargo test -p studio-macos encode_calibration_clip -- --ignored --nocapture` on a Mac to write a temporary clip and verify that a second write cannot overwrite it. The test prints the file path for playback checks.

## Automated local checks

From the repository root after setup, choose one command.

| Command | Scope |
| --- | --- |
| `bun run check:local --quick` | Native adapter, scene catalog, filters, destinations, recording and video profiles and Rust engine. No desktop window. |
| `bun run check:local` | Build Vue, run Bun and workspace Rust tests, then launch the debug app in a private WebView on a logged-in Mac with Metal. |
| `bun run check:local --lint` | Also run formatting, lint and type checks. |
| `bun run check:outputs` | Run both start and stop orders through Record and Go Live, then decode the MP4 and local RTMP capture for each order. |
| `bun run check:rtmps` | Interrupt a loopback TLS connection during recording, observe reconnection in the studio, then decode both received segments and the MP4. |
| `bun run check:profiles` | Test 1440p59.94 and 4K29.97 recording with lower-resolution RTMP, then 1440p23.976 streaming with 720p recording. Decode both outputs and check frame timestamps. |
| `bun run check:uhd60` | Measure 4K60 recording alongside 1080p60 streaming. Inspect missing slots for each output. Successful decoding alone does not establish sustained throughput. |
| `bun run check:outage` | Set 960×540 at 25 FPS, interrupt local RTMPS and reject both retries. Verify failure, manual restart, continuous recording in the selected folder and decoding of all three files. |

The default desktop check creates a temporary text scene, opens the preview and edits the layer. Leave the window alone until it closes. It uses muted inputs and skips screen capture, recording and publishing. Each stage reports its duration. A failure stops the run and prints the temporary log directory. Closing the window early fails the check. See the [UI coverage table](RustRewriteTODO.md#ui-checks) for remaining gaps.

The output test needs the Mac hardware encoder and FFmpeg with lavfi, libx264, AAC and RTMP support on PATH. Alternatively set `FFMPEG=/path/to/ffmpeg` before the command. FFmpeg generates a moving test clip with an 880 Hz tone, listens on loopback and checks the results. The app uses its native encoders. Both inputs stay muted. Successful runs remove the temporary files. Failures retain them under the printed directory.

Choose a microphone in its mixer settings before starting an output. The mixer saves volume, delay and the microphone identifier locally. On restart both channels are muted and headphone monitoring is off. If the saved microphone is unavailable, choose another device before unmuting. Mixer levels and device IDs stay on this Mac when transferring profiles. The desktop channel captures the system mix. Enable inputs before starting. During output, the headphone buttons isolate one or both enabled inputs after filters, gain and delay. The preview toolbar switches off monitoring or starts the full mix. Use headphones to prevent feedback.

The RTMPS check also needs OpenSSL. It generates a one-day CA and server certificate in a temporary directory. Only the debug UI test accepts this CA for 127.0.0.1. No Keychain changes are made. The receiver closes the first connection after 4.2 seconds. The test requires LIVE → RECONNECTING → LIVE and a single recording spanning the outage.

## Desktop preferences

Settings are versioned in WebView storage. Legacy settings upgrade on the next save. Both snapshots omit destination keys. Failed saves leave the dialog open and the active settings unchanged.

Assign shortcuts in **Settings → Hotkeys** and enable **Hotkeys in the background** in General. Use function keys or modified combinations. Meta means Command, Ctrl means Control. A conflicting shortcut remains unavailable globally. Backspace clears a binding. The general UI test briefly reserves Control + Shift + Command + F8 and restores the disabled state in its private profile.

**Advanced → Media priority** sets the macOS scheduling priority of newly created video workers. Normal preserves the original user-initiated QoS. Lower settings can increase dropped frames. The interface and system audio callbacks retain their own scheduling.

**Show tray icon** adds a macOS menu bar icon that restores the studio. **Confirm on exit** prompts before closing the main window or quitting. In **Video**, Fit preserves the entire frame and Fill crops the preview around its center. Fit and Fill affect only the preview. Set **Stream resolution** and **Recording resolution** independently. Use even dimensions from 320×180 to 3840×2160. Leave recording blank to follow the stream. Both outputs use the selected FPS (1–120 whole frames per second, 23.976, 29.97 or 59.94). The fractional presets use 24000, 30000 or 60000 divided by 1001. Restart the session to apply changes.

When sizes differ, the preview shows the common 16:9 scene. Studio renders once at the larger required scene scale so either output can start first. VideoToolbox scales each destination as needed, adding black bars to preserve aspect ratio. Matching sizes retain the shared conversion path. Hardware limits depend on both active encoders.

## Transfer a studio profile

Stop preview, recording and streaming. In **Settings → General → Studio profile**, choose **Export profile** and select a new JSON filename. Save pending changes with OK before exporting. The 4 MiB limit applies to both directions.

The file contains saved settings, scenes, layer transforms, embedded images, transitions and per-channel filter profiles. Media paths still point to local files. Check them on the destination Mac. Exports omit display, camera and window identifiers. Importing an older v1 file clears those identifiers too, even on the same Mac. Stream keys are cleared, service URLs revert to their presets and custom destinations are disabled. Re-enter their addresses and keys before broadcasting.

Use **Import profile** with trusted StreamStudio v1 files only. In **Local devices**, choose **Refresh devices** to list this Mac’s displays and cameras. Assign each source by scene, including hidden and locked sources, or leave it unpaired. The studio checks selected devices again before saving. If one disappears, refresh and choose again.

After import, use **Displays** in Preview to select an unpaired screen. Choose windows in Preview and cameras in source Properties (unlock the source first if needed). The microphone and mixer preferences stay local.

Review the scene count, resolution and frame rate before **Import and reload**. This replaces the current profile, including shortcuts. Cancel keeps your current state. The importer validates all sections before writing and rolls back completed writes on storage errors. Keep the original export as a separate backup.

## Scenes and sources

Right-click a scene while stopped to duplicate it, undo or redo edits. History retains up to 30 collection snapshots during this app session.

- **Group top layers into a scene** moves the graphics and media above the first camera or screen into a linked scene. Edit its layers by selecting the new scene.
- **Overlay on active scene** links another scene above the current one. Select the linked scene to choose its display and camera or adjust their positions. A full-size display can cover the entire scene below it. The layers icon marks linked scenes. Use **Detach overlay** before deleting a referenced scene.
- A composite supports up to 16 visible layers and eight scene levels. Cycles are rejected. Each linked scene can use its own camera and display. Repeated devices share a single capture with independent layer transforms and effects. System audio is captured once. Hide any Window Capture layer before linking its scene.

Use the original Scenes and Sources panels to add, rename, reorder and remove items while stopped. StreamStudio saves the active scene, source settings, visibility, lock state, list order and selected display in `streamstudio.scenes.v1` in local storage. On load the app tries the primary document, then the validated `.previous` copy, then defaults. Invalid scene data is retained under `.invalid.latest` when space permits. A failed write blocks live switching, and a rejected switch restores the previous selection. Clearing the app's WebView data removes the scenes.

- **Display Capture** uses the display selected under **Displays**.
- **Window Capture** uses **Windows** and an explicit choice in Stream Preview. The app checks the owner process and window ID before capture. Select the window again after switching scenes or restarting. Window titles and process IDs are excluded from the saved scene.
- **Video Capture Device** lists cameras in Properties. Choose one explicitly. Preview or Record requests macOS camera access. The saved ID never falls back to another device.
- **Media Source** accepts local MP4, MOV and M4V files with a video track readable by AVFoundation. The first audio track loops with the picture and joins the 48 kHz stereo recording mix. Set **Recording volume** in Properties while stopped (0–200%, default 100%). Use 0% to mute. Hiding a layer excludes its audio. Opacity only affects the image. Preview does not play audio through speakers. Keep the files in place. The scene stores absolute paths.
- **Text**, **Color Source** and **Image** are independent layers. Choose a PNG, JPEG or WebP up to 8 MB for a logo. The stored bitmap is 40 × 40 pixels.

The first source in the list appears on top. Drag rows while stopped to change the stacking order. A scene supports multiple graphics and movies and one source per hardware capture type. Display and Window Capture are mutually exclusive. Hide both to work with just the other sources. Keep at most 16 visible layers including the optional title.

In Sources, use Command-click or Shift-click to toggle rows. With a row focused use Command-A, Command-C and Command-V to select all, copy and paste. The clipboard stays inside the app across scene switches. A pasted group retains its layer order and gets unique names. Delete removes the selection in one edit. Unlock selected items first. Stop preview and outputs before pasting or deleting.

During preview or recording, choose **Edit layout**. Drag an unlocked source or use its resize handles. Hold Shift to stretch or Option to bypass snapping. Rotated layers snap by their outer bounds while moving and resize along their own axes. Press Escape to cancel a drag. With the preview focused, arrow keys move the selected layer by one canvas pixel, or ten with Shift. Geometry is saved in 1920 × 1080 coordinates. Editing shows a scaled canvas while the GPU continues rendering the full recording. Select a layer in the edit bar to rotate it around its center (±180°), change opacity or crop each edge by percentage. Cropping scales the retained area into the layer rectangle. **Reset effects** keeps position and size. Choose **Done** to return to the native preview.

## Live controls

- **Pause**, **Resume** and **Restart** affect all movie layers together. Pausing holds the picture and silences movie tracks. Live sources and recording continue.
- In **Edit layout**, set **Key** to Green or Blue and adjust strength. Brightness, contrast and saturation apply after keying. **Reset effects** also clears the key and color controls.
- Choose Cut, Fade, Slide or Swipe in Scenes. Timed transitions use 50–5000 ms and blend from the last outgoing frame. Incoming movies restart and their audio cuts over at the start. Keep the same set of visible displays and cameras for live changes. Their order and number of appearances can change. Stop capture to change devices or switch window scenes.
- During recording or streaming, **Monitor** plays the stereo mix at quarter gain on the default output. Use headphones to prevent feedback. Monitoring starts off and stops when the last output closes. The monitoring path includes the 250 ms mix buffer plus Web Audio scheduling latency.

## RTMP and RTMPS

1. Open **Settings → Stream** and enable one destination. Use a server with an application path such as `rtmps://example.org/live`. Enter the key separately. Only the server address persists. Prefer RTMPS for encrypted transport. Default ports are 443 and 1935 respectively for RTMPS and RTMP.
2. Set the video target (500–50000 kb/s) and **Adaptive bitrate**. **Output** controls the AAC bitrate, reconnect delay and retry limit. The preview shows the encoder target and retry counter. When retries run out, Go Live can restart the stream while an active MP4 keeps recording. Congestion reduces it by 25%. A healthy queue restores 5% of the configured maximum every two seconds.
3. Select the capture source and unmute the inputs you need. **Go Live** sends the stream without creating an MP4. **Record** starts a local file independently. Either can start first. Stop either output while the other continues. Each recording starts with a new keyframe. In **Output → Recording quality**, choose High (12 Mb/s) or Very high (24 Mb/s) before starting a file. Recording uses a two-second keyframe interval. The stream has its own video bitrate and keyframe interval (0 selects two seconds). Adaptive bitrate adjusts only the network encoder. Both use H.264 at their selected resolutions and the same frame rate (default 1080p60). **Output → Recording folder** sets one subfolder under Movies, defaulting to StreamStudio. Actual bitrate depends on scene complexity.

When recording and streaming use the same fixed bitrate, a two-second keyframe interval and matching AVC headers, Studio can feed both outputs from the MP4 encoder. The network encoder stays ready to resume with a keyframe when recording stops. Different bitrates, different keyframe intervals and dynamic bitrate keep the two encoders independent.

Studio converts each incoming Metal surface to NV12 on a worker while the encoders handle the previous frame. Both encoders can read that buffer. Studio supplies the NV12 layout to VideoToolbox and checks the initial encoder pool for the expected size, format and IOSurface support. If rejected, it keeps the bounded studio pool. The log shows `Native encoder pool=true` when the check passes. If conversion is unavailable they fall back to BGRA. The studio recorder and network encoder each have a 15-frame queue (250 ms at 60 Hz). The recording budget includes 12 waiting inputs, one conversion in progress and two converted frames. Raw capture callbacks keep a seven-buffer limit. The network queue drops incoming frames when full to protect recording. A recording delay or independent network backlog above three frames limits the preview to about 30 FPS. Above six frames or with a full recording queue, the preview targets 15 FPS for 30 input frames, then recovers in steps. Preview throttling preserves the selected output frame rate.

In **Audio Mixer**, open a channel’s settings and select **Voice filters**. RNNoise processes 44.1 and 48 kHz inputs as mono. The 44.1 kHz path converts each 10 ms block to 480 samples and back. Other rates bypass noise suppression. Gate, compressor and limiter use linked stereo gain. Changes apply before the channel fader. Filter profiles are saved separately for desktop and microphone in `streamstudio.filters.v1`. Both inputs still start muted.

To test without a public service, start a local listener in a temporary directory, then run the debug app from the repository in a second terminal.

```sh
ffmpeg -listen 1 -i rtmp://127.0.0.1:19364/live/fixture -map 0 -c copy Fixture.flv
STREAMSTUDIO_RTMP_TEST_PORT=19364 STREAMSTUDIO_TEST_SECONDS=12 cargo run --locked -- --live-layer-test
```

The fixture uses generated video and audio. Restart the listener with another filename during the run to test reconnection. Verify both segments with `ffmpeg -v error -xerror -i Fixture.flv -f null -`. FFmpeg is only a test receiver.

### Two cameras and two displays

Run `bun run check:live-inputs` with FFmpeg on PATH or set `FFMPEG` to an executable with RTMP support. The default probe generates two moving 1080p60 display patterns and two 720p30 camera patterns. It exercises the live compositor, preview buffer and output encoders without opening capture devices. It excludes device acquisition, the WebView and presentation to a physical display.

For a device run, connect exactly two extended displays and two eligible cameras. Disable virtual cameras first if measuring physical hardware. Use test content on both screens. **`bun run check:live-inputs --hardware` captures both screens and both cameras** after checking the device counts. Allow camera and screen recording access for the test process. Microphone and system audio remain off in both modes.

The four quadrants feed a 1080p60 scene. Each session measures preview buffer reads at up to 60 Hz for 30 seconds after two seconds of warm-up. The four sessions exercise preview alone, 12 Mb/s MP4, 4 Mb/s loopback RTMP, and both outputs together. The encoder counters include startup and shutdown. Preview throttling can reduce reads while encoding continues. The runner decodes each temporary MP4 and received FLV with FFmpeg, removes the media and prints the log directory. Use the loss checks below on `record.log`, `stream.log` and `dual.log` for the separate 0.1% target.

### Live screen load check

Run the local listener above, then use the following debug probe. It captures the app's own animated 640 × 360 point window through a ScreenCaptureKit display filter and scales it to 1080p. The studio compositor adds the movie inset and generated audio. The microphone, cursor and system audio stay off. A missing window or a crop spanning displays stops the test.

```sh
STREAMSTUDIO_FRAME_TIMINGS=1 STREAMSTUDIO_SCREEN_LAYER=1 \
  STREAMSTUDIO_RTMP_TEST_PORT=19364 STREAMSTUDIO_TEST_SECONDS=36 \
  cargo run --locked -- --live-layer-test > Screen.log 2>&1
bun Scripts/CheckFrameLoss.ts Screen.log
```

To test matching fixed profiles, add `STREAMSTUDIO_MATCH_PROFILES=1` to the debug layer probe. This sets the initial test stream to the recording bitrate (normally 12 Mb/s) and disables adaptive bitrate for that probe. The network summary reports `shared`, the number of encoded file samples handled by the network worker. Leave the flag unset to test the regular 12 and 4 Mb/s profiles.

Studio requests up to 90 screen buffers per second for 60 Hz composition. Raw recording still requests 120. The live preview runs eight warm-up cycles before the output clock starts. Without a camera, the screen renderer keeps the latest arrival per 60 Hz interval for up to four intervals. It can recover up to three late slots with distinct buffers that arrived by the respective deadlines. Cameras keep host timestamps. The preview temporarily targets 30 FPS during live startup or after a scene draw takes at least 12 ms. Output stays scheduled at 60 FPS.

Compare the two output files with the encoder counters. `Screen` counts captured pixel buffers. `ScreenReuse` counts scene updates without a new screen buffer, including stationary content. These are separate from output loss. `Convert` measures shared NV12 conversion. Network frame counts reflect admission to the live send queue. Skips include suspended encodes during retries and packets rejected by the queue. On final stop the recorder waits for pending network encodes before closing the packet queue. The publisher gets a 250 ms drain window and the recorder waits up to 300 ms for its socket worker. Stopping only the stream keeps file recording independent. Compare counts against the actual receiver file to verify delivery.

### Isolate GPU and encoder costs

Build the debug app once before measuring. Use the same scene, duration and background load in each trial. Restart the local listener for each RTMP run. The dual-output probe above uses separate 12 and 4 Mb/s profiles.

| Trial | Changes to the live screen command | Check |
| --- | --- | --- |
| MP4 only | Omit `STREAMSTUDIO_RTMP_TEST_PORT` and save output to `File.log` | `bun Scripts/CheckFrameLoss.ts --file-only File.log` |
| RTMP only | Keep the port, add `STREAMSTUDIO_STREAM_ONLY=1` and save output to `Stream.log` | `bun Scripts/CheckFrameLoss.ts --stream-only Stream.log` |

The scene uses an ordered Metal command queue. For live sources, one worker waits for the current Core Image render to finish while the compositor prepares at most one more frame. Repeated images follow the same order. Only completed surfaces reach preview and encoding. Movie-only scenes and warm-up draws finish on the scene worker. The NV12 encoder setup requests zero frame delay when VideoToolbox accepts it. The existing encoder settings remain available when the request is unsupported.

With frame timings enabled, `RenderSubmit` covers scene assembly and task submission for new renders. `RenderHandoff` measures how long the live worker waits to transfer each frame to the completion worker, including reuse. `Render` measures the time from scene assembly through completion for each new render. `SceneGpu` is the kernel execution time reported by Core Image. `PreviewGpu` is the interval between Metal start and end timestamps for completed preview command buffers. Missing or zero intervals are omitted. These measurements overlap. Encoder timings include waiting for VideoToolbox, so they cannot be interpreted as GPU utilization.

For device-wide context, run `bun Scripts/SampleGpu.ts 60 > Device.csv` in another terminal. It samples each available macOS accelerator once per second and includes other applications. Some drivers do not expose this counter. Compare against a baseline with the studio closed. Avoid inferring per-app utilization from the difference.

### Frame diagnostics

Set `STREAMSTUDIO_FRAME_TIMINGS=1` on the debug app command above. Each `Timing` line summarizes roughly one second as `count/total_us/peak_us/over_budget_count`. The 60 Hz budget is 16.67 ms. Compare source preparation, render submission, recorder queue age, file encoding, writer append, audio and network encoding. Stages run on different threads and can overlap. The frame loss checker prints weighted means, peaks and counts above 16.67 ms. `ColorQueue` measures time before conversion, `Convert` measures the transfer itself and `Queue` measures total time from delivery of the completed image to the color queue until the recorder receives the frame. These intervals overlap. `StreamQueue` measures waiting before independent network encoding. `LateWake` measures scheduling lateness. `Overflow` and `Repeat` are event counts.

When a fresh frame arrives more than three ticks late and slots are missing, MP4 and RTMP can hold the previous image until the new timestamp. This reduces redundant encoding under load. Audio continues on its original clock. The resulting video can have variable frame durations. Subtract `held_slots` from the output timeline count for the number of submitted video frames. Check network skips separately.

### Short load check

Run one generated scene at 1080p60 with separate 12 Mb/s recording and 4 Mb/s RTMP encoders. Use the local listener above, a debug build and a fresh log for each run. The example runs two CPU workers for the duration of the probe and stops them on exit.

```sh
cargo build --locked
(
  python3 -c 'import hashlib
while True: hashlib.sha256(bytes(65536)).digest()' &
  first=$!
  python3 -c 'import hashlib
while True: hashlib.sha256(bytes(65536)).digest()' &
  second=$!
  trap 'kill "$first" "$second" 2>/dev/null || true' EXIT
  STREAMSTUDIO_FRAME_TIMINGS=1 STREAMSTUDIO_RTMP_TEST_PORT=19364 \
    STREAMSTUDIO_TEST_SECONDS=50 target/debug/StreamStudio --live-layer-test > Probe.log 2>&1
) && bun Scripts/CheckFrameLoss.ts Probe.log
```

The checker evaluates each log independently. It requires at least 1,800 timeline slots, a complete audio clock and matching encoder totals. It uses the largest of the input drop count, the input frame deficit and the sum of held and repeated slots, then adds network skips. This estimates missing frames without counting the same queue overflow twice. Exactly 0.1% fails. Check both saved files with FFmpeg separately. The log cannot detect a lost packet downstream, repeated content within the source or a missed preview presentation.

Movie layers decode ahead on a bounded worker. At startup the first movie can cache up to 180 frames of a clip up to three seconds long. The lossless NV12 cache allows 16 MiB of compressed data. If the clip exceeds the budget, the worker streams it normally. Clips up to five seconds reuse decoded stereo PCM. File-only scenes can catch up for 250 ms. Live capture never waits for space in the video queue.

### Extended local check

Use the local listener above and set `STREAMSTUDIO_TEST_SECONDS=7200` for two hours of generated layers. Run `caffeinate -i env STREAMSTUDIO_RTMP_TEST_PORT=19364 STREAMSTUDIO_TEST_SECONDS=7200 cargo run --locked -- --live-layer-test`. Monitor free space for both the temporary recording and the receiver file. The probe prints frame counts, repeats, queue drops, preview skips and stream state once per minute. Long runs leave the window free to move behind other windows. A macOS activity token limits App Nap while an output is active. The recorder attempts to finalize the partial file after an error. Check the log before using a partial recording. Keep the desktop session active. Only generated-layer checks support durations beyond two minutes.

### Independent output check

Encoder preparation and MP4 finalization run on separate workers. The recorder attaches the prepared encoder at a frame boundary and drains delayed audio to the requested stop time. The UI receives the saved path only after the writer finishes. Check each segment separately because stream and file lifetimes differ.

Start two FFmpeg listeners as above on ports 19372 and 19373 with distinct output files. Run the following from the repository root.

```sh
STREAMSTUDIO_RTMP_TEST_PORT=19372 STREAMSTUDIO_SPLIT_TEST=1 STREAMSTUDIO_TEST_SECONDS=18 cargo run --locked -- --live-layer-test
```

The generated scene starts streaming alone. The probe starts and finishes a recording, starts a second file at 24 Mb/s, disconnects, publishes at 600 kb/s to the second receiver, stops streaming and closes the file. The log lists both temporary MP4 paths. Decode all four outputs and check for a non-silent audio track. The separate SSP1 test port only connects when a session begins with recording enabled.

## Local stream prototype

Start `cargo run -p studio-engine --example Receiver -- 19420` in a separate terminal. Enter 19420 in **Preview options → Local test port** and start recording. Leave the field empty to disable it. Only use a trusted listener on this Mac. A failed initial connection cancels startup. Later disconnection or queue overflow stops transmission while recording continues.

The local TCP protocol starts with `SSP1`. Each packet carries a one-byte kind, signed 64-bit timestamp at 48 kHz, unsigned 32-bit payload length and payload. Header integers are big-endian. The initial C packet contains the NAL length field width and H.264 parameter sets prefixed by four-byte lengths. V carries AVCC video. A carries 800 stereo PCM16 frames in little-endian order. Timestamps advance independently per track.

With the listener running, use `STREAMSTUDIO_TEST_PORT=19420 STREAMSTUDIO_TEST_SECONDS=10 cargo run --locked -- --live-layer-test` to exercise playback commands, all scene transitions, monitor PCM delivery and simultaneous local transmission. This check uses generated media and leaves the speakers silent.

## Recover an interrupted recording

New MP4 recordings use AVAssetWriter movie fragments with a one-second target interval. A locked `.mp4.pending` marker distinguishes an open recording from an interrupted one. Successful finalization removes the marker. Keep it alongside the MP4 after an interruption.

On launch, Studio checks the configured Movies subfolder and reports interrupted recordings. Use **Settings → Output → Recover recordings** to scan the selected folder and copy indexed data into a new `.recovered.mp4` file. Leave room for a second copy. If the volume runs out of space or reaches its quota, free up space and run recovery again. Keep the original and its pending marker together. The original MP4 and any existing recovery file are preserved. Active files are skipped. Unfinished trailing data may be lost. Files without a complete first index and older unmarked recordings are outside this recovery path.

On a Mac with Metal and H.264 hardware, run `cargo test --locked -p studio-macos recovery::interrupted_recording -- --ignored --nocapture`. For a longer test, run `cargo test --locked -p studio-macos recovery::interrupted_long_recording -- --ignored --nocapture`. It waits two minutes after the first complete index. Both tests kill only their own synthetic child recorder and print the recovered path.

To check the 4 GiB boundary, use a stopped, interrupted StreamStudio test recording with a complete fragment beyond that offset. Allow space in the macOS temporary directory for another copy.

```sh
STREAMSTUDIO_TEST_MP4="/path/to/interrupted.mp4" cargo test --locked -p studio-macos recovery::recover_large_movie -- --exact --ignored --nocapture
```

The test reads the input without changing its pending marker. It compares every byte through the last complete index using fixed-size buffers and prints the recovered path. Check both tracks with `ffmpeg -v error -xerror -i "/path/to/recovered.mp4" -map 0:v:0 -map 0:a:0 -f null -`, then remove the temporary copy.

## Audio and recording

Unmute Desktop Audio or Microphone in the original mixer before starting the first output. Both default to muted. During recording or streaming, adjust gain (0–200%), mute or set the channel delay (0–2000 ms) in audio settings. Stop both outputs to enable an input left off at startup. The peak and RMS meters report the loudest packet in each 50 ms interval. Each input clock adjusts the resampled packet length by up to one sample to compensate for slow drift. The Rust mixer places mono or stereo PCM16, packed PCM24 or Float32 packets on the video timeline, resamples to 48 kHz, sums the two inputs and clamps the result before AAC encoding. It buffers 250 ms of sound to accommodate late packets. The recording contains a single stereo mix. Starting a recording automatically stops silent preview. Stop recording before opening the MP4 in Movies/StreamStudio. Record only content you have permission to capture.

Run `bun run test` for the Rust and frontend suites. Run `bun run lint` after building the UI. The Windows PowerShell updater tests run only on Windows. Legacy TypeScript services and transport fixtures live under `Frontend/Tests/Migration`. Keep them out of application imports.

### Microphone disconnects

Studio uses the microphone selected when the first output starts, including when you choose the system default. If that device disappears or its capture stream fails, the preview shows a warning and the microphone meter goes silent. Recording, streaming and the other audio sources continue. Reconnecting a device does not reopen the microphone during that session. Stop all outputs, reconnect or select an available microphone, then start again.

To test a capture error without unplugging hardware, start the local FFmpeg listener described above on port 19364. Run `STREAMSTUDIO_RTMP_TEST_PORT=19364 cargo test --locked -p studio-macos microphone_failure_during_dual_output -- --ignored --nocapture`. The test opens the default microphone at zero gain and uses generated movies for picture and sound. It injects a microphone stream error, checks that the local RTMP publisher stays live and verifies that the MP4 grows and closes. This does not test physical USB removal.

### Optional acoustic test

Run `cargo test --locked -p studio-macos live_microphone_filters -- --ignored --nocapture` for six seconds of microphone level checks. Set `STREAMSTUDIO_SPEECH_TEST=1` for a 15-second speech check and speak normally with short pauses. It checks for a nonzero signal after the voice preset. Neither mode plays or saves microphone audio.

Place a headphone cup near the default microphone and allow microphone and screen capture access. Run `STREAMSTUDIO_REQUIRE_LOOPBACK=1 cargo test -p studio-macos live_audio_inputs -- --ignored --nocapture`. The test plays three quiet 100 ms tones, compares their midpoints in the incoming system and microphone streams, and requires all three offsets to stay below 20 ms in magnitude. Analysis uses approximately 5 ms windows. Only the generated reference WAV is temporarily written to disk. The test does not change the default output or volume. Without the environment flag, missing acoustic coupling is reported separately from input delivery.

## Native preview and live recording checks

A Metal-backed Core Image context composites into pooled BGRA buffers shared by the preview and encoder. The renderer reuses the completed surface when inputs and transforms are unchanged. Copies of the same movie share one video decoder within a scene. The macOS preview imports the resulting IOSurface as a Metal texture, then copies it on the GPU into a CAMetalLayer drawable. The Vue renderer supplies the panel bounds. Captured pixels stay out of JavaScript on the Metal path. The preview keeps up to eight textures keyed by IOSurface ID and allows one GPU command in flight. A separate worker warms up VideoToolbox before capture and passes captured surfaces to the H.264 encoder. The writer schedules 60 frames per second, reusing the previous image during gaps or static content. The log separates repeats from video and audio queue overflows. If native presentation fails, the status changes to **Canvas fallback** and the renderer requests downsampled CPU frames.

On a Mac with a graphical session, run these checks separately after `bun run ui`.

```sh
cargo run --locked -- --live-preview-test
cargo run --locked -- --live-display-test
STREAMSTUDIO_TEST_SECONDS=60 cargo run --locked -- --live-sync-test
```

Run `STREAMSTUDIO_TEST_SECONDS=6 cargo run --locked -- --live-layer-test` to enumerate cameras without opening them and exercise two looping video layers at 50% audio gain each, text, background, resizing, crop, rotation and opacity. It writes temporary files and prints the output path.

The other debug checks verify four studio panels, seven settings pages and two mixer channels. Both 1080p checks add a Metal title. All three checks create a moving color pattern in a dedicated window owned by StreamStudio. The first captures that window directly at 960 × 540. The other two select its display, include only that window, crop to its bounds and scale the result to 1920 × 1080. The source window is 640 × 360 points. All disable cursor, system audio and microphone capture. If the source cannot be identified, the test stops. macOS may require screen recording permission.

The sync check detects the white patch at the top center of the captured image and feeds a 50 ms, 1 kHz tone to the mixer at the original capture timestamp. Compare the first white frame of each pulse with the first decoded PCM16 sample above 1000 in absolute amplitude. Check for matching counts, less than 20 ms of skew and frame timestamps at n/60 seconds. This measures the recording pipeline. Physical input latency and independent device clock drift require separate checks.

Each run stops after four seconds by default (override with `STREAMSTUDIO_TEST_SECONDS`, 4–120 for screen probes, 4–28800 for generated layers) and prints the temporary MP4 path, Metal submissions and presentations observed before teardown. A successful exit requires a finalized file and a nonzero Metal presentation count. Check playback separately for full-frame bars and a moving green marker. Preview counts measure a separate path from encoded video frames.

## Device and compositor checks

- With a camera connected, run `cargo run --locked -- --camera-test="Exact camera name"` from a graphical session. Use the debug app bundle for macOS permission prompts. This check counts frames for five seconds and reports dimensions without saving images. A missing or ambiguous name fails without falling back to another device.
- Run `cargo test -p studio-macos scene_renderer:: -- --ignored --nocapture --test-threads=1` on a Mac with Metal and hardware H.264. The pixel test checks rotation, crop, opacity and surface reuse. The recording test prints the temporary movie path.
- For the original Windows implementation, see the [0.3.28 development guide](https://github.com/spilo-music/StreamStudio/blob/cae4d79/README.md).
