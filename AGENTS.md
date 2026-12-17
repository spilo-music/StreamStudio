# Repository Guidelines

## Project Structure & Module Organization

On `rust-rewrite`, build the macOS-first StreamStudio desktop app with Rust 2024 and Tauri 2. Keep Vue 3, Pinia, PrimeVue and Tailwind in `Frontend/Source/Renderer`. Shared TypeScript contracts live in `Frontend/Source/Common`. The app entry point is `Apps/Desktop/Source/Main.rs`. Keep Apple APIs in `Platforms/MacOS` and portable media logic independent of Tauri.

Consult main for the former Windows backend and installer. Retain the TypeScript migration fixtures used by tests. Keep Electron, libobs, OBS plugins and OBS code out of the new application.

## Build, Test, and Development Commands

Use macOS 15+, Rust stable, Apple Command Line Tools with Swift, and Bun 1.3+. Run commands from the repository root.

- `bun run setup` installs locked frontend dependencies.
- `bun run dev` builds Vue and runs the desktop application.
- `bun run test` builds the renderer, runs Rust workspace tests and executes Bun tests.
- `bun run lint` checks rustfmt, Clippy, TypeScript, ESLint and Prettier after the UI build.
- `bun run build` builds the release executable.

## Coding Style & Naming Conventions

Use PascalCase for authored folders and file stems, including Rust files such as `ScreenCapture.rs`. Preserve required tool filenames and generated paths. Map Rust modules using path attributes. Follow rustfmt and idiomatic Rust identifiers. Use two spaces for Vue, TypeScript and JSON. Document unsafe invariants.

## Testing Guidelines

Place Rust unit tests beside their implementation and Bun tests under `Frontend/Tests/*.test.ts`. Check failure paths and repeated start/stop cycles. Use temporary profiles. Keep secrets out of logs. Report hardware checks separately from automated tests.

## Commits & Pull Requests

Use focused imperative commit subjects. Include test results, related issues, UI screenshots and migration risks in pull requests. Update `RustRewriteTODO.md` with each milestone, including status, evidence and remaining work. Distinguish local changes from published commits. Obtain approval before pushing implementation changes or publishing releases.

## Usage-efficient workflow

- Read the relevant `RustRewriteTODO.md` section and Git diff.
- Prefer a smaller model for routine tasks when model selection is available. Avoid extra sessions for trivial edits.
- Use `bun run check:local --quick` for routine edits and `bun run check:local --lint` for UI milestones. Log details temporarily and inspect summaries or failures. Repeat hardware benchmarks when relevant code changes or results need verification.
- At major milestones, leave a brief handoff in the TODO with verified results, open issues and the next step. Prefer fresh context when available.
