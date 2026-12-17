# StreamStudio 2.0 · Fejlesztési terv

**Ág** `rust-rewrite` · **Kiindulás** [0.3.28](https://github.com/spilo-music/StreamStudio/commit/cae4d79) · **Első platform** macOS Intel és Apple Silicon

> A Windows-verzió a `main` ágon marad. Az új alkalmazás saját Rust motort és Tauri 2 ablakot kap. A Vue 3, TypeScript, Pinia, Tailwind, PrimeVue és a meglévő komponensek maradnak. Az új futtatási útvonal nem használhat Electront, libobs-t, OBS plugint, SDK-t vagy átvett OBS-kódot.

## Áttekintés

| Fázis | Állapot | Akkor zárható le, ha… |
| --- | --- | --- |
| 0 · [Migráció](#p0) | 🟡 Folyamatban | A funkciók, adatok és függőségek leltára ellenőrzött |
| 1 · [Mac prototípus](#p1) | 🟡 Folyamatban | Valódi előnézet és lejátszható, szinkronos felvétel készült |
| 2 · [Motor](#p2) | ⚪ Tervezett | A közös motor determinisztikus teszteken átmegy |
| 3 · [Stúdiófelület](#p3) | ⚪ Tervezett | A meglévő Vue munkafolyamatok Tauri alatt működnek |
| 4 · [Adás és felvétel](#p4) | ⚪ Tervezett | Ellenőrzött próbaadás és párhuzamos felvétel sikeres |
| 5 · [Haladó funkciók](#p5) | ⚪ Tervezett | A funkcióleltár minden tételéhez van teszt vagy indokolt eltérés |
| 6 · [Szerver és kiadás](#p6) | ⚪ Tervezett | Aláírt, ellenőrzött Mac-csomag telepíthető és frissíthető |
| 7 · [További rendszerek](#p7) | ⚪ Tervezett | Windows és Linux alatt is teljesülnek a közös tesztek |

🟢 Kész · 🟡 Folyamatban · ⚪ Tervezett · 🔴 Blokkolt

A pipák az ellenőrzött részfeladatokat jelölik. Minden fejlesztési lépésnél frissítsd a táblázatot, a pipákat és a naplót. A helyi és a GitHubra feltöltött eredményeket külön jelöld. Hardvertesztet csak mért eredménnyel zárj le.

<a id="p0"></a>
## 0. Biztonságos migráció

- [x] A közös kiinduló állapot ellenőrzése és külön fejlesztési ág létrehozása.
- [x] A felületi technológiák és az elnevezési szabály rögzítése.
- [ ] Funkcióleltár a régi parancsok, események, Electron-hidak, tesztek és ismert hibák alapján.
- [ ] Profilok, jelenetek és beállítások verziózott importja másolaton, visszaállítási teszttel.
- [ ] Függőségek, licencfeltételek és tranzitív csomagok ellenőrzése. CI tiltsa az OBS és Electron bekerülését.
- [ ] A kiváltott C++, Electron, telepítő és régi buildszkriptek kivezetése az új ágról.

**Névhasználat** · Saját mappák és fájlok PascalCase néven készülnek, például `Apps/Desktop/Source/Main.rs`, `Platforms/MacOS/ScreenCapture.rs`. Az eszközök kötött nevei és a generált állományok kivételek. Rust azonosítóknál a nyelvi konvenciók érvényesek.

<a id="p1"></a>
## 1. Első függőleges metszet macOS-en

- [ ] Cargo workspace, Rust 2024, Tauri 2, meglévő Vue-téma és Tailwind, Electron nélküli build.
- [ ] Kijelzőválasztás, képernyőengedélyek, saját ablak kizárása, kézi indítás és leállítás.
- [ ] ScreenCaptureKit képkockák, rendszerhang és külön kapcsolható mikrofon.
- [ ] Első H.264 MP4, fájlzárás megvárása és visszajátszás ellenőrzése.
- [ ] IOSurface → Metal → wgpu előnézet. A képkockák másolásának és a WebView rétegezésének mérése.
- [ ] VideoToolbox hardveres kódolás igazolása, tartalék útvonal, Intel és Apple Silicon mérések.
- [ ] Jogosultság megtagadása, kijelző leválasztása, kevés lemezterület, ismételt indítás és bezárás tesztje.

<a id="p2"></a>
## 2. Közös Rust motor

- [ ] `Crates/` alatt platformfüggetlen motor, `Platforms/` alatt natív adapterek. A Tauri csak vezérlést és állapotot közvetítsen.
- [ ] Közös médiaóra, időbélyegek, korlátos sorok, újrahasznosított pufferek, túlterhelési stratégia.
- [ ] wgpu kompozitor, rétegek, vágás, forgatás, átméretezés, átlátszóság és színkezelés.
- [ ] 48 kHz f32 mixer, újramintavételezés, óraeltérés javítása, szintmérés, monitorozás és sávok. Az audio callback ne blokkoljon.
- [ ] Források, jelenetgyűjtemények, egymásba ágyazás és ciklusvédelem.
- [ ] Serde, SQLite, migrációk, strukturált hibák, naplózás és diagnosztika.

<a id="p3"></a>
## 3. Meglévő Vue stúdió

- [ ] Electron Main és Preload szolgáltatásainak kiváltása típusos, szűk jogosultságú Tauri parancsokkal és eseményekkel.
- [ ] StudioView, dokkolható panelek, jelenetek, források, mixer és előnézet összekötése a motorral.
- [ ] Kijelölés, csoportosítás, zárolás, sorrend, segédvonalak, másolás, visszavonás és ismétlés.
- [ ] Beállítások, gyorsbillentyűk, fordítások, sötét téma, Retina és akadálymentesség. WKWebView regressziós tesztek.

<a id="p4"></a>
## 4. Adás és felvétel

- [ ] Saját kimenetkezelés, H.264/AAC, megosztott vagy külön kódoló és eltérő minőségi profilok.
- [ ] RTMP, RTMPS, majd SRT. Helyi tesztfogadó, hálózati hibák, újracsatlakozás, dinamikus bitráta és statisztikák.
- [ ] MKV, MP4, MOV, többsávos hang, fájldarabolás, biztonságos lezárás és helyreállítás.
- [ ] Párhuzamos adás és felvétel, több cél és felbontás, célonkénti hibakezelés. Külső próbaadás csak egyeztetve.

<a id="p5"></a>
## 5. Haladó funkciók

- [ ] Ablak, kamera, kép, videó, szöveg és elkülönített böngészőforrás. Xbox-lehetőségek vizsgálata.
- [ ] Több hangeszköz, alkalmazásonkénti hang, gain, pan, delay, EQ, gate, expander, kompresszor, limiter és zajcsökkentés.
- [ ] Chroma key, színkorrekció, GPU-effektek, átmenetek, később HDR.
- [ ] Studio Mode, Preview/Program, Replay Buffer, Twitch, YouTube és Kick.

<a id="p6"></a>
## 6. Szerver és kiadás

- [ ] Rust, Tokio és Axum OAuth gateway. Kulcskarika a tokenekhez, streamkulcs csak memóriában. Titkok kizárása a naplókból.
- [ ] Aláírt frissítések, visszaállítás, DMG, Universal Binary, kódaláírás és notarizáció.
- [ ] Tiszta telepítés, frissítés és nyolcórás stabilitási próba mindkét Mac-architektúrán. Publikálás külön engedéllyel.

<a id="p7"></a>
## 7. Platformadapterek

| Terület | macOS | Windows | Linux |
| --- | --- | --- | --- |
| Kép és kamera | ScreenCaptureKit, AVFoundation | Windows Graphics Capture, Media Foundation | PipeWire, V4L2 |
| Hang | CoreAudio | WASAPI | PipeWire |
| GPU | Metal | DirectX 12 | Vulkan |
| Kódolás | VideoToolbox | NVENC, AMF, QSV | VA-API, NVENC |
| Titoktár | Keychain | Credential Manager | Secret Service |

- [ ] Windows adapterek, MSI/EXE és azonos tesztkészlet.
- [ ] Linux adapterek, Wayland jogosultságok, AppImage/DEB és azonos tesztkészlet.

## Minőségi kapuk

| Mérés | Cél | Eredmény |
| --- | --- | --- |
| 1080p60 és UI | 16,67 ms képkockánként, 60 FPS | Mérésre vár |
| Kép és hang eltérése | 20 ms alatt | Mérésre vár |
| Motor miatti képkockavesztés | 0,1% alatt | Mérésre vár |
| 8 órás terhelés | Stabil memória, CPU/GPU/RAM napló | Mérésre vár |
| További profilok | 1440p60, később 4K60 | Mérésre vár |

- [ ] CI futtassa a `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`, `cargo build --release` parancsokat és a frontend ellenőrzéseit.
- [ ] Dokumentált publikus API-k, indokolt és izolált `unsafe`, hibautak tesztje, indokolatlan `unwrap` és `expect` nélkül.

## Változásnapló

| Dátum | Eredmény | Következő lépés |
| --- | --- | --- |
| 2026-12-17 | A terv és az ág létrejött. A Vue és Tailwind marad. | A helyi Mac-prototípus fordítása és ellenőrzése |
