# История изменений / Changelog

Все заметные изменения проекта фиксируются в этом файле.
All notable changes to this project are documented in this file.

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
