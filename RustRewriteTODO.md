# StreamStudio 2.0 · Fejlesztési terv

**Ág** `rust-rewrite` · **Kiindulás** [0.3.28](https://github.com/spilo-music/StreamStudio/commit/cae4d79) · **Első platform** macOS Intel és Apple Silicon

> A Windows-verzió a `main` ágon marad. Az új alkalmazás saját Rust motort és Tauri 2 ablakot kap. A Vue 3, TypeScript, Pinia, Tailwind, PrimeVue és a meglévő komponensek maradnak. Az új futtatási útvonal nem használhat Electront, libobs-t, OBS plugint, SDK-t vagy átvett OBS-kódot.

## Áttekintés

| Fázis | Állapot | Akkor zárható le, ha… |
| --- | --- | --- |
| 0 · [Migráció](#p0) | 🟡 Folyamatban | A funkciók, adatok és függőségek leltára ellenőrzött |
| 1 · [Mac prototípus](#p1) | 🟡 Folyamatban | Valódi előnézet és lejátszható, szinkronos felvétel készült |
| 2 · [Motor](#p2) | 🟡 Folyamatban | A közös motor determinisztikus teszteken átmegy |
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

### Átállási leltár · 0.3.28

A [protokoll](Shared/Protocol/Protocol.json) 42 parancsa és 5 eseménye szolgál összehasonlítási alapként. Minden sorhoz működési és hibateszt kell. Az új API eltérhet a korábbitól.

| Terület | Régi műveletek | Ellenőrzés |
| --- | --- | --- |
| System | Ping, GetInfo, Shutdown | ⚪ Nyitott |
| Scene | List, Create, Remove, Activate, Rename, SetOrder, GetTransition, SetTransition | ⚪ Nyitott |
| Source | Add, Rename, Remove, List, GetProperties, SetProperties, SetFlags, GetLayout, SetGeometry, SetOrder | ⚪ Nyitott |
| Stream | Start, Stop, StartMulti | ⚪ Nyitott |
| Recording | Start, Stop | ⚪ Nyitott |
| Audio | List, SetVolume, SetMuted, ListDevices, SetDevice, SetMonitoring, GetFilters, SetFilter, SetSyncOffset | ⚪ Nyitott |
| Preview | GetInfo, Start, Stop, StartShared, StopShared | ⚪ Nyitott |
| Output | Configure | ⚪ Nyitott |
| Video | Configure | ⚪ Nyitott |

**Események** · Stats.Updated, Stream.StateChanged, Scene.ListChanged, Audio.LevelsUpdated, Stream.DestinationsChanged.

A [DesktopBridge](Frontend/Source/Common/BridgeContract.ts) 39 metódusa lefedi az alkalmazás életciklusát, a fájlválasztást, a képernyővédelmet, az előnézetet, a fiókokat, a hálózati mérést, az Xboxot, a frissítéseket, a gyorsbillentyűket és a diagnosztikát. A korábbi [hibajegyzék](TODO.md) javított eseteit is regressziós tesztként kezeljük.

**Adatátvitel** · A [jelenettár](Backend/Source/Storage/SecureFileStorage.cpp) SSC1 fájljait Windows DPAPI védi. A régi Windows-profilban kell exportálni a jeleneteket. A [v1 adatok](Backend/Source/Collections/SceneCollectionService.cpp) közül a forrásokat, sorrendet, aktív jelenetet, átmenetet, eszközöket, szűrőket, hangprofilokat és késleltetéseket ellenőrizzük. A hiányzó eszközöket újra kell párosítani. A UI beállításai külön, a `streamstudio.settings` kulcsban vannak. Tokent és streamkulcsot nem exportálunk.

- [ ] Windows-oldali export és ellenőrzött import tesztprofilokkal, az eredeti fájlok módosítása nélkül.

<a id="p1"></a>
## 1. Mac felvételi prototípus

- [x] Cargo workspace, Rust 2024, Tauri 2, meglévő Vue-téma és Tailwind, Electron nélküli build.
- [x] Helyi Intel Mac debug alkalmazáscsomag és a folyamat indítása.
- [x] A csökkentett méretű előnézet formátumának és méretezésének egységtesztjei.
- [x] VideoToolbox hardveres H.264 munkamenet létrehozása és előkészítése 1920 × 1080 felbontáson Intel Macen.
- [ ] Kijelzőválasztás, képernyőengedélyek, saját ablak kizárása, kézi indítás és leállítás.
- [x] ScreenCaptureKit ablak- és kijelzőforrás ellenőrzése külön, saját mozgó tesztablakkal.
- [ ] Rendszerhang és külön kapcsolható mikrofon élő próbája.
- [x] Szintetikus 1080p60 tesztjel mentése és visszaolvasása képernyő és mikrofon nélkül.
- [x] Élő képernyőről készült H.264 MP4, fájlzárás megvárása és visszajátszás ellenőrzése.
- [x] Natív macOS-előnézet. Az IOSurface felületből Metal-textúra készül. A GPU átmásolja a képet a CAMetalLayer felületére, a Vue csak a panel méreteit és helyét adja át.
- [ ] wgpu kompozitor integrációja, előnézeti rétegek, menük, többmonitoros és Retina-próbák.
- [ ] Canvas tartalék megjelenítés kényszerített GPU-hibával, takarás utáni visszatérés és hosszú terhelés mérése.
- [ ] VideoToolbox hardveres kódolás igazolása, tartalék útvonal, Intel és Apple Silicon mérések.
- [ ] Jogosultság megtagadása, kijelző leválasztása, kevés lemezterület, ismételt indítás és bezárás tesztje.

<a id="p2"></a>
## 2. Közös Rust motor

- [ ] `Crates/` alatt platformfüggetlen motor, `Platforms/` alatt natív adapterek. A Tauri csak vezérlést és állapotot közvetítsen.
- [x] [Közös médiaóra](Crates/StudioEngine/Source/Lib.rs) egész alapú időbélyegekkel, tört FPS és túlcsordulás tesztjeivel.
- [x] [Egyelemű előnézeti puffer](Crates/StudioEngine/Source/LatestFrame.rs). A megjelenítő a legfrissebb elérhető képet kapja. A rögzítő szál nem vár rá.
- [ ] A médiaóra bekötése élő forrásokhoz, újrahasznosított pufferek és túlterhelési stratégia a kimenetekhez.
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
| Kép és hang eltérése | 20 ms alatt | Szintetikus tesztjel 0,063 ms. Az élő mérés nyitott. |
| Motor miatti képkockavesztés | 0,1% alatt | Mérésre vár |
| 8 órás terhelés | Stabil memória, CPU/GPU/RAM napló | Mérésre vár |
| További profilok | 1440p60, később 4K60 | Mérésre vár |

- [ ] CI futtassa a `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`, `cargo build --release` parancsokat és a frontend ellenőrzéseit.
- [ ] Dokumentált publikus API-k, indokolt és izolált `unsafe`, hibautak tesztje, indokolatlan `unwrap` és `expect` nélkül.

## Helyi ellenőrzés · 2026-12-17

A [Tauri prototípus](https://github.com/spilo-music/StreamStudio/commit/ef3c352) a GitHubon is elérhető a `rust-rewrite` ágon. A teljes StudioView visszakötése a 3. fázis része.

| Ellenőrzés | Állapot | Megjegyzés |
| --- | --- | --- |
| Tauri 2 és Vue build | 🟢 Kész | macOS 15+ cél, Intel debug csomag. A folyamat elindult. |
| Rust | 🟢 Kész | 13 egységteszt és 1 külön futtatott hardverteszt sikeres, rustfmt és Clippy rendben |
| Vue és TypeScript | 🟢 Kész | 214 sikeres Bun-teszt, 4 Windows-specifikus teszt kihagyva. A renderer típusellenőrzése és lint sikeres. |
| [Metal-előnézet](Platforms/MacOS/MetalPreview.rs) | 🟢 Kész | Intel Macen a GPU visszaigazolta a képkockák megjelenítését. A Canvas a tartalék útvonal. |
| Élő ablakfelvétel | 🟢 Kész | Csomagolt alkalmazás, 960 × 540, 4,05 s, 117 dekódolt képkocka, 113 visszaigazolt megjelenítés. Mind a 117 képen helyes a tesztminta. |
| Élő kijelzőrészlet | 🟢 Kész | A csomagolt Intel debug alkalmazás három próbáján 327/327 képkockán helyes volt a minta. A videók nem tartalmaztak hangot. |
| Stabil élő 30 FPS | 🟡 Folyamatban | A három 1080p kimenet átlaga külön-külön 26,63–27,57 FPS közé esett. |
| VideoToolbox | 🟡 Folyamatban | A tesztklip hardveres H.264 kódolása sikerült Intel Macen. Az élő rögzítés sebessége és az Apple Silicon teszt még nyitott. |
| [Tesztklip](Platforms/MacOS/Calibration.rs) | 🟢 Kész | Két sikeres mentés és független AVAssetReader visszaolvasás. Mindkét fájl 2 s, 120 képkocka, 96 000 sztereó mintapár. |
| Teljes asztal és hang | ⚪ Tesztre vár | A kijelzőtesztbe csak a saját tesztablak került be. A teljes asztal, a saját ablak kizárása és a hangszinkron ellenőrzése nyitott. |

### Élő tesztek az Intel Macen

A [tesztmódok](README.md#native-preview-and-live-recording-checks) csak a saját 640 × 360 pontos mozgó tesztablakot engedik be. Az alábbi kijelzőteszt a kivágott területet 1920 × 1080-ra skálázza. A H.264 MP4 lezárása után az AVAssetReader külön dekódolta a fájlt. A színsávokat, a mozgó jelzőt és az időbélyegek sorrendjét is ellenőriztük.

| Próba | Időtartam | MP4 képkockák | Átlagos FPS | Metal beküldve / megjelent |
| --- | ---: | ---: | ---: | ---: |
| 1 | 4,055 s | 112 | 27,57 | 111 / 109 |
| 2 | 4,018 s | 109 | 27,13 | 109 / 108 |
| 3 | 3,968 s | 106 | 26,63 | 103 / 101 |

A Metal számláló a leállításig visszaigazolt megjelenítéseket mutatja. A rögzítés külön ágon fut. Egy korábbi csomagolt próbán nulla megjelenítés érkezett. Az ismétlésekhez a tesztmód előtérben tartja a két ablakot. Normál használatban takaráskor az előnézet szünetel, a rögzítés folytatódik.

**A szintetikus teszt mérési módszere** · A 1920 × 1080, 60 FPS tesztfájlban 0,5 és 1,5 másodpercnél jelenik meg a fehér sáv. A dekódolt 48 kHz-es AAC hangsávon az első 1200 feletti abszolút PCM16 amplitúdó mindkét alkalommal három mintával később jelent meg. Ez a tesztfájl szinkronját méri. A valós idejű 60 FPS, a hosszú távú stabilitás és a mikrofon késleltetése külön tesztet igényel.

## Változásnapló

| Dátum | Eredmény | Következő lépés |
| --- | --- | --- |
| 2026-12-17 | Natív Metal-előnézet, két élő tesztmód, a fekete képszélek javítása. | Stabil képkockasebesség és hangszinkron mérése. |
| 2026-12-17 | Közös médiaóra, előnézeti puffer, időmérő és hardveres MP4 tesztjel. Az Intel Macen mért eredmények fent láthatók. | Élő forrás ellenőrzése és közvetlen GPU-előnézet |
| 2026-12-17 | A prototípus felkerült a GitHubra. | Közös médiaóra és külön tesztjel fejlesztése |
| 2026-12-17 | Helyi Tauri prototípus, kijelzőlista, néma előnézet és kapcsolható hangú MP4 rögzítés kódja. | Kézi ellenőrzés engedélyezett tesztforrással, majd GPU-előnézet |
| 2026-12-17 | A terv és az ág létrejött. A Vue és Tailwind marad. | A helyi Mac-prototípus fordítása és ellenőrzése |
