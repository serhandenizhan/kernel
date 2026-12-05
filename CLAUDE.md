# Kernel — Claude için proje rehberi

Kernel: lokal, açık kaynak, Markdown tabanlı macOS + Windows not uygulaması (Notion alternatifi). Electron + React + TipTap.

- Spec: `docs/superpowers/specs/2026-11-04-kernel-design.md`
- Faz 1 planı: `docs/superpowers/plans/2026-11-04-kernel-phase-1-core.md`
- Faz 4 planı: `docs/superpowers/plans/2026-11-05-kernel-phase-4-knowledge.md`
- Faz 5 planı: `docs/superpowers/plans/2026-11-06-kernel-phase-5-charts.md`

## KESİN KURAL: Kullanıcı notları asla repoya girmez
- Kasa varsayılan olarak `~/Documents/Kernel` (repo dışında). Testler yalnızca `os.tmpdir()` altında geçici kasa kullanır (`KERNEL_VAULT` env).
- `test/fixtures/private/` gitignore'lu (kullanıcının gerçek örnekleri).
- Her commit öncesi `npm run check:private` (repo ↔ test/fixtures/private örtüşme taraması) temiz olmalı ve `git status` ile not / görsel sızıntısı kontrol edilmeli. Test verileri her zaman sıfırdan yazılır; kullanıcının notlarından satır kopyalanmaz. Notion token asla dosyaya yazılmaz.
- Push yalnızca kullanıcı onayıyla.

## Komutlar
- `npm run dev` — geliştirme
- `npm test` — birim testleri (Vitest, `test/unit`)
- `npm run test:e2e` — build + Playwright Electron testleri (`test/e2e`)
- `npm run typecheck` — TS 7 (baseUrl yok; paths `./` ile başlar)
- `npm run check:i18n` — arayüzde sözlük dışı (sabit yazılmış) metin taraması; izin listesi `scripts/i18n-allow.txt`
- `npm run dist` — `.app` / `.dmg` (electron-builder, arm64)
- `npm run dist:win` — Windows NSIS kurulumu (`release/Kernel-Setup-<sürüm>.exe`, Mac'te de derlenir)

## Kurallar
- Kod ve tanımlayıcılar İngilizce, **yorumlar Türkçe**, arayüz metinleri Türkçe.
- Güvenlik: contextIsolation, sandbox açık, nodeIntegration kapalı; arayüz diske yalnızca `window.kernel` ile erişir. Preload CJS (`out/preload/index.cjs`).
- `src/core/` saf modüllerdir (Electron/DOM bağımlılığı yok) ve Node'da test edilir.
- TDD: önce başarısız test, sonra kod.

## Notlar (Faz 1 sonrası)
- Tüm npm paketleri devDependencies'tedir: electron-vite main/preload'u bundle'lar, `.app` içinde node_modules yoktur.
- e2e yardımcısı (`test/e2e/helpers/app.ts`) geçici kasa + geçici userData kullanır; turu/ipuçlarını varsayılan kapatır (`{ onboarding: true }` ile açılır).
- Yapıştırma testleri sentetik ClipboardEvent kullanır (sistem panosuna dokunulmaz).
- PDF: `#/print` görünümü + `printToPDF` (`src/main/pdf.ts`); testlerde `KERNEL_TEST_PDF_DIR`. Referans PNG'ler `test/pdf/baseline/`.

## Notlar (Faz 2)
- Notion: `src/core/notion` (saf dönüştürücü), `src/main/notion/{client,importer,service,fixture-client}.ts`. Testler `KERNEL_TEST_NOTION_FIXTURES` ile sentetik veri kullanır; gerçek Notion çıktısı asla test verisi yapılmaz.
- Token: `src/main/secrets.ts` yalnızca bellekte tutar (safeStorage/Keychain yok; macOS parola penceresi açılmasın). Chromium `use-mock-keychain` ile başlar; `test/unit/main/no-keychain.test.ts` bunu korur.
- Geçmiş `.kernel/history/`, yedek durumu `.kernel/backup.json`, şablonlar `.kernel/templates/`, yarım aktarım `.kernel/notion-import.json`.
- Test ortam değişkenleri: `KERNEL_TEST_HISTORY_INTERVAL_MS`, `KERNEL_TEST_BACKUP_DIR`, `KERNEL_TEST_PDF_DIR` (PDF/HTML/zip).

## Notlar (Faz 3)
- Diller: `src/shared/i18n/messages/*.ts` her anahtar `[Türkçe, English, Deutsch]` üçlüsü; `tr/en/de.ts` bunlardan türetilir. Renderer `useT()` / `tNow()`, main `mainT()`. Yeni arayüz metni her zaman sözlüğe eklenir; `{x}` çeviri yer tutucusu, `{{x}}` şablon değişkenidir.
- Ana sayfa: `computeHome` (`src/core/home.ts`, saf) + `Vault.summaries()`; `home.changed` olayı 500 ms içinde birleştirilir. Veri: `.kernel/pins.json`, `.kernel/activity.json` (yerel gün → sayfa kimlikleri, 400 gün).
- Ayar şeması 2: `language`, `startView`; eski ayarlar bir kerelik SF Pro'ya göçer. Ayar yazımları sıraya alınır.
- e2e yardımcısı ayarlara `language: 'tr'` ve `startView: 'last'` yazar; ana sayfa testleri `launch(vault, {}, { home: true })`.
- Görünüm token'ları `src/renderer/styles/tokens.css` (`--paper-top/bottom`, `--aurora`, `--side-*`); kontrast testi `test/unit/renderer/tokens-contrast.test.ts`.

## Notlar (Faz 4)
- Bilgi ağı: `src/core/links.ts` (link / etiket çıkarımı, `renameLinks`), `src/core/wiki.ts` (`filterPages`, `linkTargetFor`), `src/core/graph.ts`, `src/core/cards.ts`. Ana süreçte `LinkIndex` (`src/main/links.ts`) geri bağlantı, graf, etiket ve kartları besler; yeniden adlandırma / taşımada `rewriteLinksAfterRelocate` kasadaki linkleri günceller. Olay `links.changed` 500 ms içinde birleştirilir.
- İkinci beyin uyumu: `splitWikiTarget` (`[[Sayfa#Başlık]]`, `#^blok` başlık sayılmaz); `resolveWikiTarget` sırası yol → başlık → frontmatter `aliases` (`TreeNode.aliases`, `Vault.metaOf` liste/tek metin okur). `extractLinks` `![[sayfa]]` gömmelerini `embed: true` ile sayar, dosya gömmeleri (`![[x.pdf]]`) hariç; `renameLinks` gömmeleri ve `#başlık` ekini korur. Tıklamada `openWikiTarget` başlığa kaydırır (`[[#Başlık]]` aynı sayfa). Günlük not: `cmd.daily` → `shell/daily-note.ts`, `Günlük/<YYYY-AA-GG>` (`core/daily.ts`, yerel tarih). e2e `brain-links.spec.ts`.
- Özellik paneli: `PageData.properties` = Kernel dışı frontmatter alanları (`extraKeys`). Yazım `pages.setProperty` → `Vault.setProperty` → `setFrontmatterProperty` (tek alan, `parseDocument` ile yerinde; silinen alanın yorumu sonrakine taşınır; `RESERVED_KEYS` reddedilir). Saf yardımcılar `src/core/properties.ts` (tür çıkarımı text/number/checkbox/list/date/complex, `parsePropertyInput`, `propertyKeyError`). Arayüz `shell/PropertiesPanel.tsx` (başlığın altında, katlanır; iç içe alan salt okunur; kayıttan önce `activeEditor.flush`, `aliases` değişince ağaç yenilenir); başlıkta "Özellik ekle" `kernel:add-property` olayı. e2e `properties.spec.ts`.
- Süper etiketler / not türleri: şemalar kasada `.kernel/types.json`'da saklanır (`TypeStore`, `src/main/types.ts`; Obsidian not ağacını kirletmez). Saf doğrulama / birleştirme / eksik alan çıkarımı `src/core/types.ts` (türler `properties.ts` `EDITABLE_KINDS`'i paylaşır). Türlü etiket taşıyan notlarda `PageHeader` tür yongası gösterir, `PropertiesPanel` eksik şema alanlarını boş yer tutucu satır olarak açar (doldurulmadan frontmatter'a yazılmaz; doldurulunca `Vault.setProperty`). `TagPage.tsx`'te "Tür alanları" düzenleyicisi (alan, renk, ikon) ve şemalı etiketlerde alan sütunlu tablo (`LinkIndex.pagesWithTag` sayfa özelliklerini döner). e2e `supertags.spec.ts`.
- Sayfa gömmesi: tek başına duran `![[Sayfa]]` / `![[Sayfa#Başlık]]` satırı `pageEmbed` bloğu olur (parse/serialize aynen geri yazar; cümle içi ve dosya gömmeleri değişmez). Görünüm `editor/ui/PageEmbedView.tsx`: salt okunur iç editör (`buildExtensions({ readOnly, nested })`), 400 px'te kısaltılır + "Tümünü göster"; başlık bölümü `sliceSection` (`src/core/sections.ts`); `links.changed` / dış değişiklikte yenilenir; iç içe gömme yalnızca link (döngü yok). e2e `page-embed.spec.ts`.
- Blok referansları: Obsidian uyumlu ` ^kimlik` eki (`src/core/blocks.ts`: `extractBlockId`, `stripBlockId`, `generateBlockId`, `collectBlockIds`, `findBlockById`, `addBlockId`; kod çitleri yok sayılır; paragraf, alt maddeli liste öğesi, alıntı ve başlık desteklenir). `splitWikiTarget` `#^kimlik` parçasını `blockId` olarak döndürür; `renameLinks` ve geri bağlantılar `#^kimlik` ekini korur. Editörde `BlockIdHighlight` (`^kimlik` ekini sönük/üzerine gelince görünür biçimler, `data-block-id` ve `block-flash` süslemelerini yönetir); blok tutamağı menüsünde "Blok bağlantısını kopyala" kimlik yoksa atayıp diske yazar ve `[[Not#^kimlik]]` kopyalar. Tıklamada `openWikiTarget` bloğa kaydırıp vurgular; `![[Not#^kimlik]]` `PageEmbedView` içinde yalnızca o bloğu gösterir. e2e `block-refs.spec.ts`.
- Flashcard: `SrsStore` (`src/main/srs.ts`, `ts-fsrs`) → `.kernel/srs.json`; bozuk dosya `srs.json.corrupt-<zaman>` olarak yedeklenir; yetim kart verisi 30 gün tutulur. Sınav modu vadeleri değiştirmez.
- Görevler: saf çıkarım / gruplama / güvenli satır güncellemesi `src/core/tasks.ts` (`- [ ]` / `- [x]`, girinti düzeyi, `📅 YYYY-AA-GG` / `@YYYY-AA-GG` / `[[YYYY-AA-GG]]` son tarihleri, `⏫ 🔼 🔽` ve `!!` öncelikleri, `#etiket`; kod çitleri yok sayılır). `LinkIndex.allTasks()` sayfa değişikliklerinde artımlı güncellenir (`tasks:list` tek IPC, `tasks:toggle` satır eşleşmesini doğrulayarak `Vault.write` ile güvenli yazar). Arayüz `tasks/TasksPage.tsx` (kenar çubuğu + komut paleti "Görevler"; Gecikmiş / Bugün / Yaklaşan / Tarihsiz / Tamamlanan katlanır grupları; etiket ve not filtresi; metne tıklamada nota gidip satıra kaydırma). e2e `tasks.spec.ts`.
- Sekmeler renderer `localStorage`'ında (userData, kasa başına) tutulur. Bölünmüş ekranın ikinci editörü `activeEditor`'a dokunmaz; kaydı `extraFlushes` / `flushAll` ile yazılır. Aynı sayfa iki bölmede açılmaz.
- Cmd+W menüde `close-tab` komutudur (pencere: Cmd+Shift+W).

## Notlar (güncelleme + Windows)
- Güncelleme: `src/core/update.ts` (saf: `compareVersions`, `parseRelease`, `shouldOffer`; yalnızca `RELEASES_PREFIX` adresleri), `src/main/updates.ts` (GitHub `releases/latest`; `KERNEL_TEST` varken ağa çıkmaz, `KERNEL_TEST_UPDATE_FEED` sahte yanıt dosyası). Arayüz `UpdatePrompt.tsx`; ayar `updates: { check, skipped }`. v0.7.0+'da uygulama içi güncelleme desteklenir (macOS zip / Windows exe); desteklenmeyen durumda tarayıcıda indirme sayfası açılır.
- Windows: `window-options.ts` (Mac dışı normal çerçeve + opak zemin), `menu-template.ts` (Mac'e özgü roller yalnızca darwin'de, `Cmd` → `Ctrl`), `sanitizeTitle(title, platform)` Windows yasak karakter / ayrılmış adlar. Renderer `lib/platform.ts`: `isMac`, `modKey(e)`, `keys('⌘K')`; `useT`/`tNow` metinlerdeki ⌘ simgelerini Windows'ta `Ctrl+` yapar. e2e kısayolları `ControlOrMeta+`.
- Yapıştırma: web HTML'inde başlık/liste/tablo/kalın/link varsa HTML kullanılır (`STRUCTURED`); HTML metnindeki ham LaTeX `rewriteRawMath` ile korunur.
- Frontmatter kaydı: `patchFrontmatter` (`src/main/vault/frontmatter.ts`) dosyanın YAML'ını `parseDocument` ile yerinde günceller; yalnızca `KNOWN_KEYS` değişir, başka araçların (Obsidian, ikinci beyin) yorumları / boş değerleri / satır içi listeleri / alan sırası korunur. `assignId` ve `write` bunu kullanır; `joinFrontmatter` yalnızca frontmatter'sız ya da bozuk durumda.
- Ad çakışması: yeniden adlandırma/taşıma bir başlığı belirsiz yaparsa, başka sayfayı gösteren `[[Ad]]` linkleri `[[Yol/Ad|Ad]]` olarak sabitlenir (`rewriteLinksAfterRelocate`).
- CI: `.github/workflows/ci.yml` (macOS + Windows testleri), `release.yml` (`v*` etiketiyle dmg + exe yükler).

## Notlar (Faz 5)
- Grafikler: ```` ```chart ```` kod bloğunda JSON (`src/core/charts/spec.ts`: `parseChart` / `normalizeChart` / `serializeChart` / `defaultChart`; 10 tür). Çizim saf `src/core/charts/render.ts` → SVG metni; tema renkleri CSS sınıflarından (`kc-*`, `blocks.css`). Arayüz `src/renderer/editor/ui/ChartBlock.tsx` (`CodeBlockView` `chart` dilinde çağırır); düzenleme kod bloğunun metnini değiştirir (⌘Z çalışır). "/" grafik öğeleri `slash-items.ts` (`chartFocus` paneli açık getirir). Bozuk JSON kod olarak kalır + `chart-invalid` uyarısı.
- Sorgu bloğu: ```` ```query ```` ve Obsidian ```` ```dataview ```` blokları (`LIST` / `TABLE`, `FROM #etiket | "Klasör" | [[Sayfa]]`, `WHERE`, `SORT`, `LIMIT`). Saf ayrıştırıcı + değerlendirici `src/core/query/` (`tokenize`, `parseQuery`, `evaluateQuery`, `formatQueryValue`); desteklenmeyen Dataview özellikleri (`dataviewjs`, `TASK`, `CALENDAR`, `GROUP BY`, `FLATTEN`, fonksiyonlar) uyarı + kod gösterir. Veri tek IPC çağrısıyla `LinkIndex.queryRecords()` (`query:records`) üzerinden gelir, `links.changed` ile yenilenir. Arayüz `editor/ui/QueryBlock.tsx` (`CodeBlockView` yönlendirir, `.query-wrap` kod teması dışında); "/" öğesi "Sorgu", Rehber'de `query` bölümü. e2e `query-block.spec.ts`.
- Veritabanı görünümleri: ```` ```kernel-view ```` kod bloğunda JSON/YAML yapılandırma (`src/core/views/spec.ts`: `parseView`/`serializeView`/`defaultView`; `src/core/views/query.ts`: `queryViewRows`, `filterRows`, `sortRows`, `groupRows`, `calendarGrid`). `LinkIndex.rows()` + `Vault.createInFolder()` (`views:rows`, `views:create-note`) tüm kasa notlarını ve özelliklerini besler; `DatabaseViewBlock.tsx` (`CodeBlockView` `kernel-view` dilinde çağırır) tablo/pano/takvim düzenleri sunar, hücre düzenleme ve pano sürükle-bırak `pages.setProperty` ile frontmatter'ı yerinde günceller, `links.changed` ile canlı yenilenir. "/" öğesi `slash.dbView`; bozuk yapılandırma kod olarak kalır + `db-view-invalid` uyarısı. e2e `db-views.spec.ts`.
- İçindekiler şeridi: `TocPanel` 2+ başlıkta sağ kenarda çizgiler (`toc-rail`), Cmd+Shift+T sabit paneli.
- Yapıştırma: kod bloğuna çitli metin → `unfence`; HTML'deki SVG'ler `extractSvgs` (`src/core/smart-paste/svg.ts`, temizlenir) → `attachments/*.svg`.

## Notlar (uygulama içi güncelleme, kartlar, yazı tipi)
- Güncelleme: `parseRelease` `install` alanı (macOS `Kernel-<v>-arm64-mac.zip`, Windows exe). `src/main/update-install.ts` indirir → macOS'ta zip açılır, Info.plist kimliği + sürümü denetlenir, `macSwapScript` uygulama kapanınca paketi değiştirip açar; Windows'ta exe `/S --updated --force-run`. Kurulacak dosya yalnızca ana sürecin son denetiminden gelir. Testler: `KERNEL_TEST_UPDATE_ASSET` (yerel dosya), `KERNEL_TEST_UPDATE_DRYRUN` (plan dosyası; hiçbir şey çalışmaz).
- Sürüm notları: `docs/release-notes/<etiket>.md` (`<!-- tr -->`/`<!-- en -->`/`<!-- de -->` bölümleri) release iş akışında not olur; `src/core/release-notes.ts` arayüz dilini seçer, GitHub otomatik notunun teknik satırlarını atar.
- Kartlar: `CardHighlight` (`::` satırı `card-line`/`card-q`/`card-sep`/`card-a`; katlanır kartın DOM'una `data-card` süslemeyle verilir — düğüm görünümü özel özellikleri yazmıyor; boş cevapta `card-empty` ipucu).
- e2e yardımcısı `html[data-ready="1"]` işaretini bekler (kısayollar dinleniyor + ilk veri yüklendi). Testler arka planda: `KERNEL_TEST` varken ana pencere görünmez açılır (örtülü pencere yavaşlatması kapalı) (opaklık 0, tıklamaları geçirir, `showInactive` — çizilir ki End/Home gibi tuşlar CI'da da çalışsın), Dock simgesi gizlenir (`isHeadlessTest`, `src/main/window-options.ts`); odak çalınmaz. Hata ayıklarken `KERNEL_TEST_SHOW=1 npx playwright test ...`; README ekran görüntüleri (`KERNEL_SCREENSHOTS=1`) pencereyi görünür açar.
- Yazı tipi paketleri (`bodyFont`): `plex` (varsayılan; Fraunces başlık/h1/h2, IBM Plex Sans gövde, IBM Plex Mono kod), `bricolage` (Bricolage Grotesque başlık, Figtree gövde, DM Mono kod + küçük etiketler), `editorial` (Instrument Serif + Inter + JetBrains Mono), `space` (Space Grotesk + Inter + Space Mono), `book` (Literata + Fira Code), `rounded` (Nunito + JetBrains Mono), `sans`, `serif`. Seçici önizlemeli kartlar: `src/renderer/lib/font-packs.ts` + `FontPackPicker`. Token'lar `--font-heading`, `--font-subheading`, `--font-label`, `--heading-weight` (`tokens.css`); dosyalar `@fontsource*` paketleriyle uygulamaya gömülü; ayar şeması 3.
- Ayarlar → Güncellemeler → "Şimdi denetle" (`updates.checkNow`; açılış ayarı ve atlanan sürüm yok sayılır, ağ hatası "güncel" sayılmaz). Güncelleme penceresinin teklifi store'da (`updateOffer`).
- Editör kromu: `ContextMenu` ikon / kısayol ipucu / renk örneği / başlık satırı / yana açılan alt menü destekler. Blok türleri tek listede (`src/renderer/editor/block-types.ts`; tür `blockKind` ile belge yapısından okunur — TipTap `isActive` seçimli metinde güvenilir değil; listeden çıkarma ile tür değiştirme ayrı adımlarda). Blok menüsü üstte türü gösterir + "Dönüştür"; metin araç çubuğunun solunda tür seçici. İpuçları `.has-tip[data-tip]` (hızlı, koyu etiket). Araç çubuğu yalnızca `selectionUpdate`/`update` ile yeniden çizilir (`transaction` dinlemek BubbleMenu ile sonsuz döngü yapar). İçindekiler şeridi dikeyde ortalı.
- Menü klavyesi: `ContextMenu` ↑↓ gezinir, → alt menüyü açar, ← kapatır, Enter seçer, Esc önce alt menüyü sonra menüyü kapatır (yakalama aşamasında dinler; editöre geçmez; `menu-nav.ts`). Rehber bölümleri `find`, `blocktype`, `codetheme`, `covers` (`GuidePage.tsx` listesi + `guide.*` anahtarları); Unsplash anahtar ekranı 3 adımlı anlatım (`unsplash-step`).
- Kod temaları (`codeTheme`): `auto` (uygulama temasını izler; klasik açık/koyu = GitHub), `classic-light/dark`, `claude-light/dark` (özel Shiki temaları `src/renderer/lib/code-themes.ts`, renkler zeminde WCAG AA — test var), `dracula`, `solarized-light`. Shiki çok temalı çıktı verir (her sözcük `--shiki-<tema>` taşır); seçimi `<html data-code-theme>` + `src/renderer/styles/code-themes.css` yapar. Seçili tema `.code-block` içinde `--text*`, `--hover`, `--code-bg` değişkenlerini yerel olarak değiştirir (araç çubuğu her zeminde okunur); grafik ve Mermaid blokları temalanmaz. Ayarlar'da önizlemeli kartlar (kapalı başlar). "Kaydedildi": ikonlu kapsül (kaydedildi ✓ / düzenleniyor ● / kaydediliyor ◜ / hata ⚠), kaydedildi 2,5 sn sonra kaybolur.
- Kapaklar: 24 hazır kapak (`assets/covers.ts`) + Unsplash sekmesi. Anahtar kullanıcıdan istenir ve yalnızca `userData/config.json`'da saklanır (`src/main/config-file.ts`; kasaya ve depoya girmez; yazımlar birleştirilir). Ağa yalnızca ana süreç çıkar (`src/main/unsplash.ts`): önizlemeler `data:` adresiyle gelir (CSP dış sunucuya izin vermez), seçim yalnızca son aramadaki fotoğraflardan olabilir, görsel yalnızca `images.unsplash.com`'dan indirilir, kasaya `attachments/`'a kaydedilir; kaynak satırı sayfa üst verisinde (`coverCredit`, `coverCreditUrl`) ve kapakta görünür. Testler: `KERNEL_TEST_UNSPLASH_FIXTURE` (arama yanıtı), `KERNEL_TEST_UNSPLASH_IMAGE` (indirilecek görsel). Canlı API gerçek anahtarla denenmedi.
- Tablo: köşedeki ⋯ düğmesi + hücrede sağ tık menüsü (`TableMenu.tsx`, `ContextMenu`). Kod blokları `--code-border` kenarlığıyla açık temada da seçilir.
- Sunum modu: `src/core/slides.ts` (`splitSlides`, saf: kod çiti ve frontmatter dışındaki `---` ile böler, yoksa H1/H2; `Note:` satırı sonrası konuşmacı notu slayttan gizlenir). Arayüz `src/renderer/slides/SlideShow.tsx` (`overlay: 'slides'`, tam ekran; `buildExtensions({ readOnly: true, nested: true })` ile salt okunur çizim; → / Space / PageDown ileri, ← / PageUp geri, Home/End, Esc çıkış, F tam ekran, yarıya tıklama; tuşlar yakalama aşamasında dinlenir). Kısayol Cmd+Alt+P (`e.code === 'KeyP'` + altKey; Mac'te Alt+P `π` üretir), komut paletinde "Sunum başlat". PDF slayt dışa aktarımı yapılmadı. e2e `slides.spec.ts`.
- Tuval (Canvas): `.canvas` dosyaları Obsidian JSON Canvas v1 (`jsoncanvas.org`) uyumludur (`src/core/canvas.ts`: `parseCanvas`/`normalizeCanvas`/`serializeCanvas`, bilinmeyen alanları korur). Ağaçta `canvas:<göreli-yol>` kimliği ve `kind: 'canvas'` ile görünür; Yeni menüsünden "Yeni tuval" ile açılır, `CanvasView.tsx` içinde kaydır/yakınlaştır, metin/not/bağlantı/grup kartları, kenar tutamacından ok bağlantısı, renkler (`1..6`/hex), çoklu seçim ve `Cmd+Z`/`Cmd+Shift+Z` geri al/yinele sunar; `file` kartları `markdownToDoc` ile salt okunur önizlenir ve çift tıklamada notu açar; `LinkIndex` tuvaldeki not referanslarını geri bağlantı ve graf dizinine ekler. e2e `canvas.spec.ts`.

## Mimari
- `src/main` — Electron ana süreç (pencere, kasa, arama, PDF)
- `src/preload` — `window.kernel` köprüsü
- `src/renderer` — React arayüzü
- `src/core` — markdown ⇄ editör dönüşümü, akıllı yapıştırma
- `src/shared` — ortak tipler
