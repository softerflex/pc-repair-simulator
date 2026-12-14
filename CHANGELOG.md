# История изменений / Changelog

Все заметные изменения проекта фиксируются в этом файле.
All notable changes to this project are documented in this file.

---

## [2026-12-14] — Перенос кнопки питания ПК в панель POST-карты / Relocated PC Power Button Into POST-Card Bar

### 🇷🇺 Русский
- **Улучшено:**
  - Кнопка включения/выключения ПК (`Включить ПК / Выключить ПК`) перенесена из-под корпуса наверх — в свободную центральную часть диагностической полосы POST-карты (между блоком `POST / EZ Debug` слева и кнопкой `Коды POST` / индикатором `Спикер` справа) с гарантированными зазорами без перекрытий и адаптивной раскладкой на узких экранах.
  - За счёт удаления нижней плашки 3D-окно системного блока увеличено по высоте (+50 px на `1440×900`, без вертикального скролла).
  - Текст на выключенном экране монитора и в подсказках тренажёра обновлён на «над системным блоком».

### 🇬🇧 English
- **Improved:**
  - Relocated the tactile PC power button (`Включить ПК / Выключить ПК`) from below the chassis up into the center slot of the POST-card diagnostic bar (between `POST / EZ Debug` on the left and `Коды POST` / `Спикер` on the right), with collision-free grid sizing and responsive wrapping on narrow viewports.
  - Reclaimed vertical space below the chassis to enlarge the 3D System Unit viewport (+50 px at `1440×900` with zero vertical scroll).
  - Updated monitor power-off prompt and training hint copy to reference the button above the system unit.

---

## [2026-12-14] — Зазор между `CPU_PWR1 8-pin` и слотом `DIMM_A1` / Fixed `CPU_PWR1 8-pin` Clearance From `DIMM_A1`

### 🇷🇺 Русский
- **Исправлено:**
  - Разъём питания процессора `CPU_PWR1 8-pin` и его шелкография сдвинуты левее и выше (`x = -0.42, y = 1.72`, верхний радиатор VRM до `x = -0.71`), полностью устранив касание и наложение на верхнюю защёлку слота оперативной памяти `DIMM_A1`.

### 🇬🇧 English
- **Fixed:**
  - Relocated the `CPU_PWR1 8-pin` EPS header and silkscreen further left and higher (`x = -0.42, y = 1.72`, top VRM heatsink ending at `x = -0.71`), eliminating all overlap with the upper retention latch of `DIMM_A1`.

---

## [2026-12-14] — Точность 3D-геометрии: тумблер БП, посадка GPU в PCIe x16, слот M.2_1 со стикером поверх чипов и разнесение CPU_PWR1 / CPU_FAN / 3D Hardware Precision: PSU Rocker Tilt, Flush PCIe x16 GPU Seating, M.2_1 Layered Drive & Separated CPU_PWR1 / CPU_FAN Headers

### 🇷🇺 Русский
- **Исправлено:**
  - **Тумблер питания БП (`I / O`):** исправлена полярность наклона клавиши — в положении «I» (вкл., зелёный) верхняя половина `I` физически утапливается внутрь (`-0.28 рад`), а `O` выступает наружу; в положении «O» (выкл., красный) внутрь утапливается `O` (`+0.28 рад`), а `I` выступает наружу (на обзоре `0` без спойлеров).
  - **Посадка видеокарты в слоте PCIe x16 (`gpu_pcie`):** контактная гребёнка (`pcieEdgeShort`/`pcieEdgeLong`) и текстолит видеокарты выровнены точно по центру разъёма PCIe x16 и ключу слота (`y = -0.14`) — при защёлкнутом состоянии видеокарта стоит ровно и вплотную, а при снятии фиксатора наглядно приподнимается из слота.
  - **Слот `M.2_1` между кулером CPU и видеокартой и реалистичный накопитель M.2 NVMe:** основной слот `M.2_1` (с пустым разъёмом M-Key, стойкой крепления и маркировкой `M.2_1 · NVMe`) перенесён на классическое место между сокетом CPU и видеокартой (`M.2_2` ниже GPU); сам M.2 2280 собран в 3 слоя — тёмная плата с золотыми контактами, видимые по краям микросхемы контроллера и NAND-памяти под наклейкой, и чёткий неперекрытый заводской стикер поверх чипов (`1024×256`).
  - **Разнесены разъёмы `CPU_PWR1 8-pin` и `CPU_FAN 4-pin`:** колодка `CPU_PWR1 8-pin` (`x = -0.26`) и разъём `CPU_FAN 4-pin` (`x = +0.58`) полностью разведены по верхнему краю материнской платы (метка `DIMM` аккуратно между ними, 3-жильный PWM-шлейф проходит дугой без наложений на заголовки, штекеры и шелкографию).
- **Проверено:**
  - Пройдены все **175/175** unit-тестов Vitest (включая проверку полярности наклона тумблера БП `ON < 0` / `OFF > 0` / `overview === 0`) и **12/12** E2E-тестов Playwright в Chrome (1.7 мин, все 37 сценариев, 0 ошибок консоли/страницы), визуально проверены все 8 контрольных ракурсов и живой деплой.

### 🇬🇧 English
- **Fixed:**
  - **PSU Rocker Switch (`I / O`) Tilt Polarity:** inverted rocker tilt direction so ON (`I` lit green) physically presses `I` inward (`-0.28 rad`) with `O` protruding, while OFF (`O` lit red) presses `O` inward (`+0.28 rad`) with `I` protruding (`overview` stays neutral `0`).
  - **Straight & Flush GPU Seating in PCIe x16 Slot (`gpu_pcie`):** aligned `pcieEdgeShort`, `pcieEdgeLong`, and the GPU PCB squarely inside the PCIe x16 cavity and notch (`y = -0.14`) when seated, with a clear tilted lift-out pose and open latch when unseated.
  - **Primary `M.2_1` Bay Between CPU Cooler & GPU + 3-Layer Realistic M.2 NVMe:** relocated `M.2_1` (with permanent M-Key socket, brass standoff, and `M.2_1 · NVMe` silkscreen) between CPU socket and GPU (`M.2_2` below GPU); built realistic 3-layer M.2 2280 geometry (dark PCB + gold M-Key edge, controller/NAND ICs peeking around edges underneath, and a crisp 100% unobstructed `1024×256` factory label sticker on top).
  - **Separated `CPU_PWR1 8-pin` & `CPU_FAN 4-pin` Headers:** spaced `CPU_PWR1 8-pin` (`x = -0.26`) and `CPU_FAN 4-pin` (`x = +0.58`) cleanly across the top motherboard edge with `DIMM` neatly between them, arched 3-wire PWM fan routing, and zero header/plug/silkscreen overlap in `cpu_ram` and `power_panel`.
- **Verified:**
  - All **175/175** Vitest unit tests (including PSU rocker polarity verification) and **12/12** Playwright Chrome E2E specs (1.7m, all 37 scenarios, 0 console/page errors) passed; visually audited all 8 targeted Chrome views plus live Vercel production.

---

## [2026-12-14] — Звуковые сигналы победы и ошибки техники безопасности / Victory Chime & Power-Safety Error Audio Cues

### 🇷🇺 Русский
- **Добавлено:**
  - **Сигнал победы (`playFaultResolvedSound` в `src/utils/postAudio.ts`):** при появлении сообщения «Неисправность устранена!» в режиме тренировки однократно воспроизводится короткий приятный восходящий аккорд (3 тона `C5 → E5 → G5`, ~390 мс через Web Audio API).
  - **Звук ошибки техники безопасности (`playPowerSafetyErrorSound` в `src/utils/postAudio.ts`):** при каждой попытке установить, снять или переставить внутренний компонент либо кабель при включённом ПК вместе с миганием плашки «Техника безопасности» воспроизводится отчётливый короткий нисходящий сигнал ошибки (`310 Гц → 215 Гц`).
- **Проверено:**
  - Добавлен модульный тест Web Audio (`tests/unit/ui-3d-helpers.test.ts`), пройдены все **174/174** unit-тестов Vitest, **12/12** E2E-тестов Playwright в Chrome и проверка в продакшене на Vercel.

### 🇬🇧 English
- **Added:**
  - **Fault Resolved Victory Chime (`playFaultResolvedSound` in `src/utils/postAudio.ts`):** plays a brief warm ascending 3-note chime (`C5 → E5 → G5`, ~390ms via Web Audio API) once whenever a training fault transitions to resolved.
  - **Power-Safety Error Alert (`playPowerSafetyErrorSound` in `src/utils/postAudio.ts`):** plays a crisp descending 2-tone error buzz (`310 Hz → 215 Hz`) synchronized with every repeated flash of the `power-safety-banner` when attempting internal hardware/cable mutations while powered on.
- **Verified:**
  - Added Web Audio unit test coverage (`tests/unit/ui-3d-helpers.test.ts`); all **174/174** Vitest unit tests, **12/12** Playwright Chrome E2E specs, and live Vercel production checks passed.

---

## [2026-12-14] — Оптимизация 3D-производительности, плавные физические 3D-анимации и индустриальный редизайн / 3D Performance Overhaul, Smooth Physical 3D Animations & Swiss Industrial Bench Redesign

### 🇷🇺 Русский
- **Оптимизация производительности (устранены фризы и подлагивания):**
  - **Постоянный LRU-кэш текстур (`src/components/SystemUnit3D/textureCache.ts` и кэш `monitorBuilder.ts`):** все 23 процедурные 3D-текстуры ПК и 5 статических текстур монитора кэшируются по ключу и не перерисовываются при переключениях сцен и демонтаже узлов; оптимизированы сверхкрупные буферы (`1536×1536` плата, `1228×3072` задняя стенка, `780×1536` щиток Rear I/O) с сохранением `16×` анизотропной фильтрации.
  - **Мгновенное переключение зон без пересборки 3D-сцены (`pcCaseBuilder.ts`, `CaseScene3D.tsx`):** перестройка сцены выполняется только при изменении состава комплектующих; переходы `gpu_pcie` ↔ `← Обзор 3D`, переключение кабелей, защёлок, термопасты, кулера и батарейки работают in-place через `applyRigState` (от `12–19 мс`, полное ускорение E2E-прогона в **2.0×** — с 3.6 до 1.8 мин!), плюс 0 холостых WebGL-отрисовок в покое и rAF-троттлинг наведения без аллокаций.
- **Плавные физические 3D-анимации (220–320 мс, `easeOutCubic` с плавным реверсом):**
  - Анимированы все 12 механизмов ПК: посадка и защёлки ОЗУ, посадка GPU и защёлка PCIe x16 + кабель PCIe 6+2 pin, снятие/установка кулера (включая гибкие шланги СЖО), рычаг сокета CPU (ILM), нанесение 3D-термопасты, дуга извлечения/установки батарейки CR2032, подключение ATX 24-pin / CPU_PWR 8-pin / CPU_FAN 4-pin / F_PANEL PWR_SW, кабели SATA Data 7-pin и Power 15-pin, тумблер БП `I / O`, все кабели задней панели (220В, Ethernet RJ-45, USB, видеокабель) и плавное появление новых деталей из «Верстака».
  - Анимированы тыльные кабели 3D-монитора (`monitorBuilder.ts`, `Monitor3D.tsx`): плавное выдвижение/дуга сетевого шнура `220V IEC C13/C14` с нарастанием свечения LED и плавное переключение видеокабеля `HDMI` ↔ `DisplayPort` по запросу (0% нагрузки в покое).
- **Индустриальный редизайн интерфейса (Swiss Industrial / Braun Service Bench):**
  - Полностью убран бежевый точечный фон, пастельная «радуга» кнопок и объёмные тени; внедрена инженерная типографика **`IBM Plex Sans` + `IBM Plex Mono`** (`tabular-nums`), матовая палитра анодированного алюминия и графита (`#e3e7ee` / `#f7f8fa` / `#151920`), чёткая сетка `1px` с острыми скруглениями `2–4px`, единый сигнально-оранжевый акцент (`#d95f18`), фрезерованный прямоугольный выключатель питания ПК под системным блоком и чертёжные CAD-метки 3D-узлов.
- **Проверено:**
  - Пройдены все **173/173** unit-тестов Vitest (добавлены тесты LRU-кэша текстур, всех 12 PC-анимаций, нулевых спойлеров при возврате на обзор и анимаций монитора), **12/12** E2E-тестов Playwright в Chrome (за 1.8 мин, 0 ошибок консоли/страницы) и визуальный аудит 12 скриншотов на `1440×900`, `1280×800` и `390×844` + живой деплой.

### 🇬🇧 English
- **Performance Overhaul (Eliminated Input Lag & Stutter):**
  - **Persistent LRU Texture Cache (`src/components/SystemUnit3D/textureCache.ts` & static cache in `monitorBuilder.ts`):** all 23 procedural PC CanvasTextures and 5 static monitor textures are cached across remounts and never disposed by scene teardown; optimized oversized canvases (`1536×1536` motherboard, `1228×3072` rear wall, `780×1536` Rear I/O shield) while retaining `16×` anisotropic crispness.
  - **Zero-Rebuild Zone Switching & In-Place State Sync (`pcCaseBuilder.ts`, `CaseScene3D.tsx`):** scene rebuilds occur strictly on hardware topology changes; zone switches (`gpu_pcie` ↔ `← Обзор 3D`) and cable/latch/paste/cooler/CMOS toggles update in-place via `applyRigState` (`12–19ms`, cutting total Playwright E2E suite time in half — **2.0× speedup** from 3.6m to 1.8m!), with zero idle WebGL draw calls and zero-allocation rAF-throttled raycasting.
- **Smooth Physical 3D Animations (220–320ms reversible `easeOutCubic`):**
  - Animated all 12 PC hardware mechanisms: DIMM sticks & latches, GPU PCIe x16 seating/latch & tracking 6+2 pin harness, liftable CPU cooler arc (with flexing AIO hoses), CPU socket ILM lever, 3D thermal paste spread/wipe, CR2032 coin battery arc, ATX 24-pin / EPS 8-pin / CPU_FAN 4-pin / F_PANEL PWR_SW plugs, SATA Data 7-pin & Power 15-pin harnesses, PSU `I / O` rocker tilt, all rear panel cables (220V AC, Ethernet RJ-45, USB, video), and Workbench component slide-in.
  - Animated 3D Monitor rear cords (`monitorBuilder.ts`, `Monitor3D.tsx`): smooth `220V IEC C13/C14` pull-out & hanging arc with LED ramp, plus `HDMI` ↔ `DisplayPort` cable glide on an on-demand rAF loop (0% idle GPU).
- **Swiss Industrial / Braun Service Bench Redesign:**
  - Replaced beige dot-grid wallpaper, pastel rainbow button colors, and puffy shadowed cards with **`IBM Plex Sans` + `IBM Plex Mono`** (`tabular-nums`), anodized cool-slate & graphite surfaces (`#e3e7ee` / `#f7f8fa` / `#151920`), crisp `1px` architectural hairline borders (`2–4px` radii), a single restrained Braun Signal-Orange accent (`#d95f18`), a milled rectangular bench power switch under the System Unit, and CAD-grade 3D callout tags.
- **Verified:**
  - All **173/173** Vitest unit tests (including `textureCache`, all 12 PC animations + spoiler-free overview snap, and Monitor rear cable animations), **12/12** Playwright Chrome E2E specs (1.8m total, 0 console/page errors), 12 visual audit screenshots across `1440×900`, `1280×800`, and `390×844`, and live Vercel production passed.

---

## [2026-12-14] — Сигналы спикера в справочнике кодов POST и повторная вспышка предупреждения безопасности / Speaker Beep Column in POST Codes Reference & Repeating Power-Safety Alert Flash

### 🇷🇺 Русский
- **Добавлено:**
  - **Колонка «Сигнал спикера» в справочнике кодов POST (`post-codes-modal` и `POST_CODE_REFERENCE`):** для каждого кода AMI UEFI (`--`, `00`, `55`, `d6`, `F2`, `A2`, `A9`, `Ab`, `AA`, `A0`) указан точный звуковой сигнал системного спикера (от «Тишина» до «3 длинных сигнала», «1 длинный + 3 коротких сигнала», «2 коротких / прерывистый» и «1 короткий сигнал»), совпадающий с движком `postAudio.ts`.
  - **Повторное визуальное привлечение внимания при попытке работы под напряжением (`noticePulseId` + `@keyframes safety-banner-flash`):** при каждой повторной попытке установить, снять или заменить внутренний узел или кабель при включённом ПК баннер «Сначала выключите ПК» повторно вспыхивает янтарно-коралловой подсветкой как в основном окне, так и внутри «Верстака» (с поддержкой `prefers-reduced-motion`).
- **Проверено:**
  - Пройдены все **170/170** unit-тестов Vitest (`tsc --noEmit` 0 ошибок, `vite build` чистый) и **12/12** E2E-тестов Playwright в Chrome (включая проверку всех сигналов спикера в `post-codes-modal` и инкремент `data-pulse-id` `1 → 2 → 3` с анимацией `safety-banner-flash`), визуально проверены оба новых экрана и живой деплой.

### 🇬🇧 English
- **Added:**
  - **«Сигнал спикера» (Speaker Beep) column in the POST Codes Reference modal (`post-codes-modal` & `POST_CODE_REFERENCE`):** documents the exact PC speaker beep pattern for every AMI UEFI code (`--`, `00`, `55`, `d6`, `F2`, `A2`, `A9`, `Ab`, `AA`, `A0`) matching `postAudio.ts`.
  - **Repeating Power-Safety Warning Flash (`noticePulseId` + `@keyframes safety-banner-flash`):** increments `noticePulseId` and replays a crisp dual amber/coral highlight pulse on `power-safety-banner` on every repeated attempt to mutate internal hardware or cables while powered ON (both in the workspace and inside the Workbench Drawer, with `prefers-reduced-motion` support).
- **Verified:**
  - All **170/170** Vitest unit tests (`tsc --noEmit` 0 errors, clean `vite build`) and **12/12** Playwright Chrome E2E specs (including `post-codes-modal` speaker beep assertions and `data-pulse-id` `1 → 2 → 3` animation checks) passed with zero console/page errors, visually verified locally and on live Vercel production.

---

## [2026-12-14] — Кнопка питания под системным блоком, увеличенные окна 3D-стенда и заморозка масштаба экрана при повороте / Power Button Beneath System Unit, Enlarged Screen-Filling 3D Viewports & Zero-Reflow Oblique Monitor Projection

### 🇷🇺 Русский
- **Изменено:**
  - **Кнопка включения/выключения ПК (`power-btn`) перенесена из верхней панели прямо под 3D-окно системного блока** в виде тактильной аппаратной кнопки (`.system-unit-power-bar`) с иконкой питания стандарта IEC 60417 (SVG), подписью «Включить ПК» / «Выключить ПК» и живым светодиодным индикатором состояния. Обновлены все подсказки на экране монитора и в модальном окне подсказки («нажмите «Включить ПК» под системным блоком»).
  - **Увеличены рабочие окна 3D-системного блока и 3D-монитора** на десктопе (`max-width: 1920px`, компактная шапка и поля, адаптивные высоты `clamp(...)` и выравнивание обеих панелей по нижнему краю), чтобы оба окна занимали доминирующую часть экрана при **нулевой вертикальной прокрутке** на `1440×900` (включая вид на тыльную панель монитора `180°`) и корректно отображались на `1280×800`, `1024×768` и мобильных `390×844`.
  - **Заморожен базовый размер вёрстки экрана монитора при вращении (`computeMonitorOverlayRect`):** ширина, высота и координаты HTML-экрана фиксируются строго по ракурсу `0°` (`0px` сдвига при повороте до `±60°`), а проективная гомография `matrix3d(...)` плавно проецирует жёсткий экран на 4 угла 3D-рамки с точностью `< 0.05px` — кнопки POST остаются в один ряд, а вкладки и строки UEFI BIOS больше не переносятся и не «прыгают» при повороте.
- **Проверено:**
  - Пройдены все **170/170** unit-тестов Vitest (включая строгий инвариант нулевого reflow на `0°/15°/30°/45°/-45°/60°` и точность `matrix3d` `< 0.05px`) и **12/12** E2E-тестов Playwright в Chrome (включая проверку `0px` дельты для POST и UEFI BIOS на `+45°`, мобильную кнопку питания и отсутствие вертикального скролла на `1440×900`), визуально проверены все 6 новых скриншотов и живой деплой.

### 🇬🇧 English
- **Changed:**
  - **Relocated PC Power button (`power-btn`) from the TopBar directly beneath the 3D System Unit** as a tactile hardware control bar (`.system-unit-power-bar`) featuring an IEC 60417 Power SVG icon, `Включить ПК` / `Выключить ПК` label, and live status LED. Updated monitor standby copy and Hint instructions accordingly.
  - **Enlarged both 3D System Unit & 3D Monitor viewports** to occupy the dominant majority of desktop screens (`max-width: 1920px`, tighter chrome, fluid `clamp(...)` heights, equal-height stretched columns) with **zero vertical page scroll** at `1440×900` (including the `180°` monitor rear view) while keeping `1280×800`, `1024×768`, and `390×844` mobile layouts crisp and overflow-free.
  - **Froze Monitor UI layout dimensions during 3D rotation (`computeMonitorOverlayRect`):** HTML overlay `width`, `height`, `left`, and `top` stay locked strictly to the `yaw = 0°` reference box (`0px` delta across `0°..±60°`) while `matrix3d(...)` homography projects the rigid screen plane onto all 4 Three.js bezel corners within `< 0.05px`, eliminating all POST button wrapping and UEFI BIOS text/column reflow during rotation.
- **Verified:**
  - All **170/170** Vitest unit tests (including strict zero-reflow invariants across `0°/15°/30°/45°/-45°/60°` and `< 0.05px` `matrix3d` corner lock) and **12/12** Playwright Chrome E2E specs (including `0px`-delta POST & UEFI BIOS `+45°` checks, mobile power toggle, and zero-scroll `1440×900` bounds) passed with zero console/page errors, visually confirmed across 6 local Chrome views and live Vercel production.

---

## [2026-12-14] — Точная 3D-проекция экрана монитора под углом, неискажённая 3D-типографика 1:1, зазор решётки БП и раскладка полок SSD/HDD / Exact Oblique 3D Monitor Homography, 1:1 Aspect-Matched 3D Typography, PSU Grille Clearance & Clean SSD/HDD Shelf Spacing

### 🇷🇺 Русский
- **Исправлено:**
  - **Экран 3D-монитора под углом (`±45°`, `30°–60°`):** внедрена точная 8-степенная проективная гомография (`matrix3d(...)` с `transform-origin: 0 0` и точностью углов `< 0.05px` относительно `THREE.PerspectiveCamera`) и плавное отдаление камеры на наклонных ракурсах (`0°` и `180°` не изменились) — содержимое экрана монитора больше не обрезается сверху и не искажается под углом `±45°`, а края рамки прилегают без белых зазоров и ореолов.
  - **1:1 пропорции текстур и чёткая 3D-типографика без растягивания (`pcCaseBuilder.ts`):** все 3D-текстуры приведены в точное соответствие пропорциям граней с автоподбором размера шрифта (`fitFontSize`) без обрезки многоточием: боковая стенка БП (`1024×544`), кожух видеокарты (`1792×256`), передняя и верхняя крышки `2.5" SATA SSD` (`1280×272` и `768×832`), `3.5" SATA HDD` (`1312×256` и `944×1024`), `M.2 NVMe` (`1088×256`), задняя панель корпуса (`1636×4096`), щиток `Rear I/O` (`1040×2048`), планка видеокарты (`1248×512`), задняя панель БП (`1280×800`) и клавиша `I / O` (`366×256`).
  - **Видеокарта (`gpu_pcie` и обзор):** удалена горизонтальная медная полоса, перекрывавшая надписи на кожухе видеокарты; полностью читаются название, `PCIe 4.0 x16` и рамка `PCIe 6+2 pin / 8-PIN PWR →` с чистым зазором до кабеля 8-pin.
  - **Задняя панель БП (`psu_io`):** сотовая вентиляционная решётка смещена вправо (`65%..96%` ширины пластины, подпись `ATX {W}W · 80+` по центру решётки), полностью устранено наложение решётки на тумблер питания `I / O`.
  - **Корзина накопителей (`storage` и обзор):** добавлен детерминированный распределитель полок `assignSataDriveBayIndices` — в смешанных сборках `2.5" SATA SSD` размещается на верхней полке (`0`), а `3.5" SATA HDD` — на второй полке снизу (`2`), оставляя свободную полку между дисками и аккуратно разводя SATA-кабели и метки без «каши».
- **Проверено:**
  - Пройдены все **170/170** unit-тестов Vitest (включая проверку точности `matrix3d` `< 0.05px` против реальной `THREE.PerspectiveCamera` на `0°/+30°/+45°/-45°/60°` и раскладку полок `assignSataDriveBayIndices`) и **12/12** E2E-тестов Playwright в Chrome (0 ошибок консоли/страницы), визуально проверены все 7 контрольных ракурсов + живой деплой.

### 🇬🇧 English
- **Fixed:**
  - **Oblique 3D Monitor Screen Projection (`±45°`, `30°–60°`):** replaced approximate CSS `rotateY` with exact closed-form 8-DOF planar homography (`matrix3d(...)` with `transform-origin: 0 0`, locking all 4 overlay corners within `< 0.05px` of `THREE.PerspectiveCamera`) plus proportional oblique camera pullback (`0` change at `0°` and `180°`), eliminating top bezel clipping, skew, and border seams at `±45°`.
  - **1:1 Aspect-Matched 3D Textures & Auto-Fit Typography (`pcCaseBuilder.ts`):** matched every 3D canvas texture ratio 1:1 to its physical box face with `fitFontSize` (eliminating stretched text and `...` cutoffs): PSU side (`1024×544`), GPU shroud (`1792×256`), `2.5" SATA SSD` front/top (`1280×272` / `768×832`), `3.5" SATA HDD` front/top (`1312×256` / `944×1024`), `M.2 NVMe` (`1088×256`), rear wall (`1636×4096`), Rear I/O shield (`1040×2048`), GPU bracket (`1248×512`), PSU rear plate (`1280×800`), and `I / O` rocker (`366×256`).
  - **GPU Shroud Clarity (`gpu_pcie` & overview):** removed the horizontal copper strip cutting across GPU text and shifted the `PCIe 6+2 pin / 8-PIN PWR →` badge cleanly left of the 8-pin cable harness so all GPU specs (`PCIe 4.0 x16`) and power labels stay 100% unobstructed.
  - **PSU Rear Exhaust Grille Clearance (`psu_io`):** moved the honeycomb exhaust grille right (`65%..96%` of PSU plate width, `ATX {W}W · 80+` centered above), leaving a crisp steel clearance gap beside the `I / O` rocker bezel.
  - **Storage Cage Shelf Allocation (`storage` & overview):** added `assignSataDriveBayIndices` placing `2.5" SATA SSD` on the top shelf (`0`) and `3.5" SATA HDD` on the **2nd shelf from the bottom (`2`)** in mixed builds, spacing SATA cables and pins cleanly with zero crowding.
- **Verified:**
  - All **170/170** Vitest unit tests (including `< 0.05px` `matrix3d` corner-lock verification against `THREE.PerspectiveCamera` across `0°/+30°/+45°/-45°/60°` and `assignSataDriveBayIndices`) and **12/12** Playwright Chrome E2E specs passed with zero console/page errors; visually audited all 7 Chrome views plus live Vercel production.

---

## [2026-12-14] — Ethernet RJ-45, съёмная батарейка CR2032, 3D-термопаста и 4 вида кулеров, iGPU-сборки, 3.5" HDD и 37 сценариев / Ethernet RJ-45, Removable CR2032 Battery, 3D Thermal Paste & 4 Cooler Styles, iGPU Builds, 3.5" HDD & 37 Scenarios

### 🇷🇺 Русский
- **Добавлено:**
  - **Сетевой кабель Ethernet (RJ-45) и диагностика на рабочем столе ОС:** интерактивный 3D-порт `LAN RJ-45` с индикаторами линка и синим кабелем Cat6 (подключён или лежит на верстаке рядом с ПК, поддерживает горячее подключение). При отключении Ethernet, USB-клавиатуры или USB-мыши ПК загружается в ОС и выводит реалистичные неспойлерные системные оповещения («Нет подключения к интернету», «Клавиатура не обнаружена», «Мышь не обнаружена»), панель «Состояние системы» и индикаторы в трее (горячее подключение сразу снимает ошибку).
  - **Съёмная 3D-батарейка BIOS `CR2032 3V` (`BAT1`) в зоне «Питание и F_PANEL»:** при извлечении виден пустой держатель с золотым контактом и снятая серебристая батарейка рядом; в UEFI BIOS и в ОС дата сбрасывается на `01.01.2000 00:00` с ошибкой системного времени RTC.
  - **4 реалистичных 3D-типа кулеров (`box_low_profile`, `tower_single`, `tower_dual`, `aio_liquid`) и расширенный каталог:** 14 моделей кулеров (от боксовых 65 Вт до двойных башен и СЖО 240 мм с помпой, шлангами и верхним радиатором), автоматический подбор кулера по TDP процессора в случайных сборках, 36 моделей процессоров с широким выбором `iGPU` (с бейджами «iGPU · Встроенная графика» в Верстаке) и 12 накопителей (4× `M.2 NVMe`, 4× `2.5" SATA SSD`, 4× `3.5" SATA HDD`).
  - **Интерактивный сокет CPU, 3D-термопаста и съёмный кулер (`cpu_ram`):** кулер можно снять/отвести в сторону, осмотреть открытую крышку процессора (IHS) и рычаг сокета, нанести или стереть реалистичную серебристую 3D-термопасту и установить кулер обратно. Отсутствие термопасты (`94 °C`) и слабый кулер (`91 °C`) вызывают перегрев и троттлинг в BIOS и ОС, незакреплённый кулер — ошибку POST `CPU Over Temperature Error!` (`99 °C`), незафиксированный процессор — остановку POST на коде `00`.
  - **Детализированный 3.5" SATA HDD и смешанные накопители:** новый рабочий пресет сразу включает `2.5" SATA SSD` + `3.5" SATA HDD` (штампованная алюминиевая крышка, шпиндель, винты Torx), наглядно отличающиеся от `M.2 NVMe` в 3D и в BIOS.
  - **Расширен пул сценариев неисправностей с 24 до 37:** добавлены `ethernet_disconnected`, `usb_keyboard_and_mouse_disconnected`, `ethernet_and_usb_mouse_disconnected`, `cmos_battery_missing`, `ethernet_and_cmos_missing`, `cpu_unseated`, `cooler_unmounted`, `missing_thermal_paste`, `underpowered_cooler_overheat`, `igpu_no_dgpu_cable_unplugged`, `igpu_no_dgpu_wrong_input`, `hdd_no_power`, `hdd_no_data` (все с 100% отсутствием спойлеров на обзоре, в BIOS и в ОС).
- **Проверено:**
  - Пройдены все **168/168** unit-тестов Vitest (`tsc --noEmit` 0 ошибок, `vite build` чистый) и **12/12** E2E-тестов Playwright в Chrome (покрыты все **37/37** сценариев неисправностей, 0 ошибок консоли/страницы), визуально проверены все новые 3D-модели, ошибки ОС и живой деплой.

### 🇬🇧 English
- **Added:**
  - **Interactive Ethernet RJ-45 & Live OS Desktop Diagnostics:** interactive 3D `LAN RJ-45` port with link LEDs and blue Cat6 cable (plugged or lying loose on the workbench desk, hot-pluggable). Unplugged Ethernet, USB keyboard, or USB mouse now boot into OS Desktop displaying authentic spoiler-free system alerts («Нет подключения к интернету», «Клавиатура не обнаружена», «Мышь не обнаружена»), a 6-item live «Состояние системы» status grid, and taskbar status tray (hot-plugging clears alerts live).
  - **Removable 3D `CR2032 3V` BIOS Battery (`BAT1`) in `power_panel`:** removing the battery exposes the empty socket's gold center contact with the loose silver coin cell resting beside it, resetting UEFI BIOS & OS Desktop clocks to `01.01.2000 00:00` (`rtc_time_error`).
  - **4 Distinct 3D Cooler Styles (`box_low_profile`, `tower_single`, `tower_dual`, `aio_liquid`) & Expanded Catalogs:** 14 CPU coolers (65W box to 300W 240mm AIO liquid with pump block, braided hoses, and top-mounted radiator), TDP-appropriate cooler pairing in random builds, 36 CPUs with rich `iGPU` selection and Workbench badges, and 12 storage drives (4× `M.2 NVMe`, 4× `2.5" SATA SSD`, 4× `3.5" SATA HDD`).
  - **Interactive CPU Socket, 3D Thermal Paste & Liftable Cooler (`cpu_ram`):** unmount/park the cooler to inspect the laser-etched CPU IHS & retention lever, apply/wipe realistic metallic silver 3D thermal paste, and remount. Dry IHS (`94 °C`) and undersized cooler (`91 °C`) trigger CPU overheat/throttling alerts in BIOS & OS; unmounted cooler halts on `CPU Over Temperature Error!` (`99 °C`); unseated CPU halts POST at code `00`.
  - **Distinct Realistic 3.5" SATA HDD & Mixed Storage:** default working build now ships with both a `2.5" SATA SSD` and a detailed `3.5" SATA HDD` (brushed aluminum cover, spindle hub, Torx screws), clearly distinct from `M.2 NVMe` across 3D views, BIOS, and Workbench.
  - **Expanded Fault Scenarios from 24 → 37:** added `ethernet_disconnected`, `usb_keyboard_and_mouse_disconnected`, `ethernet_and_usb_mouse_disconnected`, `cmos_battery_missing`, `ethernet_and_cmos_missing`, `cpu_unseated`, `cooler_unmounted`, `missing_thermal_paste`, `underpowered_cooler_overheat`, `igpu_no_dgpu_cable_unplugged`, `igpu_no_dgpu_wrong_input`, `hdd_no_power`, and `hdd_no_data` (100% spoiler-free Overview, BIOS & OS Desktop).
- **Verified:**
  - All **168/168** Vitest unit tests (`tsc --noEmit` 0 errors, clean `vite build`) and **12/12** Playwright Chrome E2E specs (full coverage of all **37/37** fault scenarios, 0 console/page errors) passed, with visual verification across all new 3D hardware models, OS Desktop error states, and live Vercel production.

---

## [2026-12-14] — Упрощение панели монитора и съёмный 3D-кабель питания 220V IEC C14 / Streamlined Monitor UI & Pluggable 3D 220V IEC C14 Power Cord

### 🇷🇺 Русский
- **Изменено:**
  - Питание монитора переведено на физический съёмный 3D-кабель **`220V IEC C14 / C13`** на задней панели монитора: когда кабель вставлен — монитор автоматически включён (горит зелёный светодиод питания); когда отключён — видна пустая 3-контактная латунная розетка `220V IEC C14` и свободно свисающий штекер `220V IEC C13` прямо под ней. Подключение и отключение выполняется прямым 3D-кликом по кабелю или розетке (с неблокирующей всплывающей подсказкой).
  - Нижняя панель задней стороны монитора (`monitor-rear-panel`) максимально очищена и содержит **только** переключатель видеовхода монитора (`Видеовход монитора`: `HDMI` и `DisplayPort`), а высота 3D-сцены задней панели увеличена для ещё более удобного клика по портам.
  - Переключение видеокабеля между материнской платой и дискретной видеокартой выполняется исключительно физическим 3D-кликом по портам `HDMI`/`DP` на задней панели системного блока (с расширенными хитбоксами).
  - Подсказки и тексты сценариев (`monitor_power_off`, `monitor_off_and_wrong_input`, `monitor_on_mobo_with_dgpu`, `monitor_cable_disconnected`) обновлены под физический 3D-кабель питания монитора `220V IEC C14` и прямое подключение кабеля в GPU на задней панели ПК.
- **Удалено:**
  - Полностью удалён индикатор угла поворота и стороны монитора (`.monitor-yaw-badge`: `0°`, `180°`, `Экран`, `Задняя панель`) из верхней панели монитора.
  - Полностью удалены из-под задней панели монитора списки «Видеовыход на ПК», «Разъём кабеля», строка состояния кабеля, заголовок `VESA / OSD` и кнопка «Питание» (`monitor-rear-power-btn`).
  - Полностью удалены тумблер питания `I / O` с задней 3D-панели монитора и кнопка питания с передней рамки (`monitor-bezel-power-btn`).
- **Проверено:**
  - Пройдены все **168/168** unit-тестов Vitest и **11/11** E2E-тестов Playwright в Chrome (все 24 сценария неисправностей, 0 ошибок консоли/страницы), визуально проверены передняя и задняя 180° стороны 3D-монитора с вставленным и отключённым кабелем `220V IEC C14`.

### 🇬🇧 English
- **Changed:**
  - Replaced monitor power switches with a physically pluggable 3D **`220V IEC C14 / C13`** power cord on the monitor's rear panel: when plugged in, the monitor powers ON automatically (green LED lit); when unplugged, an empty 3-prong brass `220V IEC C14` inlet and a visibly hanging `220V IEC C13` plug appear directly below it and toggle via direct 3D clicking (with non-occluding hover HUD).
  - Simplified the bottom rear monitor bar (`monitor-rear-panel`) down to **only** the monitor input selector (`Видеовход монитора`: `HDMI` and `DisplayPort`), while expanding the rear 3D viewport height for effortless port interaction.
  - Switching the video cable between motherboard and discrete GPU now happens strictly via direct 3D clicks on the PC rear panel's `HDMI`/`DP` sockets (with expanded hitboxes).
  - Updated fault hints and diagnostics (`monitor_power_off`, `monitor_off_and_wrong_input`, `monitor_on_mobo_with_dgpu`, `monitor_cable_disconnected`) to reference plugging the 3D `220V IEC C14` monitor power cord and clicking the PC rear GPU video port.
- **Removed:**
  - Completely removed the monitor angle/face indicator badge (`.monitor-yaw-badge`: `0°`, `180°`, `Экран`, `Задняя панель`) from the monitor toolbar.
  - Completely removed the `Видеовыход на ПК` dropdown, `Разъём кабеля` dropdown, cable status readout, `VESA / OSD` header, and `Питание` button (`monitor-rear-power-btn`) from beneath the rear monitor panel.
  - Completely removed the 3D `I / O` rocker switch from the monitor rear and the front bezel power button (`monitor-bezel-power-btn`).
- **Verified:**
  - All **168/168** Vitest unit tests and **11/11** Playwright Chrome E2E specs pass across all 24 fault scenarios with zero console/page errors; visually verified monitor front, rear 180° plugged, and rear 180° unplugged 3D states.

---

## [2026-12-14] — Только HDMI и DisplayPort, удаление зелёных плашек-подсказок, чёткий 3D-текст и зум до 4.0× / HDMI & DisplayPort Only, Removed Green Port Hints, Ultra-Sharp 3D Typography & 4.0× Zoom

### 🇷🇺 Русский
- **Изменено:**
  - Все видеовыходы и видеовходы на мониторе, всех 24 дискретных видеокартах и материнских платах унифицированы до двух современных цифровых стандартов — **`HDMI` и `DisplayPort`** (полностью убраны устаревшие `VGA` и `DVI-D` из типов, каталогов, 3D-моделей, подписей и интерфейса).
  - Максимальное приближение колёсиком мыши на 3D-системном блоке (включая заднюю панель `psu_io` и все крупные планы) увеличено с `2.8×` до **`4.0×`** с расширенными границами панорамирования и автоматическим скрытием вынесенных за пределы кадра меток.
  - Существенно повышена чёткость и контрастность текста на 3D-корпусах, комплектующих и 3D-мониторе: анизотропная фильтрация `16×`, рендеринг WebGL с `DPR ≥ 2`, матовые небликующие таблички маркировки (`roughness: 0.68–0.74`) и контрастная белая типографика для `HDMI`, `DP`, `USB 2.0 Клав.`, `USB 2.0 Мышь`, `USB 3.0 Флешка`, `LAN RJ-45`, `AUDIO 3.5mm`, `220V IEC C14` и `I / O`.
  - Сценарий #24 обновлён под цифровые порты: `monitor_off_and_wrong_input` (монитор выключен и выбран несовпадающий цифровой вход `HDMI`/`DisplayPort` при кабеле в GPU — всего 24 уникальных сценария).
- **Удалено:**
  - Полностью удалены все зелёные информационные плашки-подсказки (`.scene3d-port-tag` и `.scene3d-leader-tag`, такие как `Rear I/O: ...`, `Видеовыходы GPU: ...`) со всех зон 3D-системного блока, включая заднюю панель `psu_io`.
- **Проверено:**
  - Пройдены все **168/168** unit-тестов Vitest и **11/11** E2E-тестов Playwright в Chrome (0 ошибок консоли/страницы), визуально подтверждены `4.0×` зум, отсутствие зелёных плашек и чёткость маркировки `HDMI`/`DisplayPort` на ПК и мониторе.

### 🇬🇧 English
- **Changed:**
  - Unified video ports across the 3D monitor, all 24 discrete GPUs, and all motherboards strictly to **`HDMI` and `DisplayPort`** (removed legacy `VGA` and `DVI-D` from types, hardware catalogs, 3D meshes, textures, and UI controls).
  - Increased maximum mouse-wheel zoom on the 3D system unit (including the `psu_io` rear panel and all close-ups) from `2.8×` to **`4.0×`** with expanded pan bounds and automatic off-screen pin culling.
  - Upgraded 3D text clarity and contrast across both the PC case/hardware and 3D monitor: `16×` anisotropic texture filtering, `DPR ≥ 2` WebGL rendering, matte glare-free label plates (`roughness: 0.68–0.74`), and crisp high-contrast typography for `HDMI`, `DP`, `USB 2.0 Клав.`, `USB 2.0 Мышь`, `USB 3.0 Флешка`, `LAN RJ-45`, `AUDIO 3.5mm`, `220V IEC C14`, and `I / O`.
  - Replaced the 24th fault scenario with `monitor_off_and_wrong_input` (monitor powered off plus mismatched digital `HDMI`/`DisplayPort` input on GPU — preserving 24 unique scenarios).
- **Removed:**
  - Completely removed all green passive port hint pills (`.scene3d-port-tag` and `.scene3d-leader-tag`, such as `Rear I/O: ...`, `Видеовыходы GPU: ...`) across every 3D system unit zone including the rear panel.
- **Verified:**
  - All **168/168** Vitest unit tests and **11/11** Playwright Chrome E2E specs pass with zero console/page errors, visually verifying `4.0×` rear zoom, zero green hint pills, and razor-sharp `HDMI`/`DisplayPort` labels on both PC and monitor.

---

## [2026-12-14] — Зум колёсиком на задней панели, свободные кабели на верстаке, VGA на видеокартах, 24 сценария и чистая шапка / Rear-Panel Wheel Zoom, Loose Desk Cables, GPU VGA Port, 24 Fault Scenarios & Streamlined UI

### 🇷🇺 Русский
- **Добавлено:**
  - Плавное приближение колёсиком мыши (`1.0×–2.8×`) и панорамирование на 3D-системном блоке (особенно на задней панели `psu_io` с автоматическим скрытием вспомогательных меток вне экрана при глубоком приближении) и чёткие неблокирующие всплывающие подсказки при наведении на порты и кабели.
  - Отображение отключённых кабелей прямо на столе верстака рядом с системным блоком на задней панели (`psu_io`): сетевой кабель `220V IEC C13` (слева), видеокабель (слева), загрузочная `USB 3.0`-флешка, кабель `USB Клав.` (`KBD`) и кабель `USB Мышь` (`MOUSE`) (справа) — каждый кабель можно подключить прямым 3D-кликом, при этом общий обзор (`overview`) остаётся на 100% без спойлеров.
  - Физический 15-контактный синий порт `VGA` (с 3×5 отверстиями и шестигранными стойками) добавлен на все 24 дискретные видеокарты (`gpus.ts` и 3D-планка GPU), полностью совпадая с `VGA`-входом монитора.
  - Повышена детализация и чёткость шелкографии задней панели (`2048×4096` / `1024×2048` / `1024×512`) с индивидуальной подписью каждого порта (`VGA`, `HDMI`, `DP`, `DVI-D`, `USB 2.0 Клав.`, `USB 2.0 Мышь`, `USB 3.0 Флешка`, `LAN RJ-45`, `AUDIO 3.5mm` `OUT/MIC/IN`, `220V IEC C14`, `I / O`).
  - Расширен пул сценариев неисправностей с **17 до 24** (+`usb_keyboard_disconnected` с кодом AMI `98`, `usb_mouse_disconnected` с кодом AMI `99` и 2 короткими звуковыми сигналами POST, `sata_both_disconnected`, `psu_off_and_ac_unplugged`, `both_atx_and_eps_disconnected`, `gpu_unseated_and_no_power`, `monitor_vga_mismatch_on_gpu`) с защитой от немедленного повтора при запуске случайного сбоя.
  - Обновлены и пройдены тесты: **168/168** unit-тестов Vitest и **11/11** E2E-тестов Playwright в Chrome (полное покрытие всех 24 сценариев, зума колёсиком, клика по лежащему на столе кабелю 220В, пресетов в Верстаке и отсутствия убранных кнопок).
- **Изменено:**
  - Пресеты сборки (`Рабочий`, `Случайный`, `Пустой`) перенесены из верхней панели внутрь выдвижной панели «Верстак», туда же добавлены индивидуальные кнопки снятия модулей ОЗУ и накопителей.
  - Кнопка возврата `← Обзор 3D` перенесена непосредственно в левый верхний угол 3D-окна системного блока и выделена контрастным акцентом без пересечения с индикатором зума.
  - В шапке сделан акцент на кнопке «Случайный сбой» рядом со списком 24 сценариев и кнопкой «Подсказка».
- **Удалено:**
  - Полностью убраны трекер прогресса (`progress-btn`, `ProgressModal`), кнопка переключения звука в шапке (звук системного спикера всегда включён) и кнопка перезагрузки (`restart-btn`) из верхней панели.
  - Полностью убраны нижние подсказки и панель действий под системным блоком (`.overview-status-bar` и `CloseUpActionStrip`) — освобождённая высота отдана 3D-сцене.

### 🇬🇧 English
- **Added:**
  - Smooth mouse-wheel zoom (`1.0×–2.8×`) and drag-panning on the 3D system unit (with macro inspection on the rear panel `psu_io`, automatic fading of off-screen margin labels during deep zoom, and non-blocking hover tooltips on ports and cables).
  - Unplugged rear cables rendered visibly resting on the workbench surface beside the PC tower in `psu_io`: `220V IEC C13` power cord and video cable on the left, bootable `USB 3.0` flash drive, `KBD` USB keyboard cord, and `MOUSE` USB mouse cord on the right — every loose cable is directly clickable in 3D while keeping `overview` 100% spoiler-free.
  - Physical cobalt-blue 15-pin `VGA` port (with 3×5 pin holes and twin hex jackscrews) added across all 24 discrete GPUs (`gpus.ts` and the 3D GPU expansion bracket), matching the monitor's `VGA` input.
  - Upgraded rear-panel silkscreen resolution (`2048×4096` / `1024×2048` / `1024×512`) with crisp individual markings beside every port (`VGA`, `HDMI`, `DP`, `DVI-D`, `USB 2.0 Клав.`, `USB 2.0 Мышь`, `USB 3.0 Флешка`, `LAN RJ-45`, `AUDIO 3.5mm` `OUT/MIC/IN`, `220V IEC C14`, `I / O`).
  - Expanded fault scenarios from **17 to 24** (+`usb_keyboard_disconnected` with AMI POST code `98`, `usb_mouse_disconnected` with AMI POST code `99` and 2 short POST beeps, `sata_both_disconnected`, `psu_off_and_ac_unplugged`, `both_atx_and_eps_disconnected`, `gpu_unseated_and_no_power`, `monitor_vga_mismatch_on_gpu`), preventing immediate repeats on random scenario launch.
  - Expanded automated coverage to **168/168** Vitest unit tests and **11/11** Playwright Chrome E2E specs verifying all 24 scenarios, rear wheel-zoom, clicking loose desk cables, Workbench presets, and removal of deprecated controls.
- **Changed:**
  - Moved the 3 rig presets (`Рабочий`, `Случайный`, `Пустой`) from the TopBar inside the Workbench Drawer alongside individual remove buttons for installed RAM modules and storage drives.
  - Repositioned `← Обзор 3D` directly into the top-left corner of the 3D system unit stage with high-contrast styling clear of the zoom indicator.
  - Highlighted `Случайный сбой` prominently in the streamlined single-row TopBar beside the 24-scenario selector and `Подсказка`.
- **Removed:**
  - Completely removed the Progress Tracker (`progress-btn`, `ProgressModal`), TopBar sound toggle button (POST speaker audio is always enabled), and TopBar reboot button (`restart-btn`).
  - Completely removed all bottom hints and action strips beneath the 3D system unit (`.overview-status-bar` and `CloseUpActionStrip`), expanding the 3D viewport height cleanly.

---

## [2026-12-14] — Укрупнение задней панели 3D-монитора, реалистичные 3D-порты и очистка управления / Close-Up 3D Monitor Rear Zoom, Realistic 3D Ports & Streamlined Controls

### 🇷🇺 Русский
- **Изменено:**
  - Убраны ползунок «Угол» и кнопка «Вернуть к экрану ↺ / Повернуть к портам ↻» у 3D-монитора — теперь монитор плавно вращается исключительно курсором в любую сторону (включая перетаскивание по свободной области экрана и рамки).
  - Убрана кнопка «Сброс ракурса» у 3D-системного блока (`CaseScene3D`).
  - Полностью убраны непрозрачные плашки кнопок поверх портов задней панели 3D-монитора — все порты полностью открыты, подписаны чёткой шелкографией (`2048×1344`) прямо на корпусе и нажимаются напрямую по 3D-модели с подсветкой при наведении.
  - При развороте 3D-монитора к задней панели камера теперь плавно **приближается** к отсеку видеовходов и питания (вместо отдаления), делая каждый порт крупным и хорошо читаемым.
  - В 3D-системном блоке подписи портов вынесены на свободные поля с тонкими выносными линиями (SVG leader lines), чтобы ни одна плашка не закрывала разъёмы, пины, защёлки или кабели.
- **Добавлено:**
  - Повышена детализация 3D-портов и комплектующих: кобальтово-синий 15-контактный `VGA D-Sub` с 3×5 отверстиями и шестигранными стойками, трапециевидный металлический `HDMI` с глубоким слотом и золотой контактной планкой, асимметричный `DisplayPort` со скошенным углом, восьмиугольное гнездо `220V IEC C14` с вилкой `C13` и светящимся тумблером `I / O`, разъёмы `USB 2.0` / `USB 3.0` (синий), `RJ-45 Ethernet`, 3 цветных аудиоразъёма `3.5 мм`, сотовая решётка БП, сегментированные золотые контакты `DIMM` и `PCIe x16`, VRM-конденсаторы и дроссели, детализированный `M.2 NVMe` и металлические корпуса `2.5" SSD` / `3.5" HDD` с L-образными позолоченными контактами `SATA Data` (7-pin) и `SATA Power` (15-pin).
  - Обновлены и пройдены тесты: **167/167** unit-тестов Vitest и **10/10** E2E-тестов Playwright в Chrome с проверкой вращения монитора курсором, отсутствия убранных кнопок и кликов прямо по 3D-портам.

### 🇬🇧 English
- **Changed:**
  - Removed the `Угол` slider and `Вернуть к экрану ↺ / Повернуть к портам ↻` toggle button on the 3D monitor — rotation now works exclusively via smooth bidirectional cursor dragging anywhere across the monitor.
  - Removed the `Сброс ракурса` button from the 3D system unit (`CaseScene3D`).
  - Removed opaque floating pin cards from the 3D monitor rear viewport so every port is 100% unobstructed, labeled via sharp `2048×1344` silkscreen directly on the rear housing, and directly clickable on the 3D mesh with hover highlights.
  - Rotating the 3D monitor to the rear now smoothly **zooms IN** close to the rear I/O and AC power bay instead of pulling back, making every connector large and unmistakable.
  - Moved close-up 3D system-unit labels into open margins connected by crisp SVG leader lines so zero labels ever occlude physical ports, pins, latches, or cables.
- **Added:**
  - Upgraded 3D port and hardware realism across both monitor and PC tower: cobalt-blue 15-pin `VGA D-Sub` with 3×5 pin holes and hex jackscrews, beveled chrome `HDMI` with recessed dark cavity and gold contact tongue, notched `DisplayPort`, octagonal `220V IEC C14` inlet with sculpted `C13` plug and illuminated `I / O` rocker, metallic `USB 2.0` / blue `USB 3.0` ports + LED flash drive, `RJ-45 Ethernet`, color-coded `3.5mm` audio jacks, PSU honeycomb mesh, segmented gold `DIMM` and `PCIe x16` edge fingers, VRM chokes/capacitors, detailed `M.2 NVMe`, and brighter metallic `2.5" SSD` / `3.5" HDD` enclosures with L-keyed `7-pin SATA Data` and `15-pin SATA Power` gold blades.
  - Updated and passed **167/167** Vitest unit tests and **10/10** Playwright Chrome E2E specs verifying cursor-drag rotation, removal of deprecated buttons, and direct 3D port interactions.

---

## [2026-12-14] — 3D WebGL-монитор и маркировка портов без спойлеров / Three.js WebGL 3D Monitor & Spoiler-Free Port Labeling

### 🇷🇺 Русский
- **Добавлено:**
  - Полноценный 3D-монитор на Three.js WebGL (`Monitor3D`, `monitorBuilder`, `monitor3d.ts`), согласованный по освещению, материалам и верстаку с 3D-системным блоком: скульптурная рамка, крепление VESA 100×100, монолитная подставка с нулевым зазором, задний корпус с вентиляцией, объёмные 3D-порты `VGA`, `HDMI`, `DisplayPort`, `220V IEC C14`, подключённый/свободный кабель, наклонный тумблер `I / O` и резервный режим без WebGL без ошибок в консоли.
  - Единый реестр физической маркировки разъёмов и портов (`portLabels.ts`) с шелкографией на 3D-геометрии и неперекрывающимися подписями (`pcCaseBuilder`, `CaseScene3D`, `CloseUpActionStrip`, `Monitor3D`) для материнской платы (`ATX_PWR1 24-pin`, `CPU_PWR1 8-pin`, `CPU_FAN 4-pin`, распиновка `JFP1 / F_PANEL`: `PWR_SW`, `RESET_SW`, `PWR_LED`, `HDD_LED`, слоты `DIMM`, `PCIe x16`, `M.2`, физические 3D-порты `SATA`), задней панели Rear I/O (`VGA`, `HDMI`, `DP`, `USB` клавиатуры/мыши/флешки), видеокарты (`PCIe 6+2 pin`, видеовыходы), накопителей (`7-pin SATA Data`, `15-pin SATA Power`), блока питания (`220V IEC C14`, тумблер `I / O`) и 3D-монитора.
  - Расширенный набор проверок (152 unit-теста Vitest + 10 E2E-тестов Playwright в Chrome), подтверждающий рендер WebGL-монитора, отсутствие наложений подписей и корректную работу без WebGL.
- **Изменено:**
  - Плавный разворот 3D-монитора `0°–180°` и переключение ракурса «экран ↔ задняя панель» с сохранением живого интерактивного экрана во всех 9 режимах (POST, VGA BIOS, 4-вкладочный UEFI BIOS, Boot Menu, 5-шаговый установщик ОС/OOBE и рабочий стол ОС), а также прокручиваемого адаптивного макета на мобильных экранах (`390×844`).
  - Сохранены все 17 сценариев неисправностей, диагностическая POST-карта, сессионный трекер прогресса (сброс при перезагрузке), спокойная эстетика мастерской и строгое правило нулевых спойлеров на общем 3D-плане в режиме обучения.
- **Исправлено:**
  - Улучшен алгоритм разведения 3D-меток (`deoverlapHotspots` в `scene3dLayout.ts`) для плотных конфигураций с 4 SATA-накопителями на `1024×768` и `390×844`.
  - Добавлена предварительная проверка контекста WebGL в `CaseScene3D` и `Monitor3D`, исключающая ошибки консоли при отключённом WebGL.

### 🇬🇧 English
- **Added:**
  - Full Three.js WebGL 3D monitor (`Monitor3D`, `monitorBuilder`, `monitor3d.ts`) cohesive in lighting, materials, and workbench depth with the 3D system unit: sculpted bezel, VESA 100×100 mount, zero-gap desk stand, louvered rear housing, 3D `VGA`, `HDMI`, `DisplayPort`, and `220V IEC C14` sockets, seated/dangling video and AC cables, tilting `I / O` rocker switch, and non-WebGL fallback with zero console errors.
  - Unified physical port, header, and connector labeling (`portLabels.ts`, `pcCaseBuilder`, `CaseScene3D`, `CloseUpActionStrip`, `Monitor3D`) across Motherboard (`ATX_PWR1 24-pin`, `CPU_PWR1 8-pin`, `CPU_FAN 4-pin`, `JFP1 / F_PANEL` with `PWR_SW`/`RESET_SW`/`PWR_LED`/`HDD_LED`, `DIMM`, `PCIe x16`, `M.2`, and physical 3D `SATA` ports), Rear I/O (`VGA`, `HDMI`, `DP`, keyboard/mouse/bootable `USB`), GPU (`PCIe 6+2 pin`, video outputs), Storage (`7-pin SATA Data`, `15-pin SATA Power`), PSU (`220V IEC C14`, `I / O`), and 3D Monitor.
  - Expanded test coverage (152 Vitest unit tests + 10 Playwright Chrome E2E specs) verifying WebGL 3D monitor rendering, zero label overlaps, and WebGL-disabled fallback behavior.
- **Changed:**
  - `0°–180°` 3D monitor rotation and front/rear quick toggle synchronized with a live interactive display across all 9 screen phases (POST, VGA BIOS, 4-tab UEFI BIOS, Boot Menu, 5-step OS Installer/OOBE, and OS Desktop) and scrollable compact mobile layout (`390×844`).
  - Preserved all 17 fault scenarios, the diagnostic POST card, session-only progress tracker, calm workshop aesthetic, and strict zero-spoiler overview behavior in Training Mode.
- **Fixed:**
  - Improved the 3D label de-overlap solver (`deoverlapHotspots` in `scene3dLayout.ts`) to cleanly separate dense 4-SATA drive layouts on `1024×768` and `390×844`.
  - Added pre-probing of WebGL contexts in `CaseScene3D` and `Monitor3D` for zero console errors when WebGL is unavailable.

---

## [2026-12-14] — 3D-версия стенда, публикация на Vercel и перенос в GitHub / 3D Redesign, Vercel Production Deploy & Initial GitHub Publish

### 🇷🇺 Русский
- **Добавлено:**
  - Процедурный 3D-системный блок на Three.js (`CaseScene3D`, `pcCaseBuilder`, `scene3dLayout`) с плавным приближением камеры к узлам, прямыми 3D-кликами по кабелям/защёлкам и резервным режимом без WebGL.
  - Интерактивный 3D-монитор (`Monitor3D`) с живым экраном спереди и 3D-разворотом (`0°–180°`) к задним портам `VGA`/`HDMI`/`DisplayPort`, видеокабелю и сетевому разъёму `IEC C14` с тумблером `I / O`.
  - Выдвижная панель «Верстак и каталог комплектующих» (`WorkbenchDrawer`), скрытая за компактной кнопкой в шапке.
  - Диагностическая POST-карта (`PostCardWidget`) с 2-значным HEX-дисплеем AMI UEFI, светодиодами линий питания, последовательными `EZ Debug LED` и справочником кодов.
  - 17-я неисправность `gpu_unseated` (видеокарта не до конца вставлена в слот PCIe x16), аутентичный экран `VGA BIOS` при отключённом питании видеокарты и полное покрытие тестами (126 unit-тестов Vitest + 10 E2E-тестов Playwright).
  - Продакшн-деплой на Vercel (`https://pc-repair-simulator.vercel.app`) и первичная публикация проекта в приватный репозиторий GitHub.
- **Изменено:**
  - Полностью убраны вкладки быстрого перехода по зонам — переход к узлам системного блока выполняется только прямыми кликами по 3D-комплектующим, а на общем 3D-плане отображается только наличие узлов без спойлеров неисправностей.
  - Интерфейс упрощён до однострочной шапки и переведён в спокойный оригинальный стиль инженерного верстака.
  - В режиме «Тренировка» убраны все автоматические советы «Проверьте...» вне кнопки «Подсказка»; прогресс выполненных заданий переведён в память текущей сессии и автоматически сбрасывается при перезагрузке страницы.
- **Исправлено:**
  - Стабилизирована анимация кодов POST-карты, добавлено точное отслеживание загруженного диска ОС (`bootedDriveId`) и защита от извлечения USB-флешки во время установки ОС.
  - Устранены спойлеры на передней рамке монитора при `monitor_power_off`, скорректирован индикатор выключенного тумблера `O`, улучшено кадрирование 4 SATA-дисков и однострочное выравнивание списка сценариев.

### 🇬🇧 English
- **Added:**
  - Procedural Three.js 3D system unit (`CaseScene3D`, `pcCaseBuilder`, `scene3dLayout`) with smooth camera zoom-ins, direct bare-mesh 3D raycast clicking on cables/latches, and a non-WebGL fallback.
  - Interactive 3D monitor (`Monitor3D`) with live front POST/BIOS/OS output and `0°–180°` 3D rotation exposing rear `VGA`/`HDMI`/`DisplayPort` ports, active cable routing, and `IEC C14` power with an `I / O` rocker switch.
  - Collapsible `"Верстак"` workbench and hardware catalog drawer (`WorkbenchDrawer`) tucked behind a compact header button.
  - Diagnostic POST Card (`PostCardWidget`) with 2-digit AMI UEFI HEX display, power-rail LEDs, sequential `EZ Debug LED`, and reference table.
  - 17th fault scenario `gpu_unseated` (unseated GPU in PCIe x16), authentic `VGA BIOS` missing-PCIe-power screen, and expanded automated coverage (126 Vitest unit tests + 10 Playwright Chrome E2E specs).
  - Public Vercel production deployment (`https://pc-repair-simulator.vercel.app`) and initial publish to a private GitHub repository.
- **Changed:**
  - Removed all quick-jump zone tabs so PC components are accessed exclusively via direct clicks inside the 3D case; the 3D overview shows installed component presence only with zero cable/seating/latch spoilers.
  - Simplified the interface into a sleek single-row header and calm original technical workshop aesthetic.
  - Removed all unsolicited coaching text outside the Hint modal in Training Mode and switched the Progress Tracker to session-only memory so progress resets cleanly on every page reload.
- **Fixed:**
  - Stabilized POST-card animation dependencies, added accurate `bootedDriveId` tracking (including `F12 Boot Menu` overrides), and blocked mid-installation USB flash drive removal.
  - Eliminated front monitor bezel spoilers during `monitor_power_off`, fixed OFF rocker styling (`O`), improved 4-SATA drive bay framing, and fixed TopBar scenario `<select>` single-line truncation.
