# История изменений / Changelog

Все заметные изменения проекта фиксируются в этом файле.
All notable changes to this project are documented in this file.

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
