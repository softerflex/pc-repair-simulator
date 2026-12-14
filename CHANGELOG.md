# История изменений / Changelog

Все заметные изменения проекта фиксируются в этом файле.
All notable changes to this project are documented in this file.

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
