# StreamStudio 2.0 · Fejlesztési terv

**Alapértelmezett GitHub-ág** `rust-rewrite` · **Kiindulás** [0.3.28](https://github.com/spilo-music/StreamStudio/commit/cae4d79) · **Első platform** macOS Intel és Apple Silicon

> A Windows-verzió a `main` ágon marad. Az új alkalmazás saját Rust motort és Tauri 2 ablakot kap. A Vue 3, TypeScript, Pinia, Tailwind, PrimeVue és a meglévő komponensek maradnak. Az új futtatási útvonal nem használhat Electront, libobs-t, OBS plugint, SDK-t vagy átvett OBS-kódot.

## Áttekintés

| Fázis | Állapot | Akkor zárható le, ha… |
| --- | --- | --- |
| 0 · [Migráció](#p0) | 🟡 Folyamatban | A v1 profil eszközazonosítók nélkül vihető át. A leltár ellenőrzése, a második Macen végzett próba és a Windows-migráció nyitott. |
| 1 · [Mac prototípus](#p1) | 🟡 Folyamatban | Valódi előnézet és lejátszható, szinkronos felvétel készült |
| 2 · [Motor](#p2) | 🟡 Folyamatban | A beágyazott élő források képi próbája sikerült. Az élő jelenetek Metal-feladatait külön szál fejezi be. A [mérések](#render-waits) még nem igazolnak tartósan 0,1% alatti képkockavesztést. A fizikai mérés nyitott. |
| 3 · [Stúdiófelület](#p3) | 🟡 Folyamatban | A meglévő Vue munkafolyamatok Tauri alatt működnek |
| 4 · [Adás és felvétel](#p4) | 🟡 Folyamatban | A 4 GiB feletti MP4 másolata bájtra egyezik az indexelt résszel. A helyi kettős kimenet mikrofonhiba után is folytatódott. A fizikai USB-próba nyitott. Elkészült a kimenetváltás, az időzített képernyőpuffer és az azonos profilok közös kódolása. Az élő képernyő 0,1% alatti célja és a négykódolós terhelés még nyitott. |
| 5 · [Haladó funkciók](#p5) | 🟡 Folyamatban | A funkcióleltár minden tételéhez van teszt vagy indokolt eltérés |
| 6 · [Szerver és kiadás](#p6) | ⚪ Tervezett | Aláírt, ellenőrzött Mac-csomag telepíthető és frissíthető |
| 7 · [További rendszerek](#p7) | ⚪ Tervezett | Windows és Linux alatt is teljesülnek a közös tesztek |

🟢 Kész · 🟡 Folyamatban · ⚪ Tervezett · 🔴 Blokkolt

A pipák az ellenőrzött részfeladatokat jelölik. Minden fejlesztési lépésnél frissítsd a táblázatot, a pipákat és a naplót. A helyi és a GitHubra feltöltött eredményeket külön jelöld. Hardvertesztet csak mért eredménnyel zárj le.

<a id="p0"></a>
## 0. Biztonságos migráció

- [x] A közös kiinduló állapot ellenőrzése és külön fejlesztési ág létrehozása.
- [x] A felületi technológiák és az elnevezési szabály rögzítése.
- [ ] Funkcióleltár a régi parancsok, események, Electron-hidak, tesztek és ismert hibák alapján.
- [x] [StreamStudio v1 profil](README.md#transfer-a-studio-profile) exportja és importja, sérült adatok elutasítása és visszaállítás tárhelyhiba esetén. Beállítások, jelenetek, átmenetek és hangszűrők. A Windows-migráció külön feladat.
- [x] A `bun run check:architecture` ellenőrzi az ismert Electron- és OBS-csomagokat, a régi hidakat és a Rust-csomagok függési irányát. A helyi ellenőrzés és a GitHub Actions munkafolyamat is meghívja.
- [x] [Függőségleltár](Scripts/DependencyInventory.ts) az aktuális Rust célplatformra és a telepített Bun-csomagokra. Az Xbox migrációs teszt offline adaptert használ, az `xal-node` és a vele érkező npm kikerült.
- [ ] Más célplatformok licencleltára és a terjesztési feltételek áttekintése kiadás előtt.
- [x] A kiváltott C++ backend, a Windows-telepítő és a régi buildszkriptek [eltávolítása](https://github.com/spilo-music/StreamStudio/commit/d373cb1). A protokollgenerátor csak TypeScriptet ír, az ikonok az Apps/Desktop/Assets könyvtárban maradtak.
- [x] Az Electron Main és Preload mappák eltávolítása. A még szükséges 33 fájl a [migrációs tesztek](Frontend/Tests/Migration) alá került.

**Névhasználat** · Saját mappák és fájlok PascalCase néven készülnek, például `Apps/Desktop/Source/Main.rs`, `Platforms/MacOS/ScreenCapture.rs`. Az eszközök kötött nevei és a generált állományok kivételek. Rust azonosítóknál a nyelvi konvenciók érvényesek.

### Átállási leltár · 0.3.28

A [protokoll](Shared/Protocol/Protocol.json) 42 parancsa és 5 eseménye szolgál összehasonlítási alapként. Minden sorhoz működési és hibateszt kell. Az új API eltérhet a korábbitól.

| Terület | Régi műveletek | Ellenőrzés |
| --- | --- | --- |
| System | Ping, GetInfo, Shutdown | ⚪ Nyitott |
| Scene | List, Create, Remove, Activate, Rename, SetOrder, GetTransition, SetTransition | 🟡 Helyi mentés, visszatöltés és sorrend |
| Source | Add, Rename, Remove, List, GetProperties, SetProperties, SetFlags, GetLayout, SetGeometry, SetOrder | 🟡 Kijelző, ablak, feliratszöveg, szín és logó |
| Stream | Start, Stop, StartMulti | ⚪ Nyitott |
| Recording | Start, Stop | 🟡 A felső sáv a Tauri rögzítőt vezérli |
| Audio | List, SetVolume, SetMuted, ListDevices, SetDevice, SetMonitoring, GetFilters, SetFilter, SetSyncOffset | 🟡 Hangerő, némítás, késleltetés, szintmérők |
| Preview | GetInfo, Start, Stop, StartShared, StopShared | 🟡 Metal és Canvas |
| Output | Configure | ⚪ Nyitott |
| Video | Configure | ⚪ Nyitott |

**Események** · Stats.Updated, Stream.StateChanged, Scene.ListChanged, Audio.LevelsUpdated, Stream.DestinationsChanged.

A [DesktopBridge](Frontend/Source/Common/BridgeContract.ts) 39 metódusa lefedi az alkalmazás életciklusát, a fájlválasztást, a képernyővédelmet, az előnézetet, a fiókokat, a hálózati mérést, az Xboxot, a frissítéseket, a gyorsbillentyűket és a diagnosztikát. A korábbi [hibajegyzék](https://github.com/spilo-music/StreamStudio/blob/cae4d79/TODO.md) javított eseteit is regressziós tesztként kezeljük.

**Adatátvitel** · A [jelenettár](https://github.com/spilo-music/StreamStudio/blob/cae4d79/Backend/Source/Storage/SecureFileStorage.cpp) SSC1 fájljait Windows DPAPI védi. A régi Windows-profilban kell exportálni a jeleneteket. A [v1 adatok](https://github.com/spilo-music/StreamStudio/blob/cae4d79/Backend/Source/Collections/SceneCollectionService.cpp) közül a forrásokat, sorrendet, aktív jelenetet, átmenetet, eszközöket, szűrőket, hangprofilokat és késleltetéseket ellenőrizzük. A hiányzó eszközöket újra kell párosítani. A UI beállításai külön, a `streamstudio.settings` kulcsban vannak. Tokent és streamkulcsot nem exportálunk.

- [ ] Windows-oldali export és ellenőrzött import tesztprofilokkal, az eredeti fájlok módosítása nélkül.

<a id="p1"></a>
## 1. Mac felvételi prototípus

- [x] Cargo workspace, Rust 2024, Tauri 2, meglévő Vue-téma és Tailwind, Electron nélküli build.
- [x] Helyi Intel Mac debug alkalmazáscsomag és a folyamat indítása.
- [x] A csökkentett méretű előnézet formátumának és méretezésének egységtesztjei.
- [x] VideoToolbox hardveres H.264 munkamenet létrehozása és előkészítése 1920 × 1080 felbontáson Intel Macen.
- [ ] Kijelzőválasztás, képernyőengedélyek, saját ablak kizárása, kézi indítás és leállítás.
- [x] ScreenCaptureKit ablak- és kijelzőforrás ellenőrzése külön, saját mozgó tesztablakkal.
- [x] [Élő rögzítő](Platforms/MacOS/LiveRecorder.rs) előkészített VideoToolbox kódolóval, 60 FPS-es MP4 idővonallal és külön ismétlésszámlálóval.
- [x] Legfeljebb nyolc Metal-textúra újrafelhasználása IOSurface-azonosító szerint.
- [x] Az élő tesztablak villanásaihoz generált hangjel és a kész fájl időbélyegeinek ellenőrzése.
- [x] Rendszerhang és USB-mikrofon valódi akusztikus szinkronpróbája. Három egymást követő mérés eredménye lent.
- [x] Szintetikus 1080p60 tesztjel mentése és visszaolvasása képernyő és mikrofon nélkül.
- [x] Élő képernyőről készült H.264 MP4, fájlzárás megvárása és visszajátszás ellenőrzése.
- [x] Natív macOS-előnézet. Az IOSurface felületből Metal-textúra készül. A GPU átmásolja a képet a CAMetalLayer felületére, a Vue csak a panel méreteit és helyét adja át.
- [ ] wgpu kompozitor integrációja, előnézeti rétegek, menük, többmonitoros és Retina-próbák.
- [ ] Canvas tartalék megjelenítés kényszerített GPU-hibával, takarás utáni visszatérés és hosszú terhelés mérése.
- [ ] VideoToolbox hardveres kódolás igazolása, tartalék útvonal, Intel és Apple Silicon mérések.
- [ ] Jogosultság megtagadása, kijelző leválasztása, kevés lemezterület, ismételt indítás és bezárás tesztje.

<a id="p2"></a>
## 2. Közös Rust motor

- [x] Külön Cargo-csomag a közös motornak, a macOS-adapternek és a Tauri alkalmazásnak. A videóprofil és az időbélyegszámítás Apple-típusok nélkül tesztelhető.
- [x] A [szűrőhatárok](Crates/StudioEngine/Source/Filters.rs), az [adási paraméterek és a közös kódolás feltételei](Crates/StudioEngine/Source/Publish.rs) a hordozható motorban vannak.
- [x] A [Rust munkamenet](Crates/StudioEngine/Source/Session.rs) kezeli az indítást, leállítást és kizárólagos hozzáférést. A [macOS-adapter](Platforms/MacOS/SessionControl.rs) kezeli a kimenetváltást, hangot, renderelést és állapotlekérést Tauri nélkül.
- [x] [Közös médiaóra](Crates/StudioEngine/Source/Lib.rs) egész alapú időbélyegekkel, tört FPS és túlcsordulás tesztjeivel.
- [x] [Egyelemű előnézeti puffer](Crates/StudioEngine/Source/LatestFrame.rs). A megjelenítő a legfrissebb elérhető képet kapja. A rögzítő szál nem vár rá.
- [ ] A médiaóra bekötése élő forrásokhoz, újrahasznosított pufferek és túlterhelési stratégia a kimenetekhez.
- [ ] A Metal kompozitor funkcióinak hordozható wgpu változata és platformfüggetlen színkezelés.
- [x] [Rust hangkeverő](Crates/StudioEngine/Source/AudioEngine.rs) 48 kHz-es sztereó f32 pufferrel, lineáris újramintavételezéssel, bemenetenkénti erősítéssel, csúcsszintméréssel és kimeneti korlátozással.
- [x] Nem blokkoló hangátadás, időbélyeg szerinti illesztés és videóképenként 800 sztereó mintapár a közös AAC-sávon.
- [x] Bemenetenkénti óraigazítás, 0–2000 ms késleltetés és csúcs/RMS kijelzés felvétel közben. A teszt két órairány eltérését ellenőrzi egy órányi szimulált időbélyegen.
- [x] Monó PCM16 USB-mikrofon, sztereó tömörítetlen PCM24 beépített bemenet és Float32 rendszerhang dekódolása. A 250 ms-os puffer a későn érkező csomagokra vár, az időbélyegek megmaradnak.
- [x] [A végső mix monitorozása](Frontend/Source/Renderer/Services/AudioMonitor.ts) felvétel közben. A kapcsoló alapból kikapcsolt. A 48 kHz-es PCM a Web Audio kimenetre kerül 25%-os erősítéssel, külön a felvételi hangerőtől.
- [ ] Fejhallgatós késés, hosszú fizikai óraeltérés, csatornánkénti monitorozás és külön hangsávok mérése.
- [x] Grafikai és média-jelenetek egymásba ágyazása, ciklusvédelem, hivatkozások követése átnevezéskor. Legfeljebb 8 szint és 16 látható réteg.
- [x] [Kamerák és kijelzők párosítása importáláskor](README.md#transfer-a-studio-profile), jelenetenként. A régi v1 fájlok eszközazonosítóit is töröljük az importált példányból. [Ellenőrzések](#profile-pairing).
- [ ] Átvitel második Macre a natív fájlválasztóval. Kamera és kijelző hozzárendelése, majd előnézet ellenőrzése újraindítás után.
- [x] [Külön kamerák és kijelzők beágyazott jelenetekben](#nested-devices). Az ismételt eszközök közös képet adnak, rétegenként külön transzformációval.
- [x] [Négy generált élő forrás terhelésmérése](#live-input-load) előnézettel, külön MP4 és RTMP kimenettel, majd együtt. A mérés elkészült, a 0,1% alatti cél nem teljesült.
- [ ] Két fizikai kamera és két kijelző egyidejű próbája előnézetben, felvétel és helyi adás közben. Ellenőrizni kell a képfolytonosságot, az egyszeres rendszerhangot és az ismételt leállítást.
- [ ] Serde, SQLite, migrációk, strukturált hibák, naplózás és diagnosztika.

<a id="p3"></a>
## 3. Meglévő Vue stúdió

- [x] [Helyi tesztfuttató](Scripts/LocalChecks.ts) gyors és teljes móddal, elkülönített [Tauri UI-próbával](Apps/Desktop/Source/UiChecks.js).
- [x] [Kimeneti UI-teszt](Scripts/CheckOutputs.ts) helyi RTMP-fogadóval, MP4-mentéssel és a négy eredmény visszaolvasásával.
- [x] Mikrofonválasztás, bemenetenkénti fejhallgató-gomb, a nem támogatott források letiltása, helyi diagnosztikai összefoglaló.
- [x] Verziózott beállítások, régi formátum olvasása, kulcsmentes biztonsági másolat. Írási hiba esetén a párbeszédablak nyitva marad.
- [x] A jelenetgyűjtemény helyreállítása az előző érvényes mentésből. Az élő váltás tárolási hibánál el sem indul, natív hiba esetén visszaáll a régi jelenet. [Hibapróbák](Frontend/Tests/ProfileStorage.test.ts).
- [ ] A régi felület minden műveletének igazolása. A [lefedettségi táblázat](#ui-checks) külön jelzi a hiányzó bekötéseket.

- [x] Az Electron indítását és ablakkezelését Tauri 2 váltotta fel. A Vue a típusos szolgáltatásokat használja, a globális `window.desktop` híd megszűnt.
- [ ] A régi szolgáltatások funkcióegyezésének ellenőrzése, különösen az OAuth, az Xbox és a frissítések esetében.
- [x] A main ágról átvett [StudioView](Frontend/Source/Renderer/Views/StudioView.vue), felső sáv, négy panel, régi párbeszédablakok és hét beállítási oldal betöltése.
- [x] [Tauri-adapter](Frontend/Source/Renderer/Services/NativeStudio.ts), kijelzőválasztás, Record gomb, élő hangerő, némítás és csatornakésleltetés. Felvétel előtt a kívánt bemeneteket engedélyezni kell.
- [x] [Metal kompozitor](Platforms/MacOS/MetalCompositor.rs) első változata. Egy kijelző fölé 384 × 48 pixeles, átlátszatlan felirat kerül az előnézeten és a mentett fájlban.
- [x] [Jelenetgyűjtemény](Frontend/Source/Renderer/Services/SceneCollection.ts) verziózott helyi mentéssel, visszatöltéssel, hibás adatok biztonsági másolatával és sorrendkezeléssel.
- [x] Window Capture a régi forráslistában. Az ablak és a tulajdonos folyamat azonosítóját indításkor ellenőrizzük. A kiválasztást jelenetváltás és újraindítás után meg kell ismételni.
- [x] Text, Color Source és Image a régi tulajdonságablakban. A 384 × 48-as sáv szövege, háttérszíne és 40 × 40-es logója külön szerkeszthető.
- [x] [Edit layout](Frontend/Source/Renderer/Components/Layout/PreviewOverlay.vue) a régi előnézetben. Mozgatás, fogantyús méretezés, igazítóvonalak, zárolás, mentés. A Shift feloldja a képarányt, az Option kikapcsolja az igazítást.
- [x] [Többrétegű Metal-kompozitor](Platforms/MacOS/SceneRenderer.rs). A rétegsorrend, az átlátszó szöveg és a pozíció közös az előnézetben és az MP4-ben. Szerkesztés közben a Vue kicsinyített képet mutat.
- [x] [AVFoundation](Platforms/MacOS/VideoSources.rs) videófájlok a Media Source ablakban. MP4, MOV és M4V ismétlése, több párhuzamos videó.
- [x] Video Capture Device eszközlista, mentett azonosító, engedélykérés és képkockák fogadása a natív adapterben.
- [x] [Médiahang](Platforms/MacOS/MovieAudio.rs) a felvételen. Az első hangsáv ismétlődik, a 48 kHz-es sztereó keverőbe kerül, forrásonként 0–200% hangerővel. A rejtett és némított források kimaradnak.
- [x] [Rétegvezérlők](Frontend/Source/Renderer/Components/Layout/LayerControls.vue) élő szerkesztéshez. Forgatás ±180°, négyoldali vágás, 0–100% fedettség, visszaállítás és mentés.
- [x] Változatlan képkockák újrafelhasználása. Ugyanazon fájl egyszerre induló rétegei közös videódekódert használnak.
- [x] Öt másodperces, képet nem mentő kamerateszt név szerinti eszközválasztással.
- [ ] Fizikai kamera élő képe, engedélymegtagadás és lecsatlakozás ellenőrzése. Jelenleg nincs csatlakoztatott fizikai kamera.
- [x] A jelenet videófájljainak közös szüneteltetése, folytatása és újraindítása. A szünet a média képét és saját hangját érinti. A felvétel és az élő bemenetek folytatódnak.
- [x] A régi Scenes panel Cut, Fade, Slide és Swipe átmenetei. Az időtartam 50–5000 ms, a választás megmarad újraindításkor. Az előző kép kimerevedik az átmenet idejére, a médiahang azonnal vált.
- [ ] Forrásonkénti lejátszás, keresés, élő média-hangerő, hangátúsztatás és hosszú GPU-terhelés.
- [ ] Eltérő kamerák és kijelzők közötti élő váltás, ablakos jelenetek cseréje. Jelenleg ezekhez le kell állítani a rögzítést.
- [x] Jelenetmásolás, felső grafikai és médiarétegek csoportosítása, kapcsolt jelenetek, visszavonás és újraalkalmazás 30 lépésig. A jobb gombos menü leállított előnézet mellett használható.
- [x] Többes kijelölés és másolás a Sources panelen. Jelenetek között is működik, megtartja a sorrendet, új neveket ad és egyben vonható vissza a beillesztés vagy törlés.
- [x] [Forgatott rétegek szerkesztése](Frontend/Source/Renderer/Components/Layout/PreviewOverlay.vue) a saját tengelyek mentén. A mozgatás a befoglaló téglalapot illeszti. Escape megszakítja a húzást, a nyilak 1, Shift mellett 10 képpontot mozgatnak.
- [ ] Böngésző, dokkolható panelek és régi kimeneti profilok.
- [x] A StudioView eszközsávja külön került a képtől. A Metal figyelembe veszi a címsor magasságát, szerkesztés után a korábbi vászon eltűnik.
- [x] [Globális gyorsbillentyűk, menüsávikon és kilépési megerősítés](Apps/Desktop/Source/DesktopSettings.rs). A helyi próba ellenőrzi a regisztrációt és annak feloldását.
- [x] Fit és Fill előnézet Metalon, Canvas módban és a szerkesztési rétegen. A kimenet felbontása változatlan.
- [x] Advanced → Media priority. Az új videós munkaszálak az öt macOS-prioritás egyikét kérik. A natív teszt mind az öt szintet lekérdezte külön szálon.
- [ ] További beállítások, fordítások, sötét téma, Retina és akadálymentesség. WKWebView regressziós tesztek.

<a id="p4"></a>
## 4. Adás és felvétel

- [x] [Helyi Rust-kimenet](Crates/StudioEngine/Source/Stream.rs) és [tesztfogadó](Crates/StudioEngine/Examples/Receiver.rs). A felvétellel közös H.264 kódoló, 48 kHz-es sztereó PCM, időbélyegzett TCP-csomagok, külön küldőszál és 48 csomagos sor. Csak 127.0.0.1, alapból kikapcsolva.
- [x] [RTMP és RTMPS](Crates/StudioEngine/Source/Publish.rs) egy célra, saját VideoToolbox H.264 kódolóval és [AudioToolbox AAC-LC](Platforms/MacOS/Aac.rs) hanggal. Az adás helyi fájl írása nélkül is elindítható.
- [x] A régi Stream és Output lapról megadható a szerver, a külön kezelt kulcs, a két bitráta, az újracsatlakozási idő és a próbák száma. A kulcs csak memóriában marad.
- [x] Korlátozott küldési sor, automatikus újracsatlakozás, friss fejlécek és kulcskép. Torlódáskor csökken a célbitráta, jó kapcsolatnál fokozatosan visszaáll.
- [x] [Független kimenetek](Platforms/MacOS/OutputControl.rs). A Record és a Go Live bármilyen sorrendben indítható. A fájl kulcsképpel indul, lezáráskor a keverő a videó végéig kiírja a hangot. Az adás leállítása nem módosítja a fájl bitrátáját.
- [x] Tartós RTMPS-hiba esetén a felület mutatja a próbálkozások számát. A keret kimerítése után az adás újraindítható a felvétel megszakítása nélkül.
- [x] [Videóprofil](Crates/StudioEngine/Source/VideoProfile.rs) a Video lapon. Páros kimeneti méret 320 × 180 és 3840 × 2160 között, egész 1–120 FPS és 23,976 / 29,97 / 59,94 FPS, választható jobb minőségű lekicsinyítés. Az adás és a felvétel képmérete külön választható, az ütemezés közös. A hang órája 48 kHz marad.
- [x] Output → Recording folder a Movies mappán belül. A Fit/Fill előnézet beállítása újraindítás után is megmarad.
- [x] A Video lapon az üres felvételi mező követi az adás felbontását. Eltérő méretnél a Metal közös 16:9-es képet készít, a VideoToolbox kimenetenként méretez.
- [x] A tört képfrekvenciák időalapja 24000/1001, 30000/1001 és 60000/1001. A képkockaszámból számított időbélyegek a 48 kHz-es hangórához igazodnak.
- [x] Rövid 1440p és 4K tesztek két hardveres kódolóval, mindkét indítási sorrendben.
- [ ] 4K60 képkieséseinek csökkentése, majd 120 FPS hardveres terheléspróba.
- [x] [RTMPS-kimaradás](Scripts/LocalTls.ts) a régi kezelőfelületen, automatikus visszakapcsolódás és a párhuzamos MP4 ellenőrzése.
- [x] Kétperces helyi RTMPS-terhelés 1080p60 felbontásban, hanggal és párhuzamos MP4-gyel.
- [x] [Külön videóprofilok](Frontend/Source/Renderer/Services/RecordingProfiles.ts). Az MP4 12 vagy 24 Mb/s célértéket használ. Az RTMP(S) saját bitrátával, kulcsképközzel és adaptív szabályozással működik. Közös Metal-kép, külön VideoToolbox-munkamenetek.
- [x] [Terheléskezelés](Platforms/MacOS/LiveRecorder.rs). A stúdió rögzítője és a hálózati kódoló külön-külön legfeljebb 15 képet pufferelhet. A közvetlen képernyőrögzítés továbbra is 7 pufferes. Ha a rögzítő három képnél nagyobb késésbe kerül, az előnézet átmenetileg kb. 30 FPS-re vált. Hat képidő felett vagy telt sornál 15 FPS-re lassul, majd lépésenként visszaáll. A két kimenet időalapja változatlan.
- [x] [Kétórás helyi RTMPS-próba](README.md#extended-local-check) külön kódolókkal, párhuzamos MP4-gyel. A futás végigment, a képkiesési cél nyitott.
- [x] [Képidők mérése](README.md#frame-diagnostics) a forrásoknál, a Metal-képküldésnél, a sorban, mindkét kódolónál, az írásnál és a hangfeldolgozásnál.
- [x] Statikus rétegek újbóli felhasználása, közvetlen képpuffer-átadás és a felesleges H.264-másolás elhagyása. Torlódáskor az időbélyeg kitartja az előző képet, az elmaradt ismétlések száma külön látható.
- [x] [Rövid terhelési próba](README.md#short-load-check) és [naplóellenőrző](Scripts/CheckFrameLoss.ts) külön kódolókkal, képtartás, ismétlés és hálózati kihagyás mérésével.
- [x] [Média-előtöltés](Platforms/MacOS/VideoSources.rs), [veszteségmentes képtárolás](Platforms/MacOS/MovieCache.rs) és [PCM-ismétlés](Platforms/MacOS/MovieAudio.rs). A fájljelenet legfeljebb 15 képidő elmaradást hozhat be, a kamera és a képernyő küldése nem vár a sorra.
- [x] [Élő képernyőterhelés](README.md#live-screen-load-check) ScreenCaptureKit kijelzőszűrővel. A saját 640 × 360 pontos mozgó tesztablak képe 1920 × 1080 kimenetre kerül. A stúdiópróbában videóbetét és generált hang is van. A mikrofon és a rendszerhang kikapcsolva marad.
- [x] [Kimenetváltás](Platforms/MacOS/OutputControl.rs) háttérben előkészített VideoToolbox-kódolóval és külön fájllezárással. A rögzítő választja a képhatárt és a hang végét. Leállításkor megvárja a folyamatban lévő lezárást.
- [x] Közös NV12 kép, változatlan formátum a kimenetek kapcsolásakor, külön bitráták. Újracsatlakozás alatt az adáskódoló kihagyja az elküldhetetlen képeket, majd kulcsképpel folytatja.
- [x] A [képernyő képkockái](Platforms/MacOS/SceneRenderer.rs) négy időközben tárolhatók. Legfeljebb három képidő hozható be korábban beérkezett, különálló képekkel. A kamera a gép óráját követi.
- [x] [Közös H.264-kép](Platforms/MacOS/NetworkOutput.rs) azonos fix bitráta, kétmásodperces kulcsképtáv és egyező AVC-fejlécek esetén. Eltérő vagy dinamikus profilnál megmarad a két külön kódolás.
- [x] Az NV12-átalakítás [külön szálon](Platforms/MacOS/LiveRecorder.rs) dolgozik a kódolókkal párhuzamosan. A 15 helyből 12 bemeneti kép, egy átalakítás és két kész kép fér el.
- [x] [Képidőmérés](Scripts/CheckFrameLoss.ts) külön a színkonverzió előtti várakozásra, a teljes rögzítési sorra és a hálózati kódoló sorára. A 16,67 ms feletti hívások száma külön látható.
- [x] Teljes leállításkor a rögzítő megvárja a hálózati képkódolót, majd lezárja a csomagok sorát. A hálózati küldőre legfeljebb 300 ms-ig vár. Adás közbeni kimenetváltáskor a fájlíró tovább fut.
- [x] [A GPU-idők elkülönítése](README.md#isolate-gpu-and-encoder-costs). Külön mérhető a jelenet Core Image-kernelje, az előnézet Metal-parancspuffere és a teljes renderhívás. A [gépszintű GPU-mérés](Scripts/SampleGpu.ts) más alkalmazások terhelését is tartalmazza.
- [x] A VideoToolbox megkapja az NV12-bemenet leírását. Ellenőrzött méret, 420v formátum és IOSurface esetén a kezdeti kódoló pufferkészlete használható. Eltérő profilnál a hálózati sor hossza is szabályozza az előnézetet.
- [x] [A Metal-beküldés, az átadás és a befejezés mérése](#render-waits). Változatlan rétegek újrafelhasználása, egy előkészíthető kép és sorhelyes leállítás. Az NV12 kódoló nulla képkockás késleltetést kér.
- [ ] Élő képernyőn a 0,1% alatti cél ismételhető elérése. Külön mérendő a képernyőréteg frissessége, az induláskori renderelés és az időnkénti hosszú kódolás.
- [ ] Kétórás RTMPS-próba részletes időzítéssel. A korábbi 112–114. perc kiváltó oka a régi naplóból nem állapítható meg. A négykódolós próba a torlódás mechanizmusát igazolta.
- [ ] SRT, mért hálózati sebesség és nyolcórás terhelés.
- [x] [MP4-helyreállítás](README.md#recover-an-interrupted-recording) az új felvételekhez. Induláskor jelzés, kézi helyreállítás az Output lapon. Az aktív fájlok kimaradnak, az eredeti és a már létező másolat megmarad.
- [x] Megszakított kétperces felvétel helyreállítása és újrapróbálkozás megtelt köteten, helyfelszabadítás után. [Mérési napló](#recovery-check).
- [x] Többórás idővonalú, 4 GiB feletti megszakított MP4 helyreállítása gyorsított írással. [Mérési napló](#large-mp4).
- [ ] Többórás valós idejű StreamStudio-felvétel megszakítása, majd a sávvégek és a szinkron ellenőrzése.
- [ ] MKV, MOV, többsávos hang, fájldarabolás.
- [ ] Több cél és felbontás, célonkénti hibakezelés. Külső próbaadás csak egyeztetve.

<a id="p5"></a>
## 5. Haladó funkciók

- [ ] Elkülönített böngészőforrás és a kamera hardveres ellenőrzése. Xbox-lehetőségek vizsgálata.
- [x] [Hangszűrők](Crates/StudioEngine/Source/Filters.rs) a keverőben. RNNoise 48 kHz-es mono feldolgozással, zajkapu, kompresszor és limiter. A mikrofon és a rendszerhang külön állítható.
- [x] A 44,1 kHz-es USB-mikrofon 441 mintás blokkjait az RNNoise előtt 480 mintára alakítjuk, majd az eredeti mintavételre vissza. A beszédpróba kizárólag memóriában futott.
- [x] [Mikrofonhiba elkülönítése](README.md#microphone-disconnects) felvétel és adás közben. A munkamenet nem vált át másik bemenetre. [Mérési napló](#mic-check).
- [ ] Fizikai USB-kihúzás és visszadugás mentett, majd alapértelmezett mikrofonnal. Ellenőrizni kell a figyelmeztetést, a rendszerhangot, a képet és a mikrofon visszatérését újraindítás után.
- [x] [Helyi keverőbeállítások](Frontend/Source/Renderer/Services/MixerPreferences.ts) csatornánként. Hangerő, 0–2000 ms késés és mikrofonazonosító. A bemenetek némítva, a monitorozás kikapcsolva indulnak.
- [x] A mikrofon és a rendszerhang szűrőinek külön mentése, sorba rendezett módosítások és visszaállítás sikertelen élő alkalmazáskor. Induláskor mindkettő némított.
- [ ] Valódi bemenetek szűrt hangjának visszahallgatása, további eszközök, alkalmazásonkénti hang, panoráma, EQ és expander.
- [x] [Zöld és kék háttér kivágása](Platforms/MacOS/ColorEffects.rs) állítható erősséggel, fényerő, kontraszt és telítettség. A rétegenként mentett értékek a Metal kompozitorban érvényesülnek.
- [ ] Színmintavétel, színvisszaverődés csökkentése, további GPU-effektek és HDR.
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
| 1080p60 és UI | 16,67 ms képkockánként, 60 FPS | A kétperces, fordítás nélküli tesztben az adás és az MP4 7202 friss képet kapott. Az előnézet 6848 képet mutatott. Terhelés alatt további optimalizálás kell. |
| Kép és hang eltérése | 20 ms alatt | Szintetikus tesztjel 0,063 ms. Élő képpel és generált hanggal legfeljebb 8,81 ms. A két valódi hangbemenet között legfeljebb 5,67 ms. A három jelút közös, hosszú próbája nyitott. |
| Motor miatti képkockavesztés | 0,1% alatt | 🟡 A 12 Mb/s-os MP4 és a 4 Mb/s-os RTMP három rövid képernyőpróbája 7,365%, 4,676% és 5,937%. A cél továbbra is nyitott. A korábbi kétórás mérés 6503/432 268 (1,50%). |
| 8 órás terhelés | Stabil memória, CPU/GPU/RAM napló | Mérésre vár |
| További profilok | 1440p60 és 4K60 | 🟡 Rövid 1440p59,94 és 4K29,97 próba képidőhézag nélkül. 4K60-nál a felvétel 405 képkockahelyéből 82 üres maradt. |

- [ ] CI futtassa a `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`, `cargo build --release` parancsokat és a frontend ellenőrzéseit.
- [ ] Dokumentált publikus API-k, indokolt és izolált `unsafe`, hibautak tesztje, indokolatlan `unwrap` és `expect` nélkül.

<a id="ui-checks"></a>
## A régi felület ellenőrzése · 2026-12-18

A korábbi StudioView felület megmaradt. Az előnézetet a CaptureView kezeli, a rétegek szerkesztését a LayerControls segíti. A használaton kívüli PreviewCanvas kikerült.

| Terület | Ellenőrzött működés | Nyitott feladat |
| --- | --- | --- |
| Stúdió | Négy panel, Record és Go Live mindkét sorrendben, leállítás megszakítása és jóváhagyása, RTMPS-keret kimerítése és kézi újraindítás | Külső szolgáltatói hálózat |
| Beállítások | Mind a hét oldal tartalma megjelenik, profil exportálása és import előnézete, Mégse és OK, helyi mentés, egyedi videóprofil és felvételi mappa, öt natív médiaprioritás | Automatikus frissítések |
| macOS | Ctrl + Shift + Command + F8 regisztrálása és feloldása, menüsávikon és kilépési beállítás ellenőrzése | Fizikai billentyűpróba másik alkalmazásból, kézi kilépési próba |
| Jelenetek és források | Létrehozás, másolás, visszavonás, átnevezés helyi menüből, tulajdonságablak, elrejtés, zárolás, törlés | Egérrel átrendezés, átmenet lejátszása a felületről |
| Forráskatalógus | A jelenettár tesztje elfogadja a kijelzőt, ablakot, kamerát, médiát, képet, szöveget és színt | Game Capture, Xbox, böngésző, beágyazott jelenet és két külön hangforrás elutasítva. A választóban letiltva. |
| Előnézet | Szövegréteg, előnézet indítása és leállítása, szerkesztő újranyitásakor megmarad a 15°-os érték, billentyűs mozgatás | Képpontok, egérrel méretezés és több ablakméret vizsgálata |
| Keverő | Mikrofonválasztó, némítás, hangszűrők és a monitor külön útvonalainak egységtesztje | A csatornánkénti monitorozás és a mikrofonváltás fizikai hangpróbája. |
| Külső szolgáltatások | A natív adapter kódjának ellenőrzése | OAuth, Xbox, automatikus hardver- és hálózatmérés, frissítés |

A [parancsok](README.md#automated-local-checks) közül a gyors kör 41 Bun- és 31 Rust-tesztet futtat. A teljes kör külön WebView-ban dolgozik, élő adás, fájlrögzítés és valódi bemenetek nélkül. A korábbi hardverméréseket alább külön tartjuk nyilván.

### RTMPS-kimaradás a régi felületről

A `bun run check:rtmps` egyedi teszttanúsítványt és két helyi fogadót használ. A TLS-kapcsolat 4,2 másodperc után megszakad. A felület állapota **LIVE → RECONNECTING → LIVE**. A felvétel közben aktív marad, és az adás után áll le. A hálózati próba kikapcsolja az animációkat az ideiglenes profilban, a külön UI-próba bekapcsolva hagyja őket. A teszt ellenőrzi, hogy egyetlen MP4 keletkezik, és abban legalább 60 képkockával több van, mint a két fogadott szakaszban együtt.

| Intel Mac · 1080p60 | Dekódolt kép | Átlagos hangszint |
| --- | ---: | ---: |
| Első TLS-kapcsolat | 251 | −21 dB |
| Újracsatlakozás után | 195 | −21,1 dB |
| Párhuzamos MP4 | 780 | −21 dB |

Ez helyi, szándékosan megszakított kapcsolat. A publikus szolgáltatói hálózat és a hosszú kimaradás külön próbát igényel.

### Külön kimenetek és tört képfrekvenciák

A `bun run check:profiles` az Intel Macen a régi felületet, két VideoToolbox-kódolót és helyi RTMP-fogadót használt. Az FFmpeg mind a hat H.264-videót és mindegyik 48 kHz-es AAC-hangsávot dekódolta. A két kimenet eltérő időpontban indult és állt le.

| FPS | MP4 mérete | MP4 képkocka | RTMP mérete | RTMP képkocka | Hiányzó képidő MP4 / RTMP |
| ---: | --- | ---: | --- | ---: | --- |
| 59,94 | 2560 × 1440 | 408 | 1280 × 720 | 422 | 0 / 0 |
| 29,97 | 3840 × 2160 | 203 | 1920 × 1080 | 208 | 0 / 0 |
| 23,976 | 1280 × 720 | 161 | 2560 × 1440 | 166 | 0 / 0 |

A végső három futásban a rögzítő nem jelzett ismétlést vagy kiesést. A próba minden dekódolt kép időbélyegét ellenőrzi. A bemenet egy ismételt, generált 480 × 270-es mozgókép 880 Hz-es teszthanggal. A mérés a kimeneti terhelést vizsgálja. A natív 4K-kijelző rögzítése és a tartós terhelés külön mérendő.

### 4K60 terhelés · optimalizálás szükséges

A `bun run check:uhd60` a helyi 1080p60-adás mellett 4K60-as MP4-et rögzített. Mindkét fájl dekódolható. A hiányzó képeket az első és utolsó időbélyeg közötti képkockahelyekből számoltuk.

| Kimenet | Dekódolt kép | Hiányzó képkockahely | Hiány aránya |
| --- | ---: | ---: | ---: |
| 3840 × 2160 MP4 | 323 | 82 / 405 | 20,25% |
| 1920 × 1080 RTMP | 324 | 53 / 377 | 14,06% |

A motor 14 ismétlést, 82 kitartott képkockahelyet, 2 eldobott videóbemenetet és 0 kiesett hangblokkot jelzett. Ezek külön számlálók, nem adhatók össze. A hálózati kódoló 0 kihagyást jelzett. Következő lépés a közös renderelés, az NV12-konverzió és a kódolók várakozási idejének külön mérése.

### Tartós RTMPS-hiba és egyedi profil

A `bun run check:outage` a Video lapon 960 × 540 képpontot és 25 FPS-t állított be. A helyi TLS-kiszolgáló megszakította az adást és mindkét újracsatlakozást elutasította. A felület jelezte a **2 / 2** próbát és a **FAILED** állapotot. A Go Live gomb újraindította az adást. A Test Clips mappában egy végig futó MP4 készült.

| Helyi kimenet | Dekódolt kép | Átlagos hangszint |
| --- | ---: | ---: |
| Hiba előtt | 105 | −21 dB |
| Kézi újraindítás után | 81 | −21 dB |
| Párhuzamos MP4 | 380 | −21 dB |

### Kimeneti teszt a régi felületről

A `bun run check:outputs` külön ideiglenes mappát használ. A fájlválasztó a generált videót adja vissza. A teszt a Custom célpontot a beállításokban hozza létre, ellenőrzi a kulcs kihagyását a mentésből, majd a némított bemenetek figyelmeztetésén keresztül indít adást. A két kimenet átfed, az előbb indítottat állítja le először.

| Indítás sorrendje | MP4 képkocka | RTMP képkocka | Átlagos jelszint MP4 / RTMP |
| --- | ---: | ---: | --- |
| Felvétel, majd adás | 199 | 220 | −21 / −21,1 dB |
| Adás, majd felvétel | 198 | 203 | −21 / −21,1 dB |

A négy 1920 × 1080-as H.264-videó és 48 kHz-es AAC-hangsáv dekódolható. A kimenetek eltérő időpontokban indultak és álltak le, a képszámokból nem számolható képkiesés. A teszt nem mér akusztikus késést.

<a id="render-waits"></a>
## Renderelési és kódolási várakozások · 2026-12-26

A [négyforrásos mérőprogram](https://github.com/spilo-music/StreamStudio/commit/1d92e2e) az előző közzétett állapot. Azonos 1080p60 profillal, külön mintageneráló szállal, négy generált bemenettel, 12 Mb/s MP4 és 4 Mb/s helyi RTMP kimenettel készült az új összehasonlítás. A gépen továbbra is egy kijelző és két virtuális kamera látszott. A fizikai rögzítés, a hangforrások és a képernyőre rajzolás terhelése kimaradt.

A [kompozitor](Platforms/MacOS/SceneRenderer.rs) változatlan képnél megőrzi a réteg transzformációját és effektjeit. Új bemeneti képnél az összes rá hivatkozó réteg frissül. Az élő Metal-feladatokat külön szál várja meg, a kész képeket sorrendben adja át, leállításkor az utolsó feladatot is bevárja. A [kódoló](Platforms/MacOS/LiveRecorder.rs) az NV12 útvonalon `MaxFrameDelayCount=0` értéket kér. Ezt a helyi VideoToolbox elfogadta. A beállítás a kódolón belül visszatartható képeket korlátozza, a kódolás időigénye megmarad.

Az alábbi arány a teljes kimeneti idővonal ismételt és kitartott képidőit mutatja a [naplóellenőrző](Scripts/CheckFrameLoss.ts) alapján. Az előnézeti FPS a 30 másodperces mintavétel alatt kiolvasott képek átlaga.

| Helyi változat | Csak előnézet FPS | MP4 | RTMP | MP4 és RTMP |
| --- | ---: | ---: | ---: | ---: |
| Kiindulás | 54,33 | 110/1907 (5,77%) | 135/1905 (7,09%) | 105/1909 (5,50%) |
| Rétegek újrafelhasználása és kódolóbeállítás | 45,73 | 107/1909 (5,61%) | 172/1909 (9,01%) | 101/1903 (5,31%) |
| Külön befejező szál | 51,63 | 46/1903 (2,42%) | 111/1906 (5,82%) | 109/1906 (5,72%) |
| Ismétlés az átadás mérésével | 50,10 | 46/1909 (2,41%) | 77/1907 (4,04%) | 80/1907 (4,20%) |

Átlagidők ms-ban, kiindulás → utolsó futás. A [mérési szakaszok](README.md#isolate-gpu-and-encoder-costs) átfednek. Az utolsó két oszlop csak az új útvonalon mérhető.

| Üzemmód | Teljes render | Rögzítési sor | MP4 kódolás | RTMP sor | RTMP kódolás | Beküldés | Átadás |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Csak előnézet | 6,15 → 7,75 | – | – | – | – | 1,99 | 0,50 |
| MP4 | 6,65 → 6,55 | 4,86 → 3,37 | 9,57 → 8,51 | – | – | 1,58 | 0,38 |
| RTMP | 8,24 → 7,17 | 1,86 → 1,98 | – | 5,21 → 4,43 | 9,34 → 9,12 | 1,79 | 0,48 |
| MP4 és RTMP | 7,16 → 7,80 | 9,43 → 10,09 | 11,30 → 11,27 | 2,29 → 2,04 | 12,94 → 12,68 | 1,88 | 0,56 |

Az utolsó körben a külön felvételből 1901, a helyi adásból 1905, a kettős kimenet mindkét fájljából 1873 képet dekódolt az FFmpeg. A hálózati kihagyás nulla. A felvétel önmagában mindkét új próbán javult. A kettős kimenet rögzítési sora viszont mindkét próbán lassabb volt, az önálló előnézet FPS-e csökkent. A terhelés ingadozott, az egyes módosítások önálló hatása nem bizonyított. A 0,1% alatti cél egyik esetben sem teljesült.

- [ ] Kettős kimenetnél az átalakítás előtti várakozás, az átadás és a két kódoló kiugrásainak időbeli összevetése. Az utolsó körben az átadás maximuma 93,24 ms, a két kódolóé 193,85 és 205,75 ms volt.

A gyors helyi ellenőrzésben 45 frontend- és 31 motorteszt sikerült. A teljes Rust-munkaterületen 66 teszt átment, 13 külön indítható próba kimaradt. A külön `transformed_pixels` Metal-próba ellenőrizte az ismételt rétegek frissítését, a változatlan réteg megtartását és az újrafelhasznált kép átadását másik szálra. Clippy, rustfmt és a módosított szkript Prettier-ellenőrzése sikerült.

<a id="live-input-load"></a>
## Két kamera és két kijelző terhelésmérése · 2026-12-25

A [beágyazott eszközök támogatása](https://github.com/spilo-music/StreamStudio/commit/e22dd0f) felkerült a GitHubra. Helyben a [hardveres próba](README.md#two-cameras-and-two-displays) a leltárnál megállt. A motor egy kamerát és egy kijelzőt jelzett. A rendszerben egy 3440 × 1440-es kijelző és két virtuális kamera látszott, utóbbiak közül csak a Camo szerepel az alkalmazásban.

A [mérőprogram](Scripts/CheckLiveInputs.ts) alapmódjában két 1920 × 1080/60 és két 1280 × 720/30 mozgó [tesztminta](Platforms/MacOS/LiveInputLoad.rs) került négy külön negyedbe. A Metal-kompozitor és a hardveres H.264 kódolók 1080p60 profillal futottak, a mikrofon és a rendszerhang kikapcsolva maradt. Az első helyi futásban a tesztképek előállítása és az előnézet olvasása egy szálon történt. Az előnézeti puffer sikeres olvasásait két másodperc bemelegítés után 30 másodpercig számoltuk. A megjelenítés és a fizikai eszközök terhelése kimaradt. A kimeneti számlálók a teljes munkamenetre vonatkoznak.

| Üzemmód | Előnézet FPS | Legnagyobb olvasási szünet | Ismétlés + kitartás / képidő | FFmpeg által dekódolt képek |
| --- | ---: | ---: | ---: | ---: |
| Csak előnézet | 48,90 | 144,8 ms | – | – |
| MP4 12 Mb/s | 33,47 | 163,5 ms | (40 + 15) / 1907 = 2,88% | 1892 |
| Helyi RTMP 4 Mb/s | 31,87 | 247,3 ms | (59 + 1) / 1909 = 3,14% | 1908 |
| MP4 és helyi RTMP | 28,80 | 267,4 ms | (107 + 87) / 1911 = 10,15% | 1824 mindkét fájlban |

A [képkockavesztés ellenőrzése](Scripts/CheckFrameLoss.ts) mindhárom kódolt esetben teljes számlálókat talált, de a 0,1% alatti feltétel egyikben sem teljesült. A hálózati sor nem hagyott ki képet. A kettős kimenetnél a rögzítő sorában átlagosan 19,36 ms, legfeljebb 387,94 ms volt a várakozás. A közös mérőszál kijelzőnként 1706, kameránként 888 mintát adott át. A mintagenerálás is lemaradt, ezért a kódolók önálló hatása ebből nem állapítható meg.

A második futásban a tesztképek előállítása külön szálra került. A mérőprogram ezt a változatot használja.

| Üzemmód | Előnézet FPS | Legnagyobb olvasási szünet | Ismétlés + kitartás / képidő | FFmpeg által dekódolt képek |
| --- | ---: | ---: | ---: | ---: |
| Csak előnézet | 42,63 | 151,1 ms | – | – |
| MP4 12 Mb/s | 30,03 | 163,4 ms | (76 + 24) / 1910 = 5,24% | 1886 |
| Helyi RTMP 4 Mb/s | 30,87 | 179,4 ms | (69 + 15) / 1908 = 4,40% | 1893 |
| MP4 és helyi RTMP | 28,83 | 91,4 ms | (21 + 3) / 1909 = 1,26% | 1906 mindkét fájlban |

A kettős kimeneten a rögzítő sorában átlagosan 3,25 ms, legfeljebb 104,61 ms volt a várakozás. Kijelzőnként 1906, kameránként 960 tesztkép készült. A két külön kimeneti próba rosszabb eredményt adott, így a különbségből nem következik tartós javulás. A hálózati kihagyások száma ismét nulla volt. A képidőre vonatkozó cél mindhárom esetben nyitott maradt.

Következő méréshez két kiterjesztett kijelző és két fizikai kamera szükséges. A `bun run check:live-inputs --hardware` újra ellenőrzi a darabszámokat. Az egyszeres rendszerhangot külön, ellenőrzött tesztjellel kell mérni. A helyi gyors ellenőrzés 45 frontend- és 31 motortesztet futtatott sikeresen. A teljes Rust-munkaterületen 66 teszt sikerült, 13 külön indítható próba kimaradt. A Clippy, rustfmt és a módosított szkript Prettier-ellenőrzése sikerült.

<a id="nested-devices"></a>
## Beágyazott kamerák és kijelzők · 2026-12-25

A [jelenettár](Frontend/Source/Renderer/Services/SceneCollection.ts) a forrás saját jelenetéből veszi a kijelzőt. A hiányzó párosítást a réteg nevével jelzi. A látható ablak továbbra is csak a főjelenetben használható. A [rögzítő](Platforms/MacOS/ScreenCapture.rs) kijelzőnként egy adatfolyamot nyit, rendszerhangot csak az elsőn kér. A [kompozitor](Platforms/MacOS/SceneRenderer.rs) azonos eszközkészlettel élőben is át tud rendezni és ismételni rétegeket.

- Helyi tesztekben 253 frontend- és 66 Rust-próba sikerült, 4 frontend- és 12 Rust-próba alapból kimaradt. Lefedett esetek a többszintű hivatkozás újratöltése, a rejtett és párosítatlan eszköz, az ismétlődő kijelző, a hibás azonosító és a kameracsere elutasítása.
- Külön Metal-próbán a `transformed_pixels` két mesterséges bemenetből három képréteget rajzolt. A pixelek egyeztek ismétléskor és átrendezés után is. Eltérő eszközkészletnél megmaradt az eredeti jelenet. A fizikai többkamerás és többkijelzős mérés még nyitott.
- A külön `layered_movie` felvételi próba egy videófájlból két réteget rajzolt egy dekóderrel. A hardveres H.264 kimeneten 301 bemeneti képből 301 készült el, 0 ismétléssel, 0 kép- és hangeldobással. A WebView-próba 25,7 másodperc alatt sikerült. A rustfmt, Clippy és típusellenőrzés átment. Két tesztfüggvény javítása után az újrafuttatott frontend-tesztek, az ESLint és a Prettier is sikerült.

<a id="profile-pairing"></a>
## Profilátvitel és eszközpárosítás · 2026-12-25

A [profilimport](Frontend/Source/Renderer/Components/Settings/ProfileTransfer.vue) csak kérésre listázza a helyi eszközöket. A kiválasztott kamerák és kijelzők elérhetőségét mentés előtt újra ellenőrzi. Azonos gépen is újra ki kell választani őket. Párosítás nélkül az importált jelenet nem választhatja ki magától az első kijelzőt. Az ablakot az előnézetben kell kiválasztani. A mikrofon és a keverő helyi beállításai megmaradnak, a médiafájlok nem költöznek át.

- [Bun-próbák](Frontend/Tests/StudioProfile.test.ts) ideiglenes tárolóval. Régi azonosítók törlése, változatlan eredeti jelenetek, azonos nevű kamerák külön párosítása, rejtett és zárolt rétegek, elforgatás, eltűnt eszköz elutasítása, mentés és visszaolvasás.
- Helyben a `bun run check:local --lint` sikerült. 251 frontend- és 63 Rust-teszt átment, 4 frontend- és 12 Rust-próba kimaradt. A WebView-próba két egymást követő futáson sikerült, a teljes ellenőrzésben 11,5 másodperc alatt.
- Az elkülönített [WebView-próba](Apps/Desktop/Source/UiChecks.js) memóriában exportálta a profilt. Megszakításkor a jelenetek és a beállítások változatlanok maradtak. A régi eszközazonosítókkal kiegészített profil tényleges importja és újratöltése után mindkét azonosító üres volt. A teszt a megfelelő helyi menüből választja az átnevezést, és DOM-változáskor is ellenőrzi a felület állapotát.
- A második gépes próba és a fizikai USB-mikrofon leválasztása továbbra is nyitott.

<a id="large-mp4"></a>
## Nagy MP4 helyreállítása · 2026-12-24

- Az új [helyreállítási tesztek](Platforms/MacOS/Recovery.rs) közül az automatikus 8000 szakasz után csonka 64 bites hosszmezőt és hiányos indexet vizsgál. A [külön indítható fájlpróba](README.md#recover-an-interrupted-recording) fix méretű pufferekkel ellenőrzi a teljes másolatot. A helyi gyors ellenőrzés 41 adapter- és 31 motortesztje, a macOS-csomag 30 tesztje (köztük 4 helyreállítási egységteszt), a rustfmt és a macOS-csomag Clippy-ellenőrzése sikerült.
- Intel Mac, gyorsított AVAssetWriter-próba egy másodperces célintervallummal. Nyolc másodpercnyi szintetikus H.264-videót (640 × 360, 10 fps) és néma AAC-hangot (48 kHz, sztereó) ismételtünk növekvő időbélyegekkel, majd a folyamat véglegesítés nélkül kilépett. Az eredeti 4 612 295 135 bájt, a 7998 lezárt szakasz 4 611 779 992 bájt. A másolat bájtra egyezett az utolsó teljes indexig. Az 515 143 bájtos lezáratlan vég kimaradt.
- Az FFmpeg végigdekódolta mindkét sávot, 79 980 képkockával, 0 kihagyással és 0 ismétléssel. A 02:13:10 pontra tekerve az eredetiben és a másolatban egyaránt 7997,9 s az utolsó képkocka kezdete és 7999,977 s az utolsó hangblokk kezdete. Az FFmpeg mindkét fájlban ismétlődő szerkesztési listát jelzett (`Duplicated ELST atom`). A teszt nem mér valós idejű terhelést vagy akusztikus szinkront.

<a id="mic-check"></a>
## Mikrofon leválasztása · 2026-12-23

A [mikrofonkezelés felkerült a rust-rewrite ágra](https://github.com/spilo-music/StreamStudio/commit/5063791). A [mikrofon](Platforms/MacOS/Microphone.rs) saját ScreenCaptureKit-adatfolyamot kap. A munkamenet a kiválasztott vagy az induláskor alapértelmezett eszköz azonosítóját használja. Fél másodpercenként ellenőrzi a jelenlétét. Eltűnés vagy natív mikrofonhiba után az előnézet figyelmeztet, a keverő a munkamenet végéig kihagyja az új mikrofoncsomagokat. A már bekevert hang még kifuthat.

- Automatikus ellenőrzés helyben. 62 Rust- és 249 frontendteszt sikerült. 11 külön indítható Rust-próba és 4 frontendteszt kimaradt. A WebView, a típusellenőrzés, az ESLint, a rustfmt és a Clippy átment. A Prettier sortörési hibáját javítottuk, az ismételt teljes formázásellenőrzés sikerült.
- Intel Mac, helyi RTMP és MP4, generált kép és hang, a valódi mikrofon erősítése nulla. A szimulált mikrofonhiba után négy másodperccel még élt az adás, az MP4 nőtt és szabályosan lezárult. Az FFmpeg mindkét kimeneten 372 képkockát és 6,2 másodpercnyi anyagot dekódolt, a hang átlaga −34,3 dB volt. A videó indulása előtti mikrofoncsomagok kiszűrésével 136 helyett 0 hangcsomag veszett el. A kódoló 8 képet ismételt. Külső adás és fizikai leválasztás nem történt.
- A külön 44,1 kHz-es mikrofonpróba két zajszűrőt futtat. Optimalizálatlan fejlesztői fordításnál három mérésen 74, 40 és 201 csomagot ejtett el. A fejlesztői profilban az nnnoiseless csomagot 3-as optimalizálási szintre állítottuk. Két egymást követő 6 másodperces mérés egyenként 264 704 mintakeretet dolgozott fel 0 eldobott csomaggal. A kiadási profil változatlan.
- Az optimalizálás utáni helyi kettős próba mindkét kimenete 363 képkockával, 6,05 s hosszal dekódolható. A rögzítő 0 ismétlést, 0 eldobott videóbemenetet és 0 eldobott hangcsomagot jelzett, a hálózati kódoló 0 kihagyást. A keverő 649 késő mintát jelzett. A gyors ellenőrzésben 41 adapter- és 31 motorteszt sikerült.

<a id="recovery-check"></a>
## Helyi MP4-helyreállítás · 2026-12-23

A javítás [felkerült a rust-rewrite ágra](https://github.com/spilo-music/StreamStudio/commit/04645a4). Az Output lap tárhelyhiánynál vagy a kvóta elérésekor helyfelszabadítást és újrapróbálkozást javasol.

- A `bun run check:local --lint` sikerült. 60 Rust-teszt és 249 frontendteszt átment, 10 Rust- és 4 frontendteszt kimaradt az automatikus futásból. A WebView-próba és a lint sikerült.
- Automatikus próba a [Recovery.rs](Platforms/MacOS/Recovery.rs) fájlban. Részleges írás utáni tárhelyhibánál a másolat eltűnt, az eredeti és a jelölő megmaradt. Az újrapróbálkozás sikerült.
- Intel Mac, szintetikus Metal-felvétel. A rövid és a [kétperces megszakítási próba](README.md#recover-an-interrupted-recording) sikerült. A 22 195 015 bájtos eredetiből 120 lezárt szakasz került a 22 107 471 bájtos másolatba.
- Az AVAssetReader a helyi másolatból 7125 képkockát és 5 757 888 hangmintát dekódolt, mindkét sáv hibamentesen végigért. Az utolsó videó-időbélyeg 119,983 s. A lemezképen végzett első dekódolás összetett állapot- és időellenőrzése elbukott, az ok nem derült ki. A két példány bájtra egyezik. A próba nem igazol folyamatos 60 fps-t.
- Külön 96 MiB-os HFS+ lemezképen, 4 MiB szabad hellyel a natív helyreállító tárhelyhibát jelzett. Nem maradt félkész másolat. Az eredeti bájtra változatlan volt, felszabadítás után a másolat megegyezett az első sikeres helyreállítással.

## Helyi és GitHub-ellenőrzés · 2026-12-19

A [forráskezelés, előnézet, hangkeverő és MP4-helyreállítás](https://github.com/spilo-music/StreamStudio/commit/fc30820) felkerült a `rust-rewrite` ágra. A [Linux CI](https://github.com/spilo-music/StreamStudio/actions/runs/50503548346) az architektúrát és a közös motort ellenőrizte. A natív felvételi és helyreállítási próbák macOS-en futottak.

A [munkamenet, jelenetek és profilok](https://github.com/spilo-music/StreamStudio/commit/dacfcee) a `rust-rewrite` ágon elérhetők. A [Linux CI](https://github.com/spilo-music/StreamStudio/actions/runs/50501898325) az architektúra-ellenőrzést és a hordozható motor tesztjeit sikeresen lefuttatta.

A [Tauri és Rust szétválasztása](https://github.com/spilo-music/StreamStudio/commit/fda01d7) és a [mentési, motor- és függőségjavítások](https://github.com/spilo-music/StreamStudio/commit/1c04cda) felkerültek a `rust-rewrite` ágra. A [Linux CI](https://github.com/spilo-music/StreamStudio/actions/runs/50500852644) sikeresen lefuttatta az architektúra-ellenőrzést és a hordozható Rust motor tesztjeit. A teljes alkalmazás Linux-portja még nyitott.

| Ellenőrzés | Állapot | Mért eredmény |
| --- | --- | --- |
| Források és előnézet | 🟢 Helyben ellenőrizve | WebView alatt másolás, beillesztés, a másolat törlése, majd 15°-os réteg mozgatása 10 képponttal. [Teszt](Frontend/Tests/StudioEditing.test.ts) a többes kijelölésre, zárolásra és forgatott méretezésre. |
| Hangkeverő | 🟢 Helyben ellenőrizve | Mentett hangerő, késés és mikrofonazonosító újratöltése teszttárolóból. A mentett eszköz fizikai leválasztása még nyitott. |
| Megszakított MP4 | 🟢 Helyben ellenőrizve | [Külön gyermekfolyamat](Platforms/MacOS/Recovery.rs) kényszerített leállítása. A másolatból az FFmpeg 60 képkockát (1080p60) és 1 másodpercnyi 48 kHz-es sztereó hangot dekódolt. Az eredeti hossza nem változott, másodszor nem készült másolat. Az első lezárt szakasz előtti és a még le nem zárt adatok nem garantálhatók. |
| Munkamenet | 🟢 Kész | Sikertelen indítás, dupla indítás, kizárólagos kalibráció, leállítási hiba és ismételt leállítás tesztelve. |
| Jelenetek | 🟢 Kész | WebView alatt másolás és visszavonás. Egységtesztben független transzformációk, csoportmentés, átnevezés, ciklus és hibás törlés. |
| Profilok | 🟢 Helyben ellenőrizve | [Teszt](Frontend/Tests/StudioProfile.test.ts) a négy adatkör visszatöltésére, kulcsok kizárására és tárhelyhibára. Natív fájlteszt UTF-8 szöveggel és felülírásvédelemmel. A WebView az exportot, az import előnézetét és megszakítását memóriában tesztelte. A valódi macOS fájlválasztó és a másik gépre átvitel kézi próbája nyitott. |
| Visszaállítás | 🟢 Kész | Az öt új teszt ellenőrzi a migrációt, a tárhelyhibát, a sérült jelenetet, a szűrőket és a megszakított élő váltást. |
| Függőségek | 🟢 Helyben ellenőrizve | A Bun audit találatai a frontendnél 30-ról, a szervernél 5-ről nullára csökkentek. A gyökérben is nulla. A RustSec `5b2b785` helyi verzió-összevetése nem jelzett találatot. |
| Licencadatok | 🟡 Részleges | 291 Intel Mac Rust-csomag és projektenként 6 + 260 + 115 telepített Bun-csomag deklarált licenccel. A terjesztési ellenőrzés nyitott. |
| Electron kiváltása és Rust-csomagok | 🟢 Kész | A macOS-adapter függőségi fájában nincs Tauri. A negatív próba elutasította az Electron, a libobs és a régi ablakobjektum visszavezetését. |
| Build és tesztek | 🟢 Kész | 249 frontend- és 59 Rust-teszt sikeres. A szerver előző körében 15 teszt ment át. 4 frontend- és 9 külön indítható Rust-teszt kihagyva. Desktop, WebView és lint rendben. |
| Külön macOS-csomag | 🟢 Kész | Korábbi külön mérésben 2 Metal-próba sikeres. Rétegteszt 301/301 képkocka, a kép és a hang dekódolható. Ez rövid szintetikus mérés. |
| Kimenetváltás | 🟢 Kész | Mindkét indítási sorrend sikeres a régi felületen. 197 és 208 MP4-képkocka, 212 és 217 fogadott RTMP-képkocka, mindegyikben hang. |
| Helyi RTMPS-kimaradás | 🟢 Kész | Mindkét fogadott szakasz és a 606 képkockás MP4 ellenőrizve. A próbálkozási korlát és a kézi újraindítás működött. |

## Helyi ellenőrzés · 2026-12-18

A [Tauri prototípus](https://github.com/spilo-music/StreamStudio/commit/ef3c352) a GitHubon is elérhető a `rust-rewrite` ágon. A StudioView az alapértelmezett nézet. A [hálózati adás, a hangszűrők és az előnézet javítása](https://github.com/spilo-music/StreamStudio/commit/df0bc79fa528461f81966c92f16c573453eb709c) felkerült a GitHubra. A [független vezérlés és a 44,1 kHz-es hangszűrés](https://github.com/spilo-music/StreamStudio/commit/7f044f47e190779de610143d313707b2303f25f8) a rust-rewrite ág része. A [külön minőségi profilok](https://github.com/spilo-music/StreamStudio/commit/a6bf794) felkerültek a GitHubra. A mérések helyi Intel Macen futottak, nyilvános adás nélkül.

| Ellenőrzés | Állapot | Megjegyzés |
| --- | --- | --- |
| Tauri 2 és Vue build | 🟢 Kész | macOS 15+ cél, Intel debug csomag. A folyamat elindult. |
| Rust | 🟢 Kész | 54 sikeres teszt, 8 külön indítható hardverteszt. Az új színkonverziós sor leürítése és időbélyegsorrendje, a két Metal-próba, a PCM-ismétlés és az NV12-visszaolvasás külön is átment. A rustfmt és a Clippy rendben. |
| Vue és TypeScript | 🟢 Kész | 236 sikeres Bun-teszt, 4 Windows-specifikus teszt kihagyva. A renderer típusellenőrzése és lint sikeres. |
| StudioView | 🟢 Betöltve | A csomagolt alkalmazás ellenőrizte a négy fő panelt, a két keverőcsatornát és a Beállítások ablak hét menüpontját. |
| Médiahang és kép | 🟢 Rövid próba kész | 604 dekódolt kép, 483 200 sztereó mintapár, 10 villanás és 10 hangjel. A legnagyobb eltérés 0,042 ms. |
| GPU és rétegeffektek | 🟢 Rövid próba kész | 90°-os forgatás és 50%-os bal oldali vágás után a piros és kék sávok mért helye megfelelt az elvárásnak. 100%, 50% és 0% fedettséghez három renderelés kellett, 60 változatlan képhez egy sem. |
| Lejátszás és átmenetek | 🟢 Rövid próba kész | Szünet, folytatás, újraindítás, majd mind a négy átmenet ugyanazon MP4-en. A dekóder 7 villanást és 7 hangjelet talált. |
| Chroma key és színek | 🟢 Rövid próba kész | A hardverteszt eltávolította a kék sávot, a pirosat megtartotta. Nulla telítettségnél a piros minta RGB-értéke 96, 96, 96 lett. A mentett képen a zöld háttér is eltűnt. |
| Hangmonitor | 🟡 Részben ellenőrizve | A Vue a monitor adatfolyamában nem néma PCM-mintákat kapott. Fejhallgatós visszahallgatás és tényleges késésmérés még szükséges. A keverő 250 ms-ot pufferel. |
| Előnézet és adásállapot | 🟢 Helyi próba kész | 1120 × 720 és 800 × 520 ablakban az élő Metal-kép a fejléc és a státuszsáv közé illeszkedett. |
| RTMP és RTMPS | 🟢 Helyi próba kész | Mindkét fogadott fájlban 724 dekódolható kép, 1080p60 H.264 és 48 kHz-es sztereó AAC. A helyi TLS 1.2 teszt külön teszttanúsítványt használt. A TLS-próbán 17 ismétlés és 3 kieső bemeneti kép volt. |
| Újracsatlakozás | 🟢 Helyi próba kész | A fogadó újraindítása előtt 215, utána 445 kép volt lejátszható hanggal. A párhuzamos felvétel 724 képet tartalmazott. A végleges debug csomag ismételt próbáján 47 és 612 képes hálózati szakasz, 723 képes helyi MP4 készült, ismétlés és sorvesztés nélkül. |
| Dinamikus bitráta | 🟡 Rövid próba | 330 ms mesterséges küldési késés után 4000 → 3000 → 3200 → 3400 kb/s kódolási cél. A 722 képes MP4-ben nem volt ismétlés. Valós hálózati próba hátravan. |
| USB-mikrofon és hangszűrők | 🟢 Beszédjel ellenőrizve | 15 s, 44,1 kHz, 661 504 mintakeret, 0 elveszett csomag. A nyers jel csúcsa 0,5644, az RNNoise után 0,4697, a teljes lánc után 0,2773 volt. Szubjektív hangminőséget nem mértünk. |
| Kétórás RTMPS, két hardveres kódoló | 🟢 Futás és fájlellenőrzés kész | 2 óra 4,47 s, helyi TLS 1.2 fogadó, generált kép és hang. Célértékek 4 Mb/s és 12 Mb/s. MP4 432 268 kép, RTMPS 432 265 kép. Mind a 120 percenkénti állapotminta Live volt. |
| 1080p60 · két CPU-terhelő folyamat | 🟢 2 × 50 s | 12 Mb/s MP4 és 4 Mb/s helyi RTMP. 6013 képidő, 0 sorveszteség, ismétlés, kitartás, hálózati kihagyás vagy hangvesztés. Az előnézet külön 629 és 309 képet hagyott ki. |
| 1080p60 · három terhelő folyamat | 🟢 45 s | Három folyamatos írás a /dev/null eszközre. 2703 kép, 2703 hangblokk, 0 kiesés vagy ismétlés a kimeneteken. Az előnézet 45 képet hagyott ki. |
| Két alkalmazás · közös NV12 · 30 s | 🟡 Cél felett | Köztes mérés 8 képes adássorral. A két példányban 511/1803 és 518/1804 érintett képidő. Átlagosan 21,2 ms a fájlkódoló, 22,7–22,9 ms az adáskódoló. A különbség külön futásokból származik, a GPU kihasználtságát nem mértük. |
| Korábbi két alkalmazás · négy kódoló | 🟡 Cél felett · 30 s | A két példányban 666/1809 és 675/1810 érintett képidő a hálózati kihagyásokkal együtt. A sorból példányonként csak 5 kép esett ki, de mindkét kimeneti idővonalon 651 kitartás és 15 ismétlés volt. A kódolók átlagos ideje 25–26 ms. |
| Visszaolvasás | 🟢 Kész | Az öt MP4 és öt fogadott FLV teljes kép- és hangsávja dekódolható. A képszám mindegyiknél egyezik a kódolónaplóval. A tesztklip mindkét NV12 képsíkja és időbélyege egyezett 121 képen át, a PCM három cikluson át mintára pontos volt. |
| Közvetlen képernyő · 36 s | 🟡 Cél felett | Két CPU-terhelő folyamat, 1080p60 MP4, saját tesztablak. Előtte 37/2167 (1,71%), utána 20/2176 (0,92%) ismételt vagy kitartott képidő. Mindkét futásban 0 bemeneti sorveszteség. |
| GPU és külön kódolók · feltételek | 🟡 Rövid mérések | 36 s, 1080p60, saját mozgó ablak, videóbetét, két CPU-terhelő folyamat, Intel debug alkalmazás. Az alábbi idők átlagok. A GPU-idő és a renderhívás átfed, a VideoToolbox ideje a várakozást is tartalmazza. A gép GPU-kihasználtsága a stúdió nélkül is 8–98% között mozgott nyolc mintában. |
| 12 + 4 Mb/s · 1. | 🟡 Cél felett · 7,365% | 2159 képidő, 159 kitartás, 0 ismétlés, 0 hálózati kihagyás. Jelenet / előnézet / renderhívás 1,145 / 0,177 / 6,72 ms. MP4 / RTMP kódolás 15,415 / 15,787 ms. Dekódolt képek 2000 / 2000. |
| Csak MP4 · 12 Mb/s | 🟡 Cél felett · 2,738% | 2155 képidő, 59 kitartás, 0 ismétlés, 0 hálózati kihagyás. Jelenet / előnézet / renderhívás 1,164 / 0,174 / 6,48 ms. MP4 / RTMP kódolás 13,274 / – ms. Dekódolt képek 2096 / –. |
| Csak RTMP · eredeti puffer | 🟡 Cél felett · 8,464% | 2162 képidő, 1 kitartás, 2 ismétlés, 180 hálózati kihagyás. Jelenet / előnézet / renderhívás 1,114 / 0,18 / 6,774 ms. MP4 / RTMP kódolás – / 15,212 ms. Dekódolt képek – / 1981. |
| 12 + 4 Mb/s · 2. | 🟡 Cél felett · 4,676% | 2160 képidő, 101 kitartás, 0 ismétlés, 0 hálózati kihagyás. Jelenet / előnézet / renderhívás 1,145 / 0,168 / 6,931 ms. MP4 / RTMP kódolás 14,992 / 15,671 ms. Dekódolt képek 2059 / 2059. |
| Csak RTMP · natív puffer | 🟡 Cél felett · 1,113% | 2157 képidő, 0 kitartás, 0 ismétlés, 24 hálózati kihagyás. Jelenet / előnézet / renderhívás 1,113 / 0,174 / 6,524 ms. MP4 / RTMP kódolás – / 12,904 ms. Dekódolt képek – / 2133. |
| 12 + 4 Mb/s · 3. | 🟡 Cél felett · 5,937% | 2156 képidő, 128 kitartás, 0 ismétlés, 0 hálózati kihagyás. Jelenet / előnézet / renderhívás 1,113 / 0,159 / 6,98 ms. MP4 / RTMP kódolás 14,876 / 15,595 ms. Dekódolt képek 2028 / 2028. |
| Párhuzamos konverzió · mérési feltételek | 🟡 1080p60 | Intel debug alkalmazás, saját mozgó ablak, videóbetét, 12 Mb/s MP4 és 4 Mb/s helyi RTMP, 36 másodperc próbánként. A négy mérésben nem volt hangvesztés vagy hálózati kihagyás. A háttérterhelés változott. A sorvesztés és a kitartás átfedhet. |
| Korábbi csomag · két CPU-terhelő folyamat | 🟡 Cél felett · 18,266% | 2157 képidő, 0 ismétlés, 394 kitartás, 385 sorvesztés. Átlagos / legnagyobb renderidő 6,54 / 113,782 ms. Átlagos MP4 / RTMP kódolás 16,452 / 17,654 ms. 5 képernyőréteg-ismétlés. Mindkét kimeneten 1763 dekódolt kép. |
| Új csomag · két CPU-terhelő folyamat · 1. | 🟡 Cél felett · 14,391% | 2161 képidő, 0 ismétlés, 311 kitartás, 307 sorvesztés. Átlagos / legnagyobb renderidő 7,029 / 130,859 ms. Átlagos MP4 / RTMP kódolás 17,345 / 18,135 ms. 12 képernyőréteg-ismétlés. Mindkét kimeneten 1850 dekódolt kép. |
| Új csomag · két CPU-terhelő folyamat · 2. | 🟡 Cél felett · 13,126% | 2156 képidő, 0 ismétlés, 283 kitartás, 282 sorvesztés. Átlagos / legnagyobb renderidő 6,746 / 51,245 ms. Átlagos MP4 / RTMP kódolás 16,848 / 17,779 ms. 8 képernyőréteg-ismétlés. Mindkét kimeneten 1873 dekódolt kép. |
| Új csomag · hozzáadott CPU-terhelés nélkül | 🟡 Cél felett · 12,692% | 2151 képidő, 0 ismétlés, 273 kitartás, 269 sorvesztés. Átlagos / legnagyobb renderidő 6,766 / 85,634 ms. Átlagos MP4 / RTMP kódolás 16,083 / 17,055 ms. 7 képernyőréteg-ismétlés. Mindkét kimeneten 1878 dekódolt kép. |
| Várakozás és renderelés | 🟡 Részleges javulás | A korábbi csomaghoz képest a rögzítési sorban mért átlag 180,1 ms-ról 162,8 és 150,1 ms-ra csökkent. A renderelési idő nem javult következetesen. A két kódoló átlagideje mindkét terhelt mérésen meghaladta a 16,67 ms-ot. |
| Teljes leállítás | 🟢 Helyi ellenőrzés | A javítás előtt 1900 MP4-kép mellett az RTMP-fogadó 1896 képet dekódolt. A hálózati kódoló megvárása után mindhárom új próbán egyezett a fájl és az adás képszáma. |
| Kimenetváltás az új konverziós sorral | 🟢 658 képidő | Nincs kitartás, ismétlés vagy hangvesztés. Az adásokban 394 és 128, a két MP4-ben 135 és 318 kép dekódolható. |
| Korábbi 12 Mb/s MP4 és 4 Mb/s RTMP · 36 s | 🟡 Cél felett · 2,359% | 2162 képidő, 0 ismétlés, 51 kitartás, 41 sorvesztés és 0 hálózati kihagyás. Átlagos / legnagyobb renderidő 3,673 / 39,626 ms. 158 képernyőréteg-ismétlés. Dekódolt MP4 és RTMP képek száma 2111 és 2111, ebből 0 közös. |
| Két azonos 12 Mb/s profil · 36 s | 🟡 Cél felett · 0,139% | 2159 képidő, 0 ismétlés, 3 kitartás, 0 sorvesztés és 0 hálózati kihagyás. Átlagos / legnagyobb renderidő 3,532 / 66,313 ms. 151 képernyőréteg-ismétlés. Dekódolt MP4 és RTMP képek száma 2156 és 2156, ebből 2156 közös. |
| 12 és 4 Mb/s · ismétlés | 🟡 Cél felett · 0,787% | 2159 képidő, 0 ismétlés, 17 kitartás, 5 sorvesztés és 0 hálózati kihagyás. Átlagos / legnagyobb renderidő 3,359 / 44,2 ms. 151 képernyőréteg-ismétlés. Dekódolt MP4 és RTMP képek száma 2142 és 2142, ebből 0 közös. |
| Két azonos 12 Mb/s profil · ismétlés | 🟡 Cél felett · 0,416% | 2163 képidő, 3 ismétlés, 6 kitartás, 0 sorvesztés és 0 hálózati kihagyás. Átlagos / legnagyobb renderidő 3,379 / 44,597 ms. 122 képernyőréteg-ismétlés. Dekódolt MP4 és RTMP képek száma 2157 és 2157, ebből 2157 közös. |
| Közös kódolás be- és kikapcsolása | 🟢 649 képidő | A 12 Mb/s felvétel 134 képe az adásba is bekerült. A fájl lezárása után az adás külön kulcsképpel folytatódott. A 24 Mb/s felvétel és a 600 kb/s új adás külön kódolt. A két adásból 387 és 122, a fájlokból 134 és 315 képet dekódoltunk. Nem volt ismétlés, kitartás vagy hangvesztés. |
| Korábbi élő képernyő + betét · 36 s | 🟡 Cél felett | ScreenCaptureKit, Metal, 12 Mb/s MP4 és 4 Mb/s helyi RTMP két CPU-terhelő folyamattal. 3011 képernyőpuffer, 9 alkalommal a korábbi képernyőréteg maradt. 3 ismétlés és 10 kitartás, 13/2188 (0,59%). Nincs hang- vagy hálózati kihagyás. |
| Korábbi élő képernyő · csomagolt alkalmazás | 🟡 Ingadozó · 36 s | Ismétléskor 2582 képernyőpuffer, 177 újrahasznált képernyőréteg. 25 ismétlés és 34 kitartás (59/2150, 2,74%). A leghosszabb renderhívás 412 ms volt. A képernyőréteg újrahasználatát külön mérjük, a többi réteg közben mozoghat. |
| Négy kódoló · csomagolt alkalmazás | 🟡 30 s | 507/1808 és 571/1806 érintett képidő. A fájl kódolása átlagosan 20,5–21,2 ms, a hálózati képé 22,3–22,8 ms. A korábbi 25–26 ms-hoz képest rövidebb, de a 60 FPS nem tartható. |
| Kimenetváltás · két fájl és két adás | 🟢 Rövid próba | Kiinduláskor 636 képidőben 5 ismétlés, 18 kitartás és 9 hálózati kihagyás. A javítás után 643 képidőben mindhárom számláló 0. A legnagyobb rögzítői késés 507 ms-ról 48 ms-ra csökkent. A négy szakasz dekódolható. |
| RTMP-zárás · csomagolt Intel debug alkalmazás | 🟢 Két rövid próba | Korábban 129 kódolt képből 128 érkezett meg. A számláló már csak a sorba átvett képeket jelzi, záráskor a sor legfeljebb 250 ms-ig ürülhet. Mind a négy RTMP-szakaszban egyezett az átvett és dekódolt képek száma (389, 127, 390, 127). A két váltási teszt 646 és 647 képidő alatt ismétlés, kitartás és hangvesztés nélkül futott. Mind a négy MP4 dekódolható. |
| Korábbi kimenetváltás · csomagolt Intel debug alkalmazás | 🟡 1/635 (0,157%) | A két MP4 és a két fogadott adásszakasz dekódolható. Egy bemeneti kép elveszett és egy időrés kitartott kép lett, hangblokk nem veszett el. A váltási terhelés külön vizsgálandó. |
| Rövid videó ismétlése | 🟢 Kész | A két másodperces klip 120 képe 1 595 446 bájtra tömörült. Az előző, képtárolás nélküli változat két azonos terhelésű futásában 2/3003 és 117/3003 képidő veszett el. |
| 1080p60 · helyi RTMP + MP4 | 🟢 32 másodperc | 1924 kép és hangblokk, 0 ismétlés, kitartott időrés, bemeneti vagy hálózati kiesés. Átlagosan 2,69 ms renderhívás, 11,78 ms fájlkódolás, 12,96 ms adáskódolás. |
| Korábbi kétpéldányos mérés · 24 s | 🟡 Túlterhelés | A javítás előtt 2611, a megismételt próbában 1013 bemenet esett ki összesen. A legnagyobb késés 10,98 s-ról 0,325 s-ra csökkent. A két példány 22 ismétlést kódolt, 1066 időrésben kitartotta az előző képet. |
| Szűk keresztmetszet | 🟢 Reprodukálva | Négy kódoló mellett a felvétel kódolása átlagosan 24–25 ms, a renderhívás 4–5 ms, az írás 0,05 ms. A 16,67 ms-os keret túllépése megtöltötte a sort, az ismétlések kódolása tovább növelte a késést. |
| Kimenetek és Metal | 🟡 Ismételve | Az első javított páros futás egyik ablaka 0 megjelenítést jelzett. Ismétléskor 487 és 162 kép jelent meg. Mind az öt új MP4 és öt fogadott FLV végig dekódolható, páronként egyező képszámmal. |
| Terhelés alatti képfolyamatosság | 🟡 Célérték felett | 8767 ismétlés (2,03%), 6503 kieső bemeneti kép, 3 hálózati kódolásból kihagyott kép, 0 elveszett hangblokk. A bemeneti veszteségből 5261 kép a 112–114. percre esett. |
| Háttérben futás | 🟡 További mérés kell | A korábbi próbán 13 perc 7 másodperc után megszakadt az adás, az MP4 nem zárult le. A következő próbán hosszú időzítési réseket mértünk. A macOS aktivitásjelzéssel futó kétórás próbán a rögzítő egy 128 képes időzítési rés után folytatta a munkát. |
| Fájlok és memória | 🟢 Ellenőrizve | A két teljes csomagfolyam olvasható volt. A kezdő, középső és záró 6 másodperces mintákban egyenként 360 kép és nem néma hang volt. 719 mintában a főfolyamat RSS-mediánja 48,4 MiB, maximuma 96,4 MiB volt. |
| RTMPS-terhelés | 🟢 Helyi teszt | TLS 1.2, generált kép és hang, 120,03 s. A fogadó mind a 7202 képet dekódolta. A helyi rögzítő 14 ismétlést, 1 kieső videóképet és 0 kieső hangblokkot jelzett. |
| RTMPS az új kimenetkezeléssel, fordítás nélkül | 🟢 Helyi teszt | 120,03 s, 7202/7202 visszaolvasott kép a fogadónál és az MP4-ben is, 0 ismétlés, 0 kieső kép vagy hangblokk. Az előnézet 6848 képet jelenített meg. A főfolyamat RSS-e 78–89 MiB volt 22 mintában (15–120 s). |
| RTMPS párhuzamos fordítással | 🟡 Optimalizálandó | 120,03 s, 7202 dekódolt kép. A rögzítő 1020 ismétlést, 46 kieső videóképet és 0 kieső hangblokkot jelzett. A 60 FPS-es kimenet önmagában nem garantál 60 friss képet másodpercenként. |
| [Külön vezérlés](README.md#independent-output-check) | 🟢 Helyi próba | A csomagolt alkalmazás két adásszakaszt (4 Mb/s és 600 kb/s cél, 378 és 130 kép) és két MP4-et (12 és 24 Mb/s cél, 133 és 316 kép) készített. A rövid próba 631 képe alatt nem volt ismétlés vagy sorvesztés. Mind a négyet sikerült hanggal visszaolvasni. |
| Helyi stream és MP4 | 🟢 Rövid próba kész | A Rust-fogadó 479 videóképet és 479 hangblokkot kapott. A párhuzamos fájl 479 képe 60 FPS-es időbélyegekkel, ismétlés és sorvesztés nélkül készült. |
| Elrendezés | 🟢 Alapfunkciók | A mentés, újratöltés, zárolás, sorrend és láthatóság tesztelt. A csomagolt próbában a 480 × 270-es videó a bal felső sarokból a jobb alsóba került, 960 × 540-es méretben. |
| Kamera | 🟡 Hardvertesztre vár | Az Intel Mac egy választható virtuális eszközt jelzett. Az üres azonosítót az adapter elutasította. A hiányzó névvel indított kamerateszt 1-es kóddal, eszköz megnyitása nélkül leállt. Fizikai kameraképet még nem ellenőriztünk. |
| Videófájlok és Metal | 🟢 Rövid próba kész | Két ismétlődő H.264-videó, szöveg és színes háttér. A videók hangja a felvételbe kerül. Az előnézetben nincs hangmonitorozás. |
| Metal feliratsáv | 🟢 Kész | A dekóder 3604/3604 képen azonosította a feliratsáv színes szélét és hátterét. |
| USB-mikrofon és rendszerhang | 🟢 Rövid próba kész | Három mérés, kilenc jel, legfeljebb 5,67 ms becsült eltérés. |
| Jelenetek és új források | 🟢 Alapfunkciók | A csomagolt alkalmazás külön tesztkulcsról töltötte vissza a szöveget, színt és logót. A dekódolt videón 605/605 képen látszott a sáv és a logó, 10 generált hangjel mellett legfeljebb 4,50 ms eltérést mértünk. |
| Hangmérők | 🟡 Folyamatban | A tesztjel 60 leolvasásban jelent meg. A valódi bemeneteken a mérőszámok is megérkeztek. |
| [Metal-előnézet](Platforms/MacOS/MetalPreview.rs) | 🟢 Kész | Intel Macen a GPU visszaigazolta a képkockák megjelenítését. A Canvas a tartalék útvonal. |
| [Élő MP4](Platforms/MacOS/LiveRecorder.rs) | 🟢 Kész | A négy Intel debug próba minden képkockája dekódolható volt. A H.264 időbélyegek végig az n/60 s ütemet követték. |
| Stabil élő 1080p60 | 🟡 Folyamatban | A kimenet 60 FPS. Az egyperces próbán 3597 friss és 7 ismételt kép volt. A teljes kijelző és a tartós terhelés még nyitott. |
| VideoToolbox | 🟡 Folyamatban | Intel Macen a kötelező hardveres munkamenet az élő teszteken is elindult. Apple Silicon és szoftveres tartalékút még tesztelendő. |
| [Hangkeverő](Crates/StudioEngine/Source/AudioEngine.rs) | 🟢 Alapfunkciók | Két kapcsolható bemenet, 0–200% erősítés. Monó, síkonkénti és összefűzött sztereó PCM tesztelve. |
| Élő kép és teszthang | 🟢 Kész | 60 villanás, 60 hangjel, 2 883 200 dekódolt sztereó mintapár. A legnagyobb eltérés 8,81 ms. |
| [Tesztklip](Platforms/MacOS/Calibration.rs) | 🟢 Kész | Két sikeres mentés és független AVAssetReader visszaolvasás. Mindkét fájl 2 s, 120 képkocka, 96 000 sztereó mintapár. |
| Teljes asztal és hang | ⚪ Tesztre vár | A kijelzőtesztbe csak a saját tesztablak került be. A teljes asztal, a saját ablak kizárása és a képpel együtt mentett fizikai hang hosszú próbája nyitott. |

### Valódi hangbemenetek · Intel Mac

Az [akusztikus próba](Platforms/MacOS/AudioProbe.rs) az Arctis fejhallgató mellett elhelyezett 44,1 kHz-es USB-mikrofon és a 48 kHz-es rendszerhang eredeti időbélyegeit hasonlítja össze. A számok a mikrofon és a rendszerhang közötti előjeles különbségek. A detektor nagyjából 5 ms-os ablakokból becsüli a 100 ms-os hangok közepét. Egy korai próba téves találata után a rövid zajokat kizártuk.

| Próba | 1200 Hz | 1800 Hz | 1400 Hz | Közös időtartam | Eldobott csomag |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | −3,35 ms | −3,29 ms | −4,90 ms | 2966 ms | 0 |
| 2 | −5,67 ms | −3,94 ms | −1,40 ms | 2976 ms | 0 |
| 3 | +0,17 ms | −3,92 ms | −1,38 ms | 2976 ms | 0 |

Mind a kilenc jel a 20 ms-os célon belül volt. A próba nem ment mikrofonhangot. A beépített bemeneten a PCM24 dekódolás működött, de azon a teszthangok nem voltak biztosan azonosíthatók.

### Jelenetek és források

A külső, statikus 800 × 450-es tesztablak felvételén 181/181 képen helyes volt a minta és az időbélyeg. A változatlan ablakhoz egy friss képet kaptunk, a többi 180 képet a rögzítő ismételte. Az automatikus tesztek ellenőrzik a mentett tulajdonságokat, az aktív jelenetet, a sorrendet, a hibás adatok és a megtelt tárhely kezelését.

### Élő tesztek az Intel Macen

A [tesztmódok](README.md#native-preview-and-live-recording-checks) csak a saját 640 × 360 pontos mozgó tesztablakot engedik be. Az alábbi kijelzőteszt a kivágott területet 1920 × 1080-ra skálázza. A H.264 MP4 lezárása után az AVAssetReader külön dekódolta a fájlt. A színsávokat, a mozgó jelzőt és az időbélyegek sorrendjét is ellenőriztük.

| Próba | Idő | MP4 képek | FPS | Ismétlés | Videósor vesztesége | Metal beküldve / megjelent |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Visszatöltött jelenet + logó + teszthang | 10,083 s | 605 | 60 | 3 | 0 | 643 / 640 |
| StudioView + felirat + hang | 60,067 s | 3604 | 60 | 7 | 0 | 3878 / 3876 |
| StudioView 1080p néma | 4,067 s | 244 | 60 | 2 | 0 | 253 / 252 |
| StudioView 540p ablak | 4,050 s | 243 | 60 | 0 | 0 | 254 / 252 |
| StudioView 1080p szinkron | 4,067 s | 244 | 60 | 1 | 0 | 255 / 253 |
| Korábbi 1080p szinkron | 60,133 s | 3608 | 60 | 21 | 1 | 3843 / 3841 |
| 1080p néma | 4,100 s | 246 | 60 | 3 | 1 | 256 / 254 |
| 540p ablak | 4,033 s | 242 | 60 | 2 | 1 | 252 / 250 |
| 1080p szinkron | 4,083 s | 245 | 60 | 11 | 0 | 242 / 240 |

A StudioView egyperces próbáján a Metal-előnézet 7 textúrát importált és 3871 alkalommal használt újra textúrát. A kompozitor a rögzítés indulása előtt bemelegszik. Rövid kimaradáskor a rögzítő felhasználhat egy legfeljebb egy képkockányi eltéréssel érkezett, még fel nem használt képet. A rögzítő legfeljebb 120 bemeneti képet kér másodpercenként. A 60 FPS-es ütem üres helyeire az előző képet írja. A két egyperces mérés között az ismétlések aránya 0,58%-ról 0,19%-ra csökkent. Az alsó négy sor a korábbi felület méréseit őrzi. A bemeneti sor túlcsordulását külön mérjük.

A `--live-sync-test` a képernyőről érkező fehér jel eredeti időbélyegén 50 ms-os, 1 kHz-es hangot kever be. A kész fájlban az első fehér kép és az 1000-es abszolút PCM16 szintet átlépő első hangminta időpontját hasonlítjuk össze. Ez a keverést, a kódolást és az MP4 időzítését ellenőrzi. A mikrofon és a rendszerhang a tesztek alatt ki volt kapcsolva.

A Metal számláló a leállításig visszaigazolt megjelenítéseket mutatja. A rögzítés külön ágon fut. Egy korábbi csomagolt próbán nulla megjelenítés érkezett. Az ismétlésekhez a tesztmód előtérben tartja a két ablakot. Normál használatban takaráskor az előnézet szünetel, a rögzítés folytatódik.

**Helyi adás és egyidejű MP4** · A [leírt próba](README.md#local-stream-prototype) generált forrásokat használ. A 479 képkockás fájlban 383 200 sztereó mintapár volt, a hét jel legnagyobb eltérése 0,042 ms. Egy külön fogadó a H.264 paramétereket, NAL-hosszakat és az időbélyegeket is ellenőrizte. Ezen a terheltebb próbán 485 kimeneti képből 25 ismétlődött és 4 beérkező kép kimaradt. A helyi protokoll nem alkalmas közvetlen Twitch- vagy YouTube-adásra.

**Megszakított kapcsolat** · A fogadó az SSP1 fejléc után bontotta a kapcsolatot. A felület jelezte a megszakadást. A felvétel mind a 479 képe visszaolvasható volt, hét hangjellel és nulla időbélyeghibával.

**Médiahang és rétegeffektek az Intel Macen** · A teszt ugyanazt a két másodperces fájlt két rétegben, egy videódekóderrel, hangsávonként 50%-os hangerővel játssza le. A kimeneti fájlt külön AVAssetReader ellenőrzi. A hangelemzés a villanást az első 1000 feletti abszolút PCM16 mintához hasonlítja.

A korábbi, terhelés alatti 364 képkockás próbában 88 ismétlés és 7 videosor-túlcsordulás mellett a hat hangjelből egyhez hiányzott a villanás. Az ismételt tíz másodperces futásban tízből tíz jel megvolt. Emiatt a fájlalapú jelenetek a kimeneti képkocka sorszámával időzítenek, és rövid lemaradásnál legfeljebb négy képkockát pótolhatnak. Élő kameránál és képernyőnél a gép órája marad az alap.

Az új időzítéssel a felület nélküli ellenőrzés 301 képkockát mentett ismétlés nélkül. Az egyik csomagolt próba nem állt le a várt időben. A tesztablak ezért induláskor fókuszt kap, és a natív folyamat is figyeli az időkorlátot. A végleges csomagban a `STREAMSTUDIO_TEST_SECONDS=10` és `--live-layer-test` futás 604 képet mentett, egy ismétléssel, nulla videó- és hangpuffer-túlcsordulással. Az időbélyegek hibátlanok voltak. A külön dekódolás mind a 604 képen felismerte a feliratot. A forgatás után 380 képen azonosította a 65%-os fedettséggel kevert színsávokat. A mérés rövid fájltesztre vonatkozik. A tartós élő terhelés még nyitott.

**Korábbi többrétegű próba az Intel Macen** · A csomagolt debug alkalmazás `STREAMSTUDIO_TEST_SECONDS=5` és `--live-layer-test` beállítással futott. A visszaolvasott 5,2 másodperces 1080p60 felvétel 312 képkockáján a háttér és a felirat végig látszott. Az időbélyegek hibátlanok voltak. Öt villanás igazolta a videó ismétlődését. A rögzítő 16 képkockát ismételt, a videósor nem csordult túl. A külön kétvideós Rust-próbán 301 képből 25 ismétlődött. A stabil, másodpercenként 60 friss kép továbbra is nyitott cél.

A korábbi, kizárólag saját tesztablakot rögzítő `--live-sync-test` külön futott. 253 képkocka, 53 ismétlés, négy szintetikus hangjel és legfeljebb 6,02 ms eltérés. Ez a mérés nem ellenőrzi a kamerát vagy a médiafájl hangsávját.

**A szintetikus teszt mérési módszere** · A 1920 × 1080, 60 FPS tesztfájlban 0,5 és 1,5 másodpercnél jelenik meg a fehér sáv. A dekódolt 48 kHz-es AAC hangsávon az első 1200 feletti abszolút PCM16 amplitúdó mindkét alkalommal három mintával később jelent meg. Ez a tesztfájl szinkronját méri. A valós idejű 60 FPS, a hosszú távú stabilitás és a mikrofon késleltetése külön tesztet igényel.

## Változásnapló

| Dátum | Eredmény | Következő lépés |
| --- | --- | --- |
| 2026-12-26 | Az élő Metal-feladatok sorhelyes befejezése külön szálon, a kódoló késleltetési beállítása és ismételt terheléspróbák. | Külön mérni a kódolói torlódást állandó terhelésen, majd két fizikai kamerával és két kijelzővel. |
| 2026-12-25 | Négy generált élő bemenet mérése, MP4 és helyi RTMP dekódolása. | Fizikai próba két kamerával és két kijelzővel, a sorban állás vizsgálata. |
| 2026-12-25 | Kapcsolt jelenetek kamerái és kijelzői, közös eszközök és élő átrendezés. | Két kamera és két kijelző együttes mérése. |
| 2026-12-25 | Jelenetenkénti kijelző- és kamerapárosítás a profilimportban. | Valódi átvitel két Mac között, eltérő eszközökkel. |
| 2026-12-24 | 4 GiB feletti MP4 helyreállítása és a teljes indexelt tartalom összehasonlítása. | Valós idejű ellenőrzés és a fizikai USB-próba. |
| 2026-12-23 | A fejlesztői zajszűrő optimalizálása után két sikeres mikrofonpróba. | Fizikai USB-kihúzás és rendszerhang ellenőrzése. |
| 2026-12-23 | Külön mikrofonfolyam és figyelmeztetés, helyi kettős kimeneti próba. | USB-leválasztás és újraindítás, majd többórás MP4-próba. |
| 2026-12-23 | Helyi MP4-helyreállítás kétperces megszakítás és tárhelyhiány után. | Fizikai mikrofon leválasztása, majd többórás MP4-próba. |
| 2026-12-19 | Többes forráskijelölés és másolás, forgatott előnézet, keverőmentés és megszakított MP4-felvételek helyreállítása. | Hosszabb felvétel, kevés tárhely, fizikai mikrofon leválasztása. |
| 2026-12-19 | Tauri nélküli munkamenet, jelenetmásolás, rétegcsoportok, ciklusvédelem, 30 lépéses előzmény és hordozható JSON-profil. | Profilátvitel másik Macre és hardveres források újrapárosítása. |
| 2026-12-19 | A közös motor adási és hangszűrő-szabályai, a mentés helyreállítása, élő jelenetváltás hibakezelése és függőségtakarítás. | Munkamenet-vezérlés leválasztása, külső profilimport és beágyazott jelenetek. |
| 2026-12-19 | Elkészült az Electron eltávolítása, a három Rust-csomag és a függőségellenőrzés. | A fennmaradó régi szolgáltatások leltára. |
| 2026-12-18 | Külön adás- és felvételi felbontás, három tört FPS-profil, pontos MP4-időalap és RTMP-kapcsolatlezárás. Rövid 1440p és 4K próbák. | 4K60 alatt képkiesés, natív kijelzőterhelés és 120 FPS mérése. |
| 2026-12-18 | Tartós RTMPS-hiba, kézi újraindítás, egyedi felbontás és FPS, lekicsinyítés, felvételi mappa és macOS-médiaprioritás. | Tört FPS, külön kimeneti méretek és szolgáltatói próba. |
| 2026-12-18 | Automatikus RTMPS-újracsatlakozás, globális gyorsbillentyűk, menüsávikon, kilépési megerősítés és Fit/Fill előnézet. | Tartós hálózati hiba, háttérben használt billentyűk és további videóprofilok. |
| 2026-12-18 | Kimeneti UI-próbák helyi RTMP-vel és teszthanggal, mikrofonválasztás, külön monitorhang. | RTMPS-megszakítás és újracsatlakozás ellenőrzése a felületen. |
| 2026-12-18 | Helyi tesztfuttató, 13 forrástípus vizsgálata, automatikus Tauri-próba szöveges előnézettel. | A hat nem támogatott forrás jelölése és a kimeneti gombok helyi tesztje (elkészült). |
| 2026-12-17 | GPU-idő és kódolási idő külön mérése, önálló MP4- és RTMP-próba, natív VideoToolbox-pufferek. | Az adáskódoló és a fájlkódoló késésének további csökkentése, azonos körülmények között megismételt 1080p60-méréssel. |
| 2026-12-17 | Külön NV12-konverzió, Mach-időzítés, 90 Hz-es stúdióbemenet és kétlépcsős előnézeti terheléscsökkentés. | A 12 és 4 Mb/s profiloknál továbbra is ellenőrizni kell a kódolók 16,67 ms feletti hívásait és a képernyőréteg frissességét. |
| 2026-12-17 | Képernyőképek kiválasztása határidő szerint, előnézeti bemelegítés és egyező H.264-profilok közös használata. | Az eltérő profilok terheléses eredményét az egyező profiloktól külön kell értékelni. |
| 2026-12-17 | Élő képernyő és videóbetét együttes terhelése. Kimenetek előkészítése és lezárása külön szálon, közös NV12-kép a két kódolónak. | Tartós élő terhelés és négy kódoló mellett a 16,67 ms-os keret elérése. |
| 2026-12-17 | [Külön dekódolószál](https://github.com/spilo-music/StreamStudio/commit/ad8a1b5599d475be1ec601b9df2fb51bd9007e9b), NV12, veszteségmentes LZ4-képtárolás, rövid hangminták és időzített sorba küldés. A 0,1% alatti cél három rövid terhelt próbán teljesült. | Hosszú videó, kamera és képernyő ellenőrzése azonos terhelésen, majd hosszú RTMPS-próba. |
| 2026-12-17 | Elkülönített időmérések és kevesebb ismételt kódolás. A GitHub alapértelmezett ága a rust-rewrite, a Windows-verzió a main ágon maradt. | Tartós mérés és a túlterhelt kódolók vizsgálata. |
| 2026-12-17 | Kétórás RTMPS és MP4, aktív macOS-munkamenet, hibánál részleges fájllezárási kísérlet. | A megakadások okának mérése, 0,1% alatti kiesés és nyolcórás próba. |
| 2026-12-17 | Külön VideoToolbox-profilok és terhelésfüggő Metal-előnézet. | Kétórás helyi RTMPS-próba és fájlellenőrzés. |
| 2026-12-17 | Független adás és felvétel, helyi RTMPS-terhelés, 44,1 kHz-es zajszűrés és valódi USB-mikrofonos beszédpróba. | Külön bitrátaprofilok, többórás mérés, hangminőség ellenőrzése. |
| 2026-12-17 | [Helyi RTMP és RTMPS próba](README.md#rtmp-and-rtmps), újracsatlakozás, változó bitráta, hangszűrők és a Metal-előnézet igazítása. | Hosszú hálózati próba, szűrt mikrofon visszahallgatása, külső cél csak egyeztetve. |
| 2026-12-17 | Monitorozás, médiavezérlés, négy jelenetátmenet, chroma key, színkorrekció és párhuzamos helyi stream. | Fejhallgatós mérés, tartós terhelés, RTMP és RTMPS. |
| 2026-12-17 | Médiahang, közös videódekóder, GPU-kép újrafelhasználása, élő forgatás, vágás és fedettség. | Fizikai kamera, hangmonitorozás és hosszú terhelés. |
| 2026-12-17 | A C++ backend, az OBS buildszkriptek és a Windows-telepítő kikerültek a Rust-ágról. Az eredetiek a main ágon elérhetők. | A még tesztelt TypeScript-szolgáltatások migrációja. |
| 2026-12-17 | Rétegszerkesztő, kameraadapter, ismétlődő videók és közös Metal-kimenet. | Fizikai kamera, médiahang és tartós többforrásos terhelés. |
| 2026-12-17 | Akusztikus hangpróba, PCM16 és PCM24, jelenetmentés, ablak, szöveg, háttérszín és képlogó. | Többrétegű kompozíció és hosszú kép-hang terhelés. |
| 2026-12-17 | Az eredeti StudioView visszakötése, élő csatornaszintek, bemeneti óraigazítás, Metal feliratsáv és ritkább képkockaismétlés. | Valódi mikrofon és rendszerhang közös mérése, további rétegek, jelenetek tartós mentése. |
| 2026-12-17 | Hardveres 60 FPS-es rögzítő, Metal-textúrák újrafelhasználása, saját Rust hangkeverő, egyperces kép-hang próba. | Képkockaismétlések csökkentése, eszközök késleltetése és tartós terhelés. |
| 2026-12-17 | Natív Metal-előnézet, két élő tesztmód, a fekete képszélek javítása. | Stabil képkockasebesség és hangszinkron mérése. |
| 2026-12-17 | Közös médiaóra, előnézeti puffer, időmérő és hardveres MP4 tesztjel. Az Intel Macen mért eredmények fent láthatók. | Élő forrás ellenőrzése és közvetlen GPU-előnézet |
| 2026-12-17 | A prototípus felkerült a GitHubra. | Közös médiaóra és külön tesztjel fejlesztése |
| 2026-12-17 | Helyi Tauri prototípus, kijelzőlista, néma előnézet és kapcsolható hangú MP4 rögzítés kódja. | Kézi ellenőrzés engedélyezett tesztforrással, majd GPU-előnézet |
| 2026-12-17 | A terv és az ág létrejött. A Vue és Tailwind marad. | A helyi Mac-prototípus fordítása és ellenőrzése |
