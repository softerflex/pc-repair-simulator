# Симулятор сборки и ремонта ПК / PC Repair Simulator (3D)

[🇷🇺 Русский](#-русский) | [🇬🇧 English](#-english)

**Онлайн-демо / Live Demo:** https://pc-repair-simulator.vercel.app

---

## 🇷🇺 Русский

### О проекте
Браузерный интерактивный 3D-симулятор для колледжей и подготовки к демонстрационному экзамену по сборке, аппаратной диагностике, ремонту персональных компьютеров, настройке UEFI BIOS и первичной установке операционной системы. Не требует регистрации и аккаунтов — прогресс выполненных заданий ведётся в рамках текущей сессии и автоматически сбрасывается при перезагрузке страницы.

### Возможности
- **Интерактивный 3D-системный блок (Three.js)** — прямой клик по комплектующим внутри корпуса без вкладок быстрого перехода. На общем 3D-обзоре видно только наличие комплектующих (без спойлеров отключённых кабелей, перекосов и защёлок); при клике по узлу камера плавно приближается к реальным 3D-проводам, разъёмам, золотым контактам и фиксаторам (`DIMM`, `PCIe x16`, `PCIe 6+2 pin`, 7-pin `SATA Data` и 15-pin `SATA Power`, `ATX 24-pin`, `CPU_PWR 8-pin`, 9-pin `F_PANEL / POWER SW`, `CPU_FAN`, розетка `IEC C14` и тумблер БП `I / O`). Предусмотрен автоматический fallback без WebGL.
- **Интерактивный 3D-монитор** — живой вывод POST, `VGA BIOS`, 4-вкладочного `UEFI BIOS`, `F12 Boot Menu`, 5-шагового установщика ОС с OOBE и рабочего стола спереди; разворот в 3D (`0°–180°` мышью, ползунком или кнопкой) открывает заднюю панель с физическими портами `VGA`/`HDMI`/`DisplayPort`, активным видеокабелем и питанием `IEC C14` с тумблером `I / O`.
- **Выдвижной верстак и каталог комплектующих** — скрыт за кнопкой «Верстак» в шапке и не перегружает главный экран. Содержит **30 CPU** (9 сокетов: `LGA1155`, `LGA1150`, `LGA1151-v1`, `LGA1151-v2`, `LGA1200`, `LGA1700`, `AM3+`, `AM4`, `AM5`), **24 GPU**, **27 материнских плат**, ОЗУ (`DDR3`/`DDR4`/`DDR5`), накопители (`M.2 NVMe`, `2.5" SATA SSD`, `3.5" SATA HDD`), БП (`400W–850W`), кулеры и периферию со строгой матрицей совместимости.
- **Диагностическая POST-карта и честный режим «Тренировка»** — двухзначный 7-сегментный HEX-дисплей (`--`, `00`, `55`, `d6`, `F2`, `A2`, `A9`, `Ab`, `AA`, `A0`), светодиоды линий питания (`3V3SB`, `+12V`, `+5V`, `+3.3V`, `CLK`, `RST`), последовательные `EZ Debug LED`, спикер POST (Web Audio) и справочник кодов AMI UEFI. В режиме «Тренировка» отключены все спойлеры и автоматические советы «Проверьте...» вне кнопки **«Подсказка»**, выводятся только реальные симптомы и аутентичные экранные ошибки `VGA BIOS` / `BIOS` / `BOOT FAILURE`.
- **17 случайных сценариев неисправностей**, окно **«Подсказка»** (симптом, причина, шаги и теория для демоэкзамена) и **«Журнал подготовки»** (`0/17`, сбрасывается при перезагрузке страницы).
- **Полный 5-шаговый установщик ОС с OOBE** (`Учебная ОС Pro (Windows 11)` и `Альт Линукс Рабочая станция`), таблица разделов GPT, настройка имени узла, пользователя и сети (`DHCP` / статический IPv4).

### Технологии
- React 19, TypeScript (strict), Vite 6
- Three.js (процедурная 3D-сцена системного блока) + CSS 3D (интерактивный 3D-монитор)
- Vitest (126 модульных и фаззинг-тестов) + Playwright (10 сквозных браузерных тестов в Chrome)
- Хостинг: Vercel

### Запуск проекта
1. Клонируйте репозиторий.
2. Установите зависимости: `npm install`
3. Запустите локальный сервер разработки: `npm run dev` (откроется `http://127.0.0.1:5173`).
4. Для проверки типов, тестов и сборки выполните: `npm run check` и `npm run test:e2e`.

### Структура проекта
- `src/types/` — доменные типы комплектующих и состояния стенда
- `src/data/` — каталог комплектующих (30 CPU, 24 GPU, 27 плат и др.) и генератор случайных совместимых сборок
- `src/engine/` — чистое ядро симуляции: совместимость, POST и POST-карта, UEFI BIOS, установщик ОС/OOBE, 17 неисправностей и редьюсер
- `src/components/SystemUnit3D/` — Three.js 3D-системный блок, построитель геометрии и панель действий
- `src/components/` — `Monitor3D`, `MonitorScreen`, `BiosScreen`, `OsInstallerScreen`, `PostCardWidget`, `WorkbenchDrawer`, `TopBar`, `HintModal`, `ProgressModal`
- `src/utils/` — Web Audio спикер, помощники 3D-монитора/корпуса и сессионный трекер прогресса
- `tests/` — модульные тесты Vitest и E2E-тесты Playwright
- `docs/PLAN.md` — подробная архитектура и спецификация
- `CHANGELOG.md` — история изменений и отчётность

---

## 🇬🇧 English

### Overview
An interactive browser-based 3D PC assembly, hardware diagnostics, repair, UEFI BIOS configuration, and OS installation simulator built for vocational colleges and demo exam preparation. Works without accounts—training progress is tracked per session and automatically resets on every page reload.

### Features
- **Interactive 3D System Unit (Three.js)** — direct click navigation inside the 3D PC case with all quick-jump zone tabs removed. The overview displays installed component presence only (zero cable, seating, latch, or switch spoilers); clicking a component smoothly transitions the 3D camera into a realistic close-up showing wires, gold pins, latches, and plugs (`DIMM`, `PCIe x16`, `PCIe 6+2 pin`, separate 7-pin `SATA Data` & 15-pin `SATA Power`, `ATX 24-pin`, `CPU_PWR 8-pin`, 9-pin `F_PANEL / POWER SW`, `CPU_FAN`, `IEC C14`, and PSU `I / O` rocker). Includes a graceful non-WebGL fallback.
- **Interactive 3D Monitor** — live POST, `VGA BIOS`, 4-tab `UEFI BIOS`, `F12 Boot Menu`, 5-step OS Installer with OOBE, and OS desktop on the front; rotating in 3D (`0°–180°` via drag, slider, or button) exposes the realistic rear panel (`VESA 100×100`) with clickable `VGA`/`HDMI`/`DisplayPort` inputs, active cable routing, and `IEC C14` AC power + `I / O` rocker switch.
- **Collapsible Workbench & Hardware Catalog** — tucked behind a compact `"Верстак"` button so the primary workspace stays uncluttered. Features **30 CPUs** across 9 sockets, **24 GPUs**, **27 Motherboards**, DDR3/DDR4/DDR5 RAM, M.2 NVMe & SATA drives, PSUs (`400W–850W`), coolers, and peripherals with strict compatibility validation.
- **Diagnostic POST Card & Spoiler-Free Training Mode** — 2-digit HEX display (`--`, `00`, `55`, `d6`, `F2`, `A2`, `A9`, `Ab`, `AA`, `A0`), power-rail LEDs (`3V3SB`, `+12V`, `+5V`, `+3.3V`, `CLK`, `RST`), sequential `EZ Debug LED`, Web Audio POST speaker, and AMI UEFI reference table. Training Mode suppresses all unsolicited troubleshooting advice outside the **Hint** modal, displaying only physical symptoms and authentic firmware/bootloader errors (`VGA BIOS`, `BIOS POST`, `BOOT FAILURE`).
- **17 randomized fault scenarios**, structured **Hint + Exam Theory** modal, and session-only **Progress Tracker** (`0/17`, resets on reload).
- **Full 5-Step OS Installer with OOBE** (`Windows 11 Edu` / `Alt Linux Workstation`) including GPT partition preview, hostname, username, and DHCP / Static IPv4 setup.

### Tech Stack
- React 19, TypeScript (strict), Vite 6
- Three.js (procedural 3D PC case) + CSS 3D (rotatable 3D monitor)
- Vitest (126 unit & fuzz tests) + Playwright (10 Chrome E2E specs)
- Hosting: Vercel

### Getting Started
1. Clone the repository.
2. Install dependencies: `npm install`
3. Start the dev server: `npm run dev` (`http://127.0.0.1:5173`).
4. Run full checks: `npm run check` (`typecheck && test && build`) and `npm run test:e2e`.

### Project Structure
- `src/types/` — hardware and rig state TypeScript contracts
- `src/data/` — real-world parts catalog and randomized compatible build generator
- `src/engine/` — pure simulation core (compatibility, POST & POST-card, BIOS, OS/OOBE, 17 faults, reducer)
- `src/components/SystemUnit3D/` — Three.js 3D case scene, geometry builder, and close-up controls
- `src/components/` — `Monitor3D`, `MonitorScreen`, `BiosScreen`, `OsInstallerScreen`, `PostCardWidget`, `WorkbenchDrawer`, `TopBar`, `HintModal`, `ProgressModal`
- `src/utils/` — Web Audio POST speaker, 3D helpers, and session-only progress tracker
- `tests/` — Vitest unit tests and Playwright E2E suite
- `docs/PLAN.md` — architecture and specification
- `CHANGELOG.md` — change history and reporting
