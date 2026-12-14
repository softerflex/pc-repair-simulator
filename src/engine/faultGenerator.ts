import {
  createRandomWorkingRigState,
  getGpuById,
  getMotherboardById,
  getPsuById,
  getStorageById,
  type RandomRigOptions,
} from '../data';
import type { MonitorInput, ZoomZoneId } from '../types/hardware';
import type { FaultId, HintInfo, PostResult, RigState } from '../types/rig';
import { getRequiredGpuPcieConnectors } from './compatibility';
import { evaluateBootTarget } from './osEngine';
import {
  evaluatePost,
  evaluateVideoSignal,
  getDetectedDriveIds,
} from './postEngine';

export interface FaultCatalogEntry {
  id: FaultId;
  titleRu: string;
  descriptionRu: string;
  symptomRu: string;
  causeRu: string;
  actionRu: string;
  stepsRu: string[];
  theoryRu: string;
  targetZone: ZoomZoneId;
}

export const ALL_FAULT_IDS: readonly FaultId[] = [
  'sata_no_power',
  'sata_no_data',
  'sata_both_disconnected',
  'monitor_on_mobo_with_dgpu',
  'psu_switch_off',
  'ac_cord_unplugged',
  'psu_off_and_ac_unplugged',
  'missing_atx_24pin',
  'missing_cpu_power',
  'both_atx_and_eps_disconnected',
  'missing_gpu_power',
  'gpu_unseated',
  'gpu_unseated_and_no_power',
  'ram_unseated',
  'missing_fpanel_power_sw',
  'cpu_fan_disconnected',
  'usb_keyboard_disconnected',
  'usb_mouse_disconnected',
  'wrong_boot_order',
  'monitor_wrong_input',
  'monitor_off_and_wrong_input',
  'monitor_power_off',
  'monitor_cable_disconnected',
  'no_os_installed',
] as const;

export const FAULT_CATALOG: Record<FaultId, FaultCatalogEntry> = {
  sata_no_power: {
    id: 'sata_no_power',
    titleRu: 'SATA-накопитель без питания',
    descriptionRu:
      'К SATA SSD подключён только кабель данных SATA Data, питание SATA Power отключено.',
    symptomRu:
      'ПК проходит POST, но в BIOS накопитель отображается как [Не обнаружен], и загрузка завершается ошибкой.',
    causeRu:
      'К накопителю SATA подключён только узкий 7-контактный кабель данных SATA Data, а широкий 15-контактный кабель питания SATA Power от БП отключён.',
    actionRu:
      'Выключите ПК, перейдите в зону «Накопители», подключите кабель SATA Power к диску и снова запустите систему.',
    stepsRu: [
      'Выключите системный блок (замена и коммутация внутренних кабелей выполняется только при выключенном ПК).',
      'Откройте зону «Накопители» и осмотрите оба разъёма на системном SATA-диске.',
      'Подключите широкий 15-pin кабель питания SATA Power от блока питания.',
      'Включите ПК и проверьте загрузку рабочего стола ОС.',
    ],
    theoryRu:
      'В отличие от M.2 NVMe, которые получают питание и данные через единый слот на плате, 2.5" SATA SSD и 3.5" SATA HDD требуют два раздельных подключения: 7-pin сигнальный шлейф SATA Data к материнской плате и 15-pin кабель SATA Power (+3.3В/+5В/+12В) от блока питания. Без питания контроллер накопителя не отвечает, и UEFI BIOS отображает порт как пустой.',
    targetZone: 'storage',
  },
  sata_no_data: {
    id: 'sata_no_data',
    titleRu: 'Отключён кабель данных SATA Data',
    descriptionRu:
      'К SATA-накопителю подключено питание SATA Power, но сигнальный шлейф SATA Data отключён.',
    symptomRu:
      'ПК проходит POST, но системный накопитель не определяется в UEFI BIOS, и возникает ошибка загрузки Boot Failure.',
    causeRu:
      'На накопитель подаётся питание SATA Power, но отсутствует сигнальный кабель SATA Data, соединяющий диск с портом материнской платы.',
    actionRu:
      'Выключите ПК, откройте зону «Накопители», подключите 7-pin кабель SATA Data к системному диску и перезапустите ПК.',
    stepsRu: [
      'Выключите питание системного блока перед работой внутри корпуса.',
      'Перейдите в зону «Накопители» и проверьте подключение 7-pin и 15-pin разъёмов на диске.',
      'Подключите кабель передачи данных SATA Data к накопителю.',
      'Включите ПК и убедитесь, что ОС загружается.',
    ],
    theoryRu:
      'Узкий 7-контактный кабель SATA Data содержит дифференциальные пары TX/RX для обмена данными между контроллером диска и чипсетом материнской платы. Даже если шпиндель HDD крутится или SSD получает питание от БП, без линии данных UEFI BIOS не сможет обнаружить накопитель.',
    targetZone: 'storage',
  },
  sata_both_disconnected: {
    id: 'sata_both_disconnected',
    titleRu: 'SATA-накопитель полностью отключён (Data + Power)',
    descriptionRu:
      'От системного SATA-накопителя отключены оба кабеля: 7-pin SATA Data и 15-pin SATA Power.',
    symptomRu:
      'ПК проходит POST (код A2), но системный накопитель отсутствует в UEFI BIOS ([Не обнаружен]), и загрузка завершается ошибкой Boot Failure.',
    causeRu:
      'К системному SATA-накопителю не подключены одновременно сигнальный шлейф SATA Data (7-pin) и кабель питания SATA Power (15-pin).',
    actionRu:
      'Выключите ПК, откройте зону «Накопители», подключите оба разъёма — SATA Data и SATA Power — к системному диску и включите ПК.',
    stepsRu: [
      'Выключите системный блок перед коммутацией внутренних кабелей.',
      'Перейдите в зону «Накопители» и осмотрите оба разъёма на системном SATA-диске.',
      'Подключите 7-pin кабель данных SATA Data и широкий 15-pin кабель питания SATA Power.',
      'Включите ПК и убедитесь, что диск определился и ОС загрузилась.',
    ],
    theoryRu:
      'После замены корпуса или профилактики часто забывают подключить оба шлейфа к 2.5" SATA SSD или 3.5" HDD. Для работы SATA-диска обязательны оба подключения: сигнальная линия SATA Data к чипсету платы и питание SATA Power от БП.',
    targetZone: 'storage',
  },
  monitor_on_mobo_with_dgpu: {
    id: 'monitor_on_mobo_with_dgpu',
    titleRu: 'Монитор подключён к плате при дискретной GPU',
    descriptionRu:
      'При установленной дискретной видеокарте видеокабель подключён к материнской плате.',
    symptomRu:
      'Вентиляторы крутятся, POST проходит без ошибок EZ Debug (1 короткий сигнал), но на мониторе «Нет сигнала».',
    causeRu:
      'При установке дискретной видеокарты в слот PCIe x16 активны её видеовыходы, а разъёмы на задней панели материнской платы (Rear I/O) не выводят сигнал (или у процессора вовсе нет iGPU).',
    actionRu:
      'Перейдите в зону «БП и периферия» и переставьте видеокабель монитора с материнской платы на видеокарту.',
    stepsRu: [
      'Откройте зону «БП и периферия» (внешний видеокабель можно переключать без выключения ПК).',
      'Обратите внимание на маршрут видеокабеля: он подключён к разъёму материнской платы вместо видеокарты.',
      'Выберите в поле «Куда подключён кабель на ПК» пункт «Видеокарта» и убедитесь в совпадении порта с входом монитора.',
      'Дождитесь появления изображения и завершите загрузку ОС.',
    ],
    theoryRu:
      'Типичная ошибка на демоэкзамене после сборки ПК: при наличии дискретной видеокарты BIOS по умолчанию переводит первичный графический адаптер (PEG) на слот PCIe x16 и отключает встроенную графику iGPU (а у процессоров Intel F-серии и большинства AMD Ryzen встроенного видеоядра нет вообще).',
    targetZone: 'psu_io',
  },
  psu_switch_off: {
    id: 'psu_switch_off',
    titleRu: 'Выключен тумблер блока питания',
    descriptionRu:
      'Тумблер питания на задней стенке БП переведён в положение «O» (выкл.).',
    symptomRu:
      'ПК не реагирует на кнопку включения, вентиляторы не крутятся, светодиод дежурного питания 5VSB на материнской плате не горит.',
    causeRu:
      'Клавиша сетевого выключателя на задней панели блока питания находится в положении «O» (разомкнута).',
    actionRu:
      'Перейдите в зону «БП и периферия», переведите тумблер БП в положение «I» (вкл.) и нажмите «Включить ПК».',
    stepsRu: [
      'Откройте зону «БП и периферия» и осмотрите заднюю панель блока питания.',
      'Убедитесь, что сетевой кабель 220В вставлен, а тумблер питания переведён в положение «O».',
      'Переведите тумблер БП в положение «I» (вкл.) — на плате появится дежурное питание 5VSB.',
      'Нажмите «Включить ПК» и загрузите ОС.',
    ],
    theoryRu:
      'Сетевой выключатель «I / O» на задней стенке ATX-блока питания физически разрывает входную цепь 220В переменного тока до первичного выпрямителя. В положении «O» отсутствует даже дежурная линия +5VSB, поэтому кнопка питания корпуса не может подать сигнал запуска на плату.',
    targetZone: 'psu_io',
  },
  ac_cord_unplugged: {
    id: 'ac_cord_unplugged',
    titleRu: 'Отключён сетевой кабель 220В',
    descriptionRu:
      'Сетевой шнур питания (IEC C13/C14) не подключён к блоку питания, хотя тумблер БП включён.',
    symptomRu:
      'ПК полностью обесточен, индикатор 5VSB на плате не горит, при нажатии на кнопку питания ничего не происходит.',
    causeRu:
      'Отсутствует входное сетевое питание 220В: кабель питания не подключён к разъёму на задней панели БП.',
    actionRu:
      'Перейдите в зону «БП и периферия», подключите сетевой кабель 220В и включите ПК.',
    stepsRu: [
      'Перейдите в зону «БП и периферия» для осмотра задней панели системного блока.',
      'Проверьте вход IEC 220В на блоке питания — кабель питания отсутствует.',
      'Подключите сетевой кабель 220В (проверьте также, что тумблер в положении «I»).',
      'Нажмите «Включить» и подтвердите загрузку ОС.',
    ],
    theoryRu:
      'Диагностика неисправности «ПК не включается» всегда начинается с первичной цепи питания: розетка -> сетевой шнур IEC C13 -> тумблер БП -> индикатор дежурного питания +5VSB на плате. Отсутствие свечения светодиода 5VSB сразу указывает на обрыв до материнской платы.',
    targetZone: 'psu_io',
  },
  psu_off_and_ac_unplugged: {
    id: 'psu_off_and_ac_unplugged',
    titleRu: 'БП обесточен: шнур 220В и тумблер «O»',
    descriptionRu:
      'Сетевой кабель 220В отключён от разъёма IEC C14, а тумблер БП переведён в положение «O» (выкл.).',
    symptomRu:
      'ПК не реагирует на кнопку включения, светодиод дежурного питания 3V3SB / 5VSB не горит даже после подключения одного только кабеля 220В.',
    causeRu:
      'Двойной разрыв первичной цепи 220В: не подключён сетевой кабель питания IEC C13 и выключен сетевой тумблер БП («O»).',
    actionRu:
      'Откройте зону «БП и периферия», подключите сетевой кабель 220В к разъёму IEC C14, переведите тумблер БП в положение «I» и включите ПК.',
    stepsRu: [
      'Откройте зону «БП и периферия» для осмотра задней панели блока питания.',
      'Подключите лежащий рядом сетевой кабель 220В в разъём IEC C14.',
      'Переведите тумблер БП из положения «O» в положение «I» — появится дежурное питание 3V3SB.',
      'Включите ПК и загрузите рабочий стол ОС.',
    ],
    theoryRu:
      'При вводе нового стенда в эксплуатацию оба элемента первичной цепи питания могут быть разомкнуты одновременно. После подключения шнура 220В обязательно проверяйте положение клавиши «I / O» на БП и индикатор 3V3SB на POST-карте.',
    targetZone: 'psu_io',
  },
  missing_atx_24pin: {
    id: 'missing_atx_24pin',
    titleRu: 'Отключён основной разъём ATX 24-pin',
    descriptionRu:
      '24-контактный кабель питания материнской платы отключён от разъёма ATX_PWR.',
    symptomRu:
      'Кабель 220В подключён и тумблер БП включён («I»), но индикатор 5VSB на плате не горит и ПК не запускается.',
    causeRu:
      'Отключена основная 24-контактная колодка питания ATX 24-pin, подающая дежурные +5VSB и основные линии питания на системную плату.',
    actionRu:
      'Откройте зону «Питание / F_PANEL», подключите разъём ATX 24-pin и включите ПК.',
    stepsRu: [
      'Если на задней стенке БП 220В и тумблер «I» в норме, но светодиод 5VSB на плате не горит, проверьте внутренние кабели питания.',
      'Перейдите в зону «Питание / F_PANEL».',
      'Подключите основной разъём питания платы ATX 24-pin.',
      'Убедитесь, что появилось дежурное питание 5VSB, включите ПК и загрузите ОС.',
    ],
    theoryRu:
      'Разъём ATX 24-pin — главная магистраль между БП и материнской платой. Именно по 9-му контакту (фиолетовый провод) поступает дежурное напряжение +5VSB, а по 16-му (зелёный провод PS_ON#) плата подаёт команду блоку питания на полноценный запуск всех линий (+12В, +5В, +3.3В).',
    targetZone: 'power_panel',
  },
  missing_cpu_power: {
    id: 'missing_cpu_power',
    titleRu: 'Отключено питание процессора (CPU_PWR)',
    descriptionRu:
      'Кабель 4+4 pin EPS не подключён к разъёму CPU_PWR на материнской плате.',
    symptomRu:
      'Вентиляторы запускаются, горит индикатор EZ Debug CPU, спикер молчит, изображения на мониторе нет.',
    causeRu:
      'Отсутствует дополнительное питание 12В цепей VRM процессора (разъём 4+4 pin EPS CPU_PWR).',
    actionRu:
      'Выключите ПК, откройте зону «Питание / F_PANEL», подключите кабель CPU_PWR (4+4 pin EPS) и перезапустите ПК.',
    stepsRu: [
      'Выключите системный блок (нельзя подключать внутренние кабели под напряжением).',
      'Перейдите в зону «Питание / F_PANEL».',
      'Подключите разъём питания процессора CPU_PWR (4+4 pin EPS).',
      'Включите ПК, проверьте погасание LED CPU и загрузите ОС.',
    ],
    theoryRu:
      'Современные процессоры потребляют 65–250 Вт и питаются через многофазный преобразователь VRM на материнской плате от отдельной линии +12В разъёма EPS 4+4 pin (CPU_PWR). Без него плата получает 24-pin и раскручивает вентиляторы, но процессор не стартует — POST останавливается на первом шаге (горит LED CPU).',
    targetZone: 'power_panel',
  },
  both_atx_and_eps_disconnected: {
    id: 'both_atx_and_eps_disconnected',
    titleRu: 'Отключены ATX 24-pin и CPU_PWR 8-pin',
    descriptionRu:
      'От материнской платы отключены одновременно основная колодка ATX 24-pin и питание процессора CPU_PWR (4+4 pin EPS).',
    symptomRu:
      'При исправном 220В и тумблере БП «I» дежурное питание 3V3SB не горит; после подключения 24-pin плата стартует, но останавливается на коде 00 с горящим LED CPU.',
    causeRu:
      'Оба силовых кабеля питания материнской платы отключены: ATX 24-pin (дежурное 5VSB и основные шины) и CPU_PWR 8-pin EPS (+12В для VRM процессора).',
    actionRu:
      'Выключите ПК, откройте зону «Питание / F_PANEL», подключите оба кабеля — ATX 24-pin и CPU_PWR (4+4 pin EPS) — затем включите ПК.',
    stepsRu: [
      'Убедитесь, что системный блок выключен, прежде чем работать внутри корпуса.',
      'Перейдите в зону «Питание / F_PANEL».',
      'Подключите основную 24-контактную колодку ATX_PWR1 и 8-контактный кабель CPU_PWR1 (4+4 EPS).',
      'Включите ПК, убедитесь в прохождении POST и загрузите ОС.',
    ],
    theoryRu:
      'Для полноценного запуска материнской платы требуются обе силовые магистрали от БП: ATX 24-pin отвечает за дежурное питание +5VSB, команду PS_ON# и чипсет, а отдельный EPS 4+4 pin питает фазы VRM процессора. Пошаговая диагностика по 3V3SB и коду POST 00 позволяет выявить оба обрыва.',
    targetZone: 'power_panel',
  },
  missing_gpu_power: {
    id: 'missing_gpu_power',
    titleRu: 'Отключено питание видеокарты (PCIe 6+2 pin)',
    descriptionRu:
      'К дискретной видеокарте не подключён кабель дополнительного питания PCIe.',
    symptomRu:
      'ПК стартует, вентиляторы крутятся, горит индикатор EZ Debug VGA (код POST d6), спикер выдаёт 1 длинный + 3 коротких сигнала, а на экране появляется сообщение VBIOS о подключении кабеля питания PCIe видеокарты.',
    causeRu:
      'К установленной дискретной видеокарте (TDP > 75 Вт) не подключён кабель дополнительного питания PCIe 6+2/8-pin от блока питания.',
    actionRu:
      'Выключите ПК, перейдите в зону «Видеокарта», подключите кабель питания PCIe 6+2/8-pin и запустите систему.',
    stepsRu: [
      'Выключите питание ПК перед работой внутри корпуса.',
      'Перейдите в зону «Видеокарта» и осмотрите разъём питания на правом торце видеокарты.',
      'Подключите кабель дополнительного питания PCIe (6+2/8-pin).',
      'Включите ПК, проверьте прохождение POST и загрузите ОС.',
    ],
    theoryRu:
      'Слот PCIe x16 по стандарту способен подать на видеокарту не более 75 Вт мощности. Все видеокарты с более высоким энергопотреблением оснащаются разъёмами 6-pin (+75 Вт) или 8-pin (+150 Вт). Если кабель не подключён, контроллер питания карты блокирует инициализацию графики — плата фиксирует ошибку VGA.',
    targetZone: 'gpu_pcie',
  },
  gpu_unseated: {
    id: 'gpu_unseated',
    titleRu: 'Видеокарта не до конца вставлена в слот PCIe',
    descriptionRu:
      'Дискретная видеокарта установлена с перекосом и не защёлкнута фиксатором слота PCIe x16.',
    symptomRu:
      'Вентиляторы корпуса запускаются, POST-карта останавливается на коде d6 (LED VGA), спикер подаёт 1 длинный + 3 коротких сигнала, изображения нет.',
    causeRu:
      'Видеокарта не до конца вставлена в слот PCIe x16 — край золотых контактов не входит в слот, а защёлка слота открыта.',
    actionRu:
      'Выключите ПК, перейдите в зону «Видеокарта», нажмите на приподнятую видеокарту (или защёлку слота PCIe x16), чтобы вставить её до щелчка, и перезапустите ПК.',
    stepsRu: [
      'Выключите питание системного блока перед работой с комплектующими.',
      'Перейдите в зону «Видеокарта» и осмотрите посадку видеокарты в слоте PCIe x16.',
      'Дожмите видеокарту в слот до щелчка фиксатора (клик прямо по карте или по защёлке).',
      'Включите ПК, убедитесь, что код d6 исчез, POST пройден (A2) и ОС загружается.',
    ],
    theoryRu:
      'Неполная посадка видеокарты в слот PCIe x16 часто возникает при перекосе монтажной планки корпуса или слабом нажатии при сборке. Из-за отсутствия контакта по линиям PCIe инициализация видеоадаптера не происходит — POST-карта фиксирует код d6 (No Console Output Devices).',
    targetZone: 'gpu_pcie',
  },
  gpu_unseated_and_no_power: {
    id: 'gpu_unseated_and_no_power',
    titleRu: 'Видеокарта не защёлкнута и без питания PCIe',
    descriptionRu:
      'Дискретная видеокарта не до конца вставлена в слот PCIe x16, а кабель доп. питания PCIe 6+2 pin отключён.',
    symptomRu:
      'Вентиляторы крутятся, горит LED VGA (код POST d6, 1 длинный + 3 коротких сигнала), нет изображения; после фиксации карты VBIOS сообщает об отсутствии питания PCIe.',
    causeRu:
      'Двойная ошибка монтажа видеокарты: перекос в слоте PCIe x16 (защёлка открыта) и отключённый кабель дополнительного питания PCIe 6+2 pin от БП.',
    actionRu:
      'Выключите ПК, перейдите в зону «Видеокарта», дожмите карту в слот PCIe x16 до щелчка и подключите кабель PCIe 6+2 pin, затем включите ПК.',
    stepsRu: [
      'Выключите питание системного блока перед работой внутри корпуса.',
      'Откройте зону «Видеокарта» и осмотрите посадку в слоте PCIe x16 и разъём питания на торце карты.',
      'Зафиксируйте видеокарту в слоте PCIe x16 до щелчка защёлки.',
      'Подключите кабель дополнительного питания PCIe 6+2 pin.',
      'Включите ПК, проверьте прохождение POST (код A2) и загрузите ОС.',
    ],
    theoryRu:
      'На демоэкзамене после монтажа видеокарты необходимо контролировать два условия: полную посадку контактной группы в слоте PCIe x16 с закрытием фиксатора и подключение всех разъёмов дополнительного питания PCIe 6+2 pin для карт с TDP выше 75 Вт.',
    targetZone: 'gpu_pcie',
  },
  ram_unseated: {
    id: 'ram_unseated',
    titleRu: 'Модуль ОЗУ не защёлкнут до конца',
    descriptionRu:
      'Один из модулей оперативной памяти неплотно вставлен в слот DIMM.',
    symptomRu:
      'Вентиляторы запускаются, горит индикатор EZ Debug DRAM, спикер издаёт 3 длинных сигнала, изображения нет.',
    causeRu:
      'Модуль оперативной памяти вставлен с перекосом и не зафиксирован боковыми защёлками слота DIMM — отсутствует надёжный контакт.',
    actionRu:
      'Выключите ПК, перейдите в зону «CPU и ОЗУ», защёлкните ослабленный модуль ОЗУ до щелчка и включите ПК.',
    stepsRu: [
      'Выключите системный блок перед обслуживанием модулей памяти.',
      'Перейдите в зону «CPU и ОЗУ» и осмотрите фиксаторы (защёлки) слотов DIMM на схеме.',
      'Найдите модуль с открытыми защёлками и нажмите «Защёлкнуть».',
      'Включите ПК, убедитесь в прохождении POST и загрузите ОС.',
    ],
    theoryRu:
      'Неплотная посадка планки ОЗУ — одна из самых частых причин отсутствия изображения после сборки или транспортировки ПК. При нарушении контакта на шине памяти контроллер памяти CPU не завершает тренировку ОЗУ, POST останавливается на этапе DRAM и подаёт серию длинных звуковых сигналов.',
    targetZone: 'cpu_ram',
  },
  missing_fpanel_power_sw: {
    id: 'missing_fpanel_power_sw',
    titleRu: 'Отключён кабель кнопки питания (PWR_SW)',
    descriptionRu:
      'Разъём PWR_SW передней панели корпуса отключён от колодки F_PANEL.',
    symptomRu:
      'Индикатор дежурного питания 5VSB на материнской плате горит (цепь 220В и 24-pin исправны), но кнопка «Включить ПК» не даёт никакой реакции.',
    causeRu:
      'Двухконтактный провод кнопки включения корпуса (PWR_SW) не подключён к контактам 6–8 колодки передней панели F_PANEL.',
    actionRu:
      'Перейдите в зону «Питание / F_PANEL», подключите кабель PWR_SW и нажмите «Включить ПК».',
    stepsRu: [
      'Обратите внимание, что светодиод 5VSB на материнской плате горит — значит БП и ATX 24-pin исправны.',
      'Перейдите в зону «Питание / F_PANEL» и осмотрите распиновку колодки F_PANEL.',
      'Подключите кабель PWR_SW к контактам 6 и 8 колодки F_PANEL.',
      'Нажмите «Включить ПК» и убедитесь в загрузке ОС.',
    ],
    theoryRu:
      'Кнопка питания корпуса — это обычная нормально разомкнутая кнопка без фиксации. При нажатии она кратковременно замыкает контакты PWR_SW (пины 6 и 8 стандартной 9-pin колодки Intel F_PANEL), что даёт контроллеру Super I/O команду опустить линию PS_ON# на землю и запустить БП. Полярность для PWR_SW не имеет значения.',
    targetZone: 'power_panel',
  },
  cpu_fan_disconnected: {
    id: 'cpu_fan_disconnected',
    titleRu: 'Отключён вентилятор кулера (CPU_FAN)',
    descriptionRu:
      'Разъём 4-pin PWM вентилятора процессорного кулера отключён от платы.',
    symptomRu:
      'Лопасти кулера CPU не вращаются, при старте появляется ошибка POST «CPU Fan Error!», а в BIOS H/W Monitor обороты равны 0 RPM [ERROR] и повышена температура CPU.',
    causeRu:
      'Кабель вентилятора процессорного кулера (4-pin PWM) не подключён к разъёму CPU_FAN на материнской плате.',
    actionRu:
      'Выключите ПК, откройте зону «CPU и ОЗУ», подключите кабель CPU_FAN (4-pin PWM) и снова запустите ПК.',
    stepsRu: [
      'Выключите системный блок перед подключением разъёма внутри корпуса.',
      'Перейдите в зону «CPU и ОЗУ» и найдите разъём CPU_FAN рядом с сокетом.',
      'Подключите 4-pin PWM кабель вентилятора кулера.',
      'Включите ПК, убедитесь, что кулер вращается, ошибка исчезла и ОС загружается.',
    ],
    theoryRu:
      'Материнская плата считывает импульсы таходатчика (3-й контакт разъёма 4-pin PWM) для контроля работы кулера процессора. Если обороты равны 0 RPM, UEFI BIOS останавливает загрузку с предупреждением «CPU Fan Error!», чтобы предотвратить перегрев процессора.',
    targetZone: 'cpu_ram',
  },
  usb_keyboard_disconnected: {
    id: 'usb_keyboard_disconnected',
    titleRu: 'Не подключена USB-клавиатура',
    descriptionRu:
      'USB-клавиатура отключена от разъёма USB на задней панели системного блока (Rear I/O).',
    symptomRu:
      'ПК запускается и выводит изображение, но POST останавливается на коде 98 с ошибкой «Keyboard Error or No Keyboard Present».',
    causeRu:
      'Кабель USB-клавиатуры не вставлен в разъём USB на задней панели материнской платы (Rear I/O).',
    actionRu:
      'Откройте зону «БП и периферия» (задняя панель), подключите USB-клавиатуру в порт USB Клав. и продолжите загрузку ОС.',
    stepsRu: [
      'Откройте зону «БП и периферия» (задняя панель корпуса) — USB-кабель можно подключать без выключения ПК.',
      'Найдите порт «USB Клав.» на панели Rear I/O (или лежащий рядом кабель USB-клавиатуры).',
      'Нажмите на порт «USB Клав.» или на разъём кабеля, чтобы подключить клавиатуру.',
      'На экране монитора нажмите «Продолжить загрузку →» (или перезапустите ПК) и загрузите ОС.',
    ],
    theoryRu:
      'На этапе DXE инициализации консоли ввода (AMI UEFI POST-код 98 — Console Input Devices Connect) прошивка опрашивает подключённые HID-клавиатуры. При включённой проверке Halt On All Errors отсутствие клавиатуры останавливает POST с сообщением «Keyboard Error or No Keyboard Present».',
    targetZone: 'psu_io',
  },
  usb_mouse_disconnected: {
    id: 'usb_mouse_disconnected',
    titleRu: 'Не подключена USB-мышь',
    descriptionRu:
      'USB-мышь отключена от разъёма USB на задней панели системного блока (Rear I/O).',
    symptomRu:
      'ПК запускается и выводит изображение, но POST останавливается на коде 99 с ошибкой «Mouse Error: USB Pointer Device Not Detected».',
    causeRu:
      'Кабель USB-мыши не вставлен в разъём USB на задней панели материнской платы (Rear I/O).',
    actionRu:
      'Откройте зону «БП и периферия» (задняя панель), подключите USB-мышь в порт USB Мышь и продолжите загрузку ОС.',
    stepsRu: [
      'Откройте зону «БП и периферия» (задняя панель корпуса) — USB-периферию можно подключать без выключения ПК.',
      'Найдите порт «USB Мышь» на панели Rear I/O (или лежащий рядом кабель USB-мыши).',
      'Нажмите на порт «USB Мышь» или на кабель, чтобы подключить манипулятор.',
      'На экране монитора нажмите «Продолжить загрузку →» (или перезапустите ПК) и загрузите ОС.',
    ],
    theoryRu:
      'При сборке и приёмке рабочего места на демоэкзамене проверяется подключение всех обязательных устройств ввода HID (клавиатура и мышь) в порты USB Rear I/O. На этапе инициализации устройств ввода (POST-код 99) отсутствие указательного устройства фиксируется как ошибка периферии.',
    targetZone: 'psu_io',
  },
  wrong_boot_order: {
    id: 'wrong_boot_order',
    titleRu: 'Неверный порядок загрузки в BIOS',
    descriptionRu:
      'Первым в очереди загрузки стоит второй чистый накопитель без операционной системы.',
    symptomRu:
      'ПК успешно проходит POST (все диски видны в BIOS), но при загрузке выводит «Operating System not found» и загорается LED BOOT.',
    causeRu:
      'В списке приоритета загрузки UEFI BIOS (Boot Option Priorities) дополнительный пустой диск установлен выше системного накопителя с установленной ОС.',
    actionRu:
      'Откройте UEFI BIOS (DEL/F2), перейдите на вкладку «Загрузка (Boot)», поднимите диск с [ОС] на 1-е место и сохраните настройки (F10).',
    stepsRu: [
      'Включите или перезагрузите ПК и на экране POST-заставки нажмите «[DEL / F2] UEFI BIOS».',
      'Перейдите на вкладку «Загрузка (Boot)» и посмотрите порядок Boot Option #1 / #2.',
      'Нажмите «↑ Вверх» напротив системного диска с пометкой [ОС], чтобы он стал Boot Option #1.',
      'Перейдите на вкладку «Выход (Exit)», нажмите «Сохранить изменения и перезагрузить (F10)» и загрузите ОС.',
    ],
    theoryRu:
      'После завершения аппаратной проверки POST прошивка UEFI передаёт управление загрузчику с устройства, указанного первым в Boot Option Priorities. Если в системе установлено несколько дисков и приоритет сбит на пустой диск данных, загрузка ОС прерывается с ошибкой BOOT.',
    targetZone: 'overview',
  },
  monitor_wrong_input: {
    id: 'monitor_wrong_input',
    titleRu: 'Выбран неверный видеовход на мониторе',
    descriptionRu:
      'Выбранный в меню монитора источник входного сигнала не совпадает с портом подключённого кабеля.',
    symptomRu:
      'ПК работает и проходит POST (1 короткий сигнал, EZ Debug без ошибок), но на экране монитора OSD «НЕТ СИГНАЛА (NO SIGNAL)».',
    causeRu:
      'На мониторе активен один цифровой видеовход (HDMI или DisplayPort), тогда как видеокабель физически подключён к другому порту.',
    actionRu:
      'Переключите входной сигнал монитора (на задней панели 3D-монитора) на порт, к которому подключён видеокабель.',
    stepsRu: [
      'Откройте зону «БП и периферия» и проверьте, к какому порту (HDMI или DisplayPort) подключён видеокабель ПК.',
      'Поверните 3D-монитор тыльной стороной и выберите соответствующий видеовход.',
      'Убедитесь в появлении изображения на мониторе и загрузите ОС.',
    ],
    theoryRu:
      'Учебные и профессиональные мониторы оснащаются несколькими цифровыми входами (HDMI, DisplayPort). Если автоопределение входа отключено или сбито, монитор опрашивает неподключённый порт и показывает OSD «NO SIGNAL», несмотря на полностью исправный системный блок.',
    targetZone: 'psu_io',
  },
  monitor_off_and_wrong_input: {
    id: 'monitor_off_and_wrong_input',
    titleRu: 'Монитор выключен и выбран неверный видеовход',
    descriptionRu:
      'Питание монитора выключено, а выбранный видеовход OSD (HDMI / DisplayPort) не совпадает с портом видеокабеля на видеокарте.',
    symptomRu:
      'ПК проходит POST без ошибок (код A2, 1 короткий сигнал), но экран монитора тёмный; после включения питания монитора появляется OSD «НЕТ СИГНАЛА (NO SIGNAL)».',
    causeRu:
      'Двойная неисправность на стороне дисплея: выключено питание самого монитора и выбран неверный цифровой видеовход (HDMI вместо DisplayPort или наоборот).',
    actionRu:
      'Включите питание монитора и переключите его видеовход на порт (HDMI или DisplayPort), к которому подключён видеокабель видеокарты.',
    stepsRu: [
      'Обратите внимание: ПК работает и прошёл POST (код A2, 1 короткий сигнал), значит проблема на стороне монитора или видеокабеля.',
      'Включите питание монитора кнопкой на корпусе (или тумблером на тыльной панели 3D-монитора).',
      'Проверьте в зоне «БП и периферия», к какому разъёму видеокарты (HDMI или DisplayPort) подключён видеокабель, и переключите вход 3D-монитора на тот же интерфейс.',
      'Дождитесь появления изображения и завершите загрузку рабочего стола ОС.',
    ],
    theoryRu:
      'После транспортировки стенда часто встречаются сразу две проблемы на мониторе: выключенный тумблер питания и сбитый источник сигнала (HDMI / DisplayPort). Пошаговая проверка — сначала питание монитора, затем совпадение выбранного входа с портом видеокарты — быстро восстанавливает изображение.',
    targetZone: 'psu_io',
  },
  monitor_power_off: {
    id: 'monitor_power_off',
    titleRu: 'Выключено питание монитора',
    descriptionRu:
      'Системный блок запускается штатно, но кнопка питания на самом мониторе выключена.',
    symptomRu:
      'Вентиляторы системного блока крутятся, POST проходит успешно (1 короткий сигнал), но экран монитора полностью тёмный.',
    causeRu:
      'Монитор выключен собственной кнопкой питания (индикатор питания монитора неактивен).',
    actionRu:
      'Включите кнопку питания монитора (в зоне «БП и периферия» или прямо на экране монитора) и проверьте загрузку ОС.',
    stepsRu: [
      'Обратите внимание: ПК работает, EZ Debug не сигнализирует об ошибках, спикер выдал 1 короткий сигнал.',
      'Перейдите в зону «БП и периферия» (или воспользуйтесь кнопкой включения на панели монитора).',
      'Нажмите «Включить монитор».',
      'Продолжите загрузку и убедитесь в появлении рабочего стола ОС.',
    ],
    theoryRu:
      'На практике до трети «чёрных экранов» вызваны не аппаратной поломкой видеокарты, а выключенным питанием монитора или отошедшим кабелем. Всегда сверяйтесь со звуковым сигналом спикера и светодиодами EZ Debug, чтобы отделить проблему системного блока от периферии.',
    targetZone: 'psu_io',
  },
  monitor_cable_disconnected: {
    id: 'monitor_cable_disconnected',
    titleRu: 'Видеокабель монитора не подключён',
    descriptionRu:
      'Сигнальный кабель от монитора вообще не подключён к видеовыходам ПК.',
    symptomRu:
      'Системный блок проходит POST без ошибок (EZ Debug в норме, 1 короткий сигнал), но монитор сообщает «НЕТ СИГНАЛА (NO SIGNAL)».',
    causeRu:
      'Видеокабель монитора отсоединён от системного блока (не вставлен ни в видеокарту, ни в материнскую плату).',
    actionRu:
      'Перейдите в зону «БП и периферия», подключите видеокабель к активному видеовыходу ПК (видеокарте при наличии GPU) и согласуйте порт с входом монитора.',
    stepsRu: [
      'Откройте зону «БП и периферия» и осмотрите видеоразъёмы задней панели.',
      'Установите «Куда подключён кабель на ПК» в значение «Видеокарта» (если установлена дискретная GPU) или «Материнская плата» (для систем на iGPU).',
      'Убедитесь, что выбранный разъём кабеля совпадает с активным входом монитора.',
      'Дождитесь изображения и загрузите ОС.',
    ],
    theoryRu:
      'Отсоединение видеокабеля при переносе системного блока или слабая фиксация разъёма DisplayPort/HDMI приводит к потере сигнала на мониторе при полностью успешном POST. Подключать кабель нужно к видеокарте, если она установлена в PCIe x16.',
    targetZone: 'psu_io',
  },
  no_os_installed: {
    id: 'no_os_installed',
    titleRu: 'На накопителе отсутствует ОС',
    descriptionRu:
      'Установлен чистый накопитель без операционной системы и подключена загрузочная USB-флешка.',
    symptomRu:
      'ПК проходит POST, диск виден в BIOS, но при загрузке появляется «Операционная система не найдена (Operating System not found)».',
    causeRu:
      'На системном накопителе нет установленной операционной системы; требуется выполнить чистую установку с загрузочной USB-флешки.',
    actionRu:
      'Загрузитесь с загрузочной USB-флешки через Boot Menu (F12) или BIOS и пройдите все 5 шагов мастера установки ОС (включая разметку диска и первичную настройку OOBE).',
    stepsRu: [
      'Перезагрузите ПК и на экране POST нажмите «[F12] Boot Menu» (или измените порядок загрузки в BIOS).',
      'Выберите «UEFI: Загрузочная USB-флешка (Установщик ОС)».',
      'В мастере выберите образ ОС, примите лицензию, выберите накопитель, выполните «Форматировать / Создать раздел» и нажмите «Установить».',
      'Перейдите к Шагу 5 (OOBE), задайте имя ПК, пользователя и сеть, затем нажмите «Завершить и перезагрузить».',
    ],
    theoryRu:
      'На демонстрационном экзамене установка ОС на чистый накопитель включает: выбор UEFI-загрузки с установочного носителя, создание таблицы разделов GPT (EFI 100 МБ FAT32 + системный том), развёртывание образа и первичную настройку системы (Hostname, учётная запись, параметры сети).',
    targetZone: 'psu_io',
  },
};

export interface GenerateFaultOptions {
  faultId?: FaultId;
  excludeFaultId?: FaultId | null;
  excludeMotherboardId?: string | null;
  isMystery?: boolean;
  rng?: () => number;
}

const ALL_MONITOR_INPUTS: readonly MonitorInput[] = ['HDMI', 'DisplayPort'];

function createOffPostResult(state: RigState): PostResult {
  const psu = getPsuById(state.psuId) ?? null;
  const motherboard = getMotherboardById(state.motherboardId) ?? null;
  const hasStandbyPower = Boolean(
    psu &&
      motherboard &&
      state.cables.acCordConnected &&
      state.cables.psuSwitchOn &&
      state.cables.atx24Pin,
  );

  return {
    ok: false,
    fansSpinning: false,
    hasStandbyPower,
    ledStatus: {
      cpu: false,
      dram: false,
      vga: false,
      boot: false,
    },
    beepCodeRu: null,
    errorCode: null,
    errorMessageRu: null,
    videoSignal: {
      hasSignal: false,
      reasonRu: null,
    },
    detectedDriveIds: [],
    effectiveRamSpeedMt: null,
  };
}

export function pickRandomFaultId(
  excludeFaultId?: FaultId | null,
  rng: () => number = Math.random,
): FaultId {
  const candidates = excludeFaultId
    ? ALL_FAULT_IDS.filter((id) => id !== excludeFaultId)
    : [...ALL_FAULT_IDS];
  const pool = candidates.length > 0 ? candidates : ALL_FAULT_IDS;
  const raw = rng();
  const normalized = Number.isFinite(raw) ? ((raw % 1) + 1) % 1 : 0;
  const idx = Math.floor(normalized * pool.length) % pool.length;
  return pool[idx];
}

export function generateFaultRig(options: GenerateFaultOptions = {}): RigState {
  const rng = options.rng ?? Math.random;
  let chosenFault = options.faultId;
  const isMysteryFault =
    options.isMystery !== undefined ? options.isMystery : !options.faultId;

  if (!chosenFault) {
    chosenFault = pickRandomFaultId(options.excludeFaultId, rng);
  }

  const rigOpts: RandomRigOptions = {
    rng,
    excludeMotherboardId: options.excludeMotherboardId,
  };

  switch (chosenFault) {
    case 'sata_no_power':
    case 'sata_no_data':
    case 'sata_both_disconnected':
      rigOpts.requireSataPrimaryDrive = true;
      break;
    case 'monitor_on_mobo_with_dgpu':
      rigOpts.requireDiscreteGpu = true;
      rigOpts.requireMoboVideoOutput = true;
      break;
    case 'missing_gpu_power':
    case 'gpu_unseated_and_no_power':
      rigOpts.requireDiscreteGpu = true;
      rigOpts.requireGpuExternalPower = true;
      break;
    case 'gpu_unseated':
    case 'monitor_off_and_wrong_input':
      rigOpts.requireDiscreteGpu = true;
      break;
    case 'wrong_boot_order':
      rigOpts.requireTwoDrives = true;
      break;
    default:
      break;
  }

  const base = createRandomWorkingRigState(rigOpts);
  base.mode = 'training';
  base.activeFaultId = chosenFault;
  base.isMysteryFault = isMysteryFault;
  base.hintUsedForCurrentFault = false;
  base.powerState = 'off';
  base.screenPhase = 'off';
  base.hintOpen = false;
  base.lastNoticeRu = null;

  switch (chosenFault) {
    case 'sata_no_power':
      base.drives = base.drives.map((drive, idx) =>
        idx === 0
          ? { ...drive, sataDataConnected: true, sataPowerConnected: false }
          : drive,
      );
      break;

    case 'sata_no_data':
      base.drives = base.drives.map((drive, idx) =>
        idx === 0
          ? { ...drive, sataDataConnected: false, sataPowerConnected: true }
          : drive,
      );
      break;

    case 'sata_both_disconnected':
      base.drives = base.drives.map((drive, idx) =>
        idx === 0
          ? { ...drive, sataDataConnected: false, sataPowerConnected: false }
          : drive,
      );
      break;

    case 'monitor_on_mobo_with_dgpu': {
      const sharedPort = base.cables.monitorCable.port ?? 'HDMI';
      base.cables.monitorCable = {
        target: 'mobo',
        port: sharedPort,
      };
      base.monitor.inputSource = sharedPort;
      break;
    }

    case 'psu_switch_off':
      base.cables.psuSwitchOn = false;
      break;

    case 'ac_cord_unplugged':
      base.cables.acCordConnected = false;
      base.cables.psuSwitchOn = true;
      break;

    case 'psu_off_and_ac_unplugged':
      base.cables.acCordConnected = false;
      base.cables.psuSwitchOn = false;
      break;

    case 'missing_atx_24pin':
      base.cables.atx24Pin = false;
      break;

    case 'missing_cpu_power':
      base.cables.epsCpuPower = false;
      break;

    case 'both_atx_and_eps_disconnected':
      base.cables.atx24Pin = false;
      base.cables.epsCpuPower = false;
      break;

    case 'missing_gpu_power':
      base.cables.gpuPowerConnected = false;
      break;

    case 'gpu_unseated':
      base.gpuSeated = false;
      break;

    case 'gpu_unseated_and_no_power':
      base.gpuSeated = false;
      base.cables.gpuPowerConnected = false;
      break;

    case 'ram_unseated': {
      const targetIdx =
        Math.floor(rng() * base.ramSticks.length) % base.ramSticks.length;
      base.ramSticks = base.ramSticks.map((stick, idx) =>
        idx === targetIdx ? { ...stick, seated: false } : stick,
      );
      break;
    }

    case 'missing_fpanel_power_sw':
      base.cables.frontPanelPowerSw = false;
      break;

    case 'cpu_fan_disconnected':
      base.cables.cpuFanConnected = false;
      break;

    case 'usb_keyboard_disconnected':
      base.cables.usbKeyboardConnected = false;
      break;

    case 'usb_mouse_disconnected':
      base.cables.usbMouseConnected = false;
      break;

    case 'wrong_boot_order':
      base.bootOrder = ['drive-2', 'drive-1'];
      base.bios.pendingBootOrder = ['drive-2', 'drive-1'];
      break;

    case 'monitor_wrong_input': {
      const cablePort = base.cables.monitorCable.port ?? 'HDMI';
      const otherInputs = ALL_MONITOR_INPUTS.filter((p) => p !== cablePort);
      const wrongInput =
        otherInputs[Math.floor(rng() * otherInputs.length) % otherInputs.length];
      base.monitor.inputSource = wrongInput;
      break;
    }

    case 'monitor_off_and_wrong_input': {
      const cablePort: MonitorInput = base.cables.monitorCable.port ?? 'HDMI';
      base.cables.monitorCable = {
        target: 'gpu',
        port: cablePort,
      };
      base.monitor.powerOn = false;
      base.monitor.inputSource = cablePort === 'HDMI' ? 'DisplayPort' : 'HDMI';
      break;
    }

    case 'monitor_power_off':
      base.monitor.powerOn = false;
      break;

    case 'monitor_cable_disconnected':
      base.cables.monitorCable = {
        target: 'none',
        port: null,
      };
      break;

    case 'no_os_installed':
      base.drives = base.drives.map((drive, idx) =>
        idx === 0 ? { ...drive, hasOs: false } : drive,
      );
      base.cables.bootableUsbConnected = true;
      base.bootOrder = ['drive-1', 'bootable_usb'];
      base.bios.pendingBootOrder = ['drive-1', 'bootable_usb'];
      break;
  }

  base.postResult = createOffPostResult(base);
  base.resumeScreenPhase = undefined;
  return base;
}

export function isFaultConditionFixed(state: RigState): boolean {
  const faultId = state.activeFaultId;
  if (!faultId) {
    return false;
  }

  switch (faultId) {
    case 'sata_no_power': {
      const detectedIds = new Set(getDetectedDriveIds(state));
      const hasSataOsDetected = state.drives.some((drive) => {
        const spec = getStorageById(drive.storageId);
        return (
          spec &&
          spec.interface !== 'M2_NVME' &&
          drive.hasOs &&
          detectedIds.has(drive.instanceId)
        );
      });
      const anyHalfWiredSata = state.drives.some((drive) => {
        const spec = getStorageById(drive.storageId);
        return (
          spec &&
          spec.interface !== 'M2_NVME' &&
          drive.sataDataConnected &&
          !drive.sataPowerConnected
        );
      });
      return hasSataOsDetected && !anyHalfWiredSata;
    }

    case 'sata_no_data': {
      const detectedIds = new Set(getDetectedDriveIds(state));
      const hasSataOsDetected = state.drives.some((drive) => {
        const spec = getStorageById(drive.storageId);
        return (
          spec &&
          spec.interface !== 'M2_NVME' &&
          drive.hasOs &&
          detectedIds.has(drive.instanceId)
        );
      });
      const anyMissingDataSata = state.drives.some((drive) => {
        const spec = getStorageById(drive.storageId);
        return (
          spec &&
          spec.interface !== 'M2_NVME' &&
          !drive.sataDataConnected &&
          drive.sataPowerConnected
        );
      });
      return hasSataOsDetected && !anyMissingDataSata;
    }

    case 'sata_both_disconnected': {
      const detectedIds = new Set(getDetectedDriveIds(state));
      const hasSataOsDetected = state.drives.some((drive) => {
        const spec = getStorageById(drive.storageId);
        return (
          spec &&
          spec.interface !== 'M2_NVME' &&
          drive.hasOs &&
          drive.sataDataConnected &&
          drive.sataPowerConnected &&
          detectedIds.has(drive.instanceId)
        );
      });
      const anyUnwiredSata = state.drives.some((drive) => {
        const spec = getStorageById(drive.storageId);
        return (
          spec &&
          spec.interface !== 'M2_NVME' &&
          (!drive.sataDataConnected || !drive.sataPowerConnected)
        );
      });
      return hasSataOsDetected && !anyUnwiredSata;
    }

    case 'monitor_on_mobo_with_dgpu':
      return (
        state.gpuId !== null &&
        state.cables.monitorCable.target === 'gpu' &&
        evaluateVideoSignal(state, true).hasSignal
      );

    case 'psu_switch_off':
      return state.cables.psuSwitchOn && state.cables.acCordConnected;

    case 'ac_cord_unplugged':
      return state.cables.acCordConnected && state.cables.psuSwitchOn;

    case 'psu_off_and_ac_unplugged':
      return state.cables.acCordConnected && state.cables.psuSwitchOn;

    case 'missing_atx_24pin':
      return state.cables.atx24Pin;

    case 'missing_cpu_power':
      return state.cables.epsCpuPower;

    case 'both_atx_and_eps_disconnected':
      return state.cables.atx24Pin && state.cables.epsCpuPower;

    case 'missing_gpu_power': {
      const gpu = getGpuById(state.gpuId);
      if (!gpu) return false;
      const needed = getRequiredGpuPcieConnectors(gpu);
      return needed === 0 || state.cables.gpuPowerConnected;
    }

    case 'gpu_unseated':
      return state.gpuId !== null && state.gpuSeated;

    case 'gpu_unseated_and_no_power': {
      const gpu = getGpuById(state.gpuId);
      if (!gpu) return false;
      const needed = getRequiredGpuPcieConnectors(gpu);
      return state.gpuSeated && (needed === 0 || state.cables.gpuPowerConnected);
    }

    case 'ram_unseated':
      return (
        state.ramSticks.length > 0 && state.ramSticks.every((s) => s.seated)
      );

    case 'missing_fpanel_power_sw':
      return state.cables.frontPanelPowerSw;

    case 'cpu_fan_disconnected':
      return state.cables.cpuFanConnected;

    case 'usb_keyboard_disconnected':
      return state.cables.usbKeyboardConnected;

    case 'usb_mouse_disconnected':
      return state.cables.usbMouseConnected;

    case 'wrong_boot_order':
      return evaluateBootTarget(state).screenPhase === 'os_desktop';

    case 'monitor_wrong_input':
      return (
        state.monitor.powerOn &&
        state.cables.monitorCable.port !== null &&
        state.monitor.inputSource === state.cables.monitorCable.port &&
        evaluateVideoSignal(state, true).hasSignal
      );

    case 'monitor_off_and_wrong_input':
      return (
        state.gpuId !== null &&
        state.cables.monitorCable.target === 'gpu' &&
        state.monitor.powerOn &&
        state.cables.monitorCable.port !== null &&
        state.monitor.inputSource === state.cables.monitorCable.port &&
        evaluateVideoSignal(state, true).hasSignal
      );

    case 'monitor_power_off':
      return state.monitor.powerOn && evaluateVideoSignal(state, true).hasSignal;

    case 'monitor_cable_disconnected':
      return (
        state.cables.monitorCable.target !== 'none' &&
        state.cables.monitorCable.port !== null &&
        evaluateVideoSignal(state, true).hasSignal
      );

    case 'no_os_installed': {
      const detectedIds = new Set(getDetectedDriveIds(state));
      const hasInstalledOs = state.drives.some(
        (d) => d.hasOs && detectedIds.has(d.instanceId),
      );
      return (
        hasInstalledOs &&
        evaluateBootTarget(state).screenPhase === 'os_desktop'
      );
    }
  }
}

export function isFaultResolved(state: RigState): boolean {
  return (
    state.activeFaultId !== null &&
    isFaultConditionFixed(state) &&
    state.powerState === 'on' &&
    state.screenPhase === 'os_desktop' &&
    state.postResult.ok &&
    state.postResult.videoSignal.hasSignal
  );
}

export function getHint(state: RigState): HintInfo {
  if (state.mode === 'training' && state.activeFaultId) {
    if (!isFaultConditionFixed(state)) {
      const entry = FAULT_CATALOG[state.activeFaultId];
      if (
        state.activeFaultId === 'monitor_wrong_input' &&
        state.cables.monitorCable.port
      ) {
        const cablePort = state.cables.monitorCable.port;
        return {
          titleRu: entry.titleRu,
          symptomRu: `Системный блок проходит POST, но на мониторе выбран вход ${state.monitor.inputSource} вместо порта кабеля (${cablePort}).`,
          causeRu: entry.causeRu,
          actionRu: `Переключите входной сигнал монитора с ${state.monitor.inputSource} на ${cablePort} (или переставьте видеокабель на соответствующий порт).`,
          stepsRu: [
            'Откройте зону «БП и периферия» и убедитесь, к какому порту подключён видеокабель.',
            `Поверните 3D-монитор тыльной стороной и переключите активный вход с ${state.monitor.inputSource} на ${cablePort}.`,
            'Проверьте появление изображения и завершите загрузку ОС.',
          ],
          theoryRu: entry.theoryRu,
          targetZone: entry.targetZone,
        };
      }

      if (
        state.activeFaultId === 'monitor_off_and_wrong_input' &&
        state.cables.monitorCable.port
      ) {
        const cablePort = state.cables.monitorCable.port;
        return {
          titleRu: entry.titleRu,
          symptomRu: state.monitor.powerOn
            ? `Монитор уже включён, но выбран вход ${state.monitor.inputSource} вместо порта кабеля (${cablePort}).`
            : `Системный блок проходит POST, но питание монитора выключено и выбран вход ${state.monitor.inputSource} вместо ${cablePort}.`,
          causeRu: entry.causeRu,
          actionRu: state.monitor.powerOn
            ? `Переключите входной сигнал монитора с ${state.monitor.inputSource} на ${cablePort}.`
            : `Включите питание монитора и переключите входной сигнал с ${state.monitor.inputSource} на ${cablePort}.`,
          stepsRu: [
            ...(!state.monitor.powerOn
              ? ['Включите питание монитора (кнопкой на лицевой или задней панели 3D-монитора).']
              : []),
            'Откройте зону «БП и периферия» и проверьте, к какому порту видеокарты подключён видеокабель.',
            `Переключите активный вход 3D-монитора с ${state.monitor.inputSource} на ${cablePort}.`,
            'Дождитесь появления изображения и завершите загрузку ОС.',
          ],
          theoryRu: entry.theoryRu,
          targetZone: entry.targetZone,
        };
      }

      return {
        titleRu: entry.titleRu,
        symptomRu: entry.symptomRu,
        causeRu: entry.causeRu,
        actionRu: entry.actionRu,
        stepsRu: entry.stepsRu,
        theoryRu: entry.theoryRu,
        targetZone: entry.targetZone,
      };
    }

    if (state.powerState === 'off') {
      return {
        titleRu: 'Неисправность конфигурации устранена',
        symptomRu: 'Аппаратная или программная проблема уже исправлена.',
        causeRu: 'Системный блок сейчас выключен.',
        actionRu:
          'Нажмите кнопку «Включить» на верхней панели и проверьте успешную загрузку ОС.',
        stepsRu: [
          'Нажмите «Включить» на верхней панели.',
          'На экране POST нажмите «Продолжить загрузку →».',
          'Дождитесь загрузки рабочего стола ОС для зачёта задачи.',
        ],
        theoryRu:
          'На демонстрационном экзамене ремонт считается завершённым только после контрольного включения стенда, успешного прохождения POST и штатной загрузки операционной системы.',
        targetZone: 'overview',
      };
    }

    if (state.screenPhase !== 'os_desktop') {
      return {
        titleRu: 'Неисправность конфигурации устранена',
        symptomRu:
          'Причина неисправности устранена, осталось завершить загрузку.',
        causeRu:
          state.screenPhase === 'post_logo'
            ? 'ПК остановился на экране POST-заставки.'
            : 'Требуется перезапуск для проверки старта ОС.',
        actionRu:
          state.screenPhase === 'post_logo'
            ? 'Нажмите «Продолжить загрузку →» на экране монитора, чтобы загрузить рабочий стол ОС.'
            : 'Выключите и снова включите ПК (или нажмите «Перезагрузить ПК» на экране монитора), чтобы загрузить ОС.',
        stepsRu: [
          state.screenPhase === 'post_logo'
            ? 'Нажмите «Продолжить загрузку →» на экране монитора.'
            : 'Выключите и включите ПК кнопкой питания (либо перезагрузите с экрана монитора).',
          'Подтвердите успешный выход на рабочий стол ОС.',
        ],
        theoryRu:
          'Контрольная перезагрузка подтверждает, что конфигурация BIOS и подключения стабильно работают после устранения дефекта.',
        targetZone: 'overview',
      };
    }

    const solvedEntry = FAULT_CATALOG[state.activeFaultId];
    return {
      titleRu: 'Неисправность успешно устранена',
      symptomRu: 'ПК прошёл POST и загрузил операционную систему.',
      causeRu: `Сценарий «${solvedEntry.titleRu}» полностью выполнен.`,
      actionRu:
        'Можно перейти к следующей задаче, нажав «Случайный сбой» или выбрав другой сценарий из списка на верхней панели.',
      stepsRu: [
        'Нажмите «Случайный сбой» для новой случайной конфигурации ПК и нового дефекта.',
        'Или выберите конкретный сценарий в выпадающем списке на верхней панели.',
      ],
      theoryRu: solvedEntry.theoryRu,
      targetZone: 'overview',
    };
  }

  // Free Build diagnostic hint
  const post = evaluatePost(state);

  if (!post.fansSpinning) {
    const zoneByError: Record<string, ZoomZoneId> = {
      no_psu: 'psu_io',
      no_ac_power: 'psu_io',
      psu_switch_off: 'psu_io',
      missing_atx_24pin: 'power_panel',
      missing_fpanel_power_sw: 'power_panel',
      psu_overload: 'psu_io',
      no_motherboard: 'overview',
    };
    const actionRu =
      post.errorCode === 'psu_switch_off'
        ? 'Включите тумблер БП («I») в зоне «БП и периферия».'
        : post.errorCode === 'no_ac_power'
          ? 'Подключите сетевой кабель 220В в зоне «БП и периферия».'
          : post.errorCode === 'missing_atx_24pin'
            ? 'Подключите кабель ATX 24-pin в зоне «Питание / F_PANEL».'
            : post.errorCode === 'missing_fpanel_power_sw'
              ? 'Подключите разъём PWR_SW в зоне «Питание / F_PANEL».'
              : post.errorCode === 'psu_overload'
                ? 'Установите блок питания большей мощности в каталоге «БП».'
                : 'Проверьте установку комплектующих и цепь питания.';
    return {
      titleRu: 'Диагностика цепи питания',
      symptomRu: 'ПК не запускается при нажатии кнопки питания.',
      causeRu: post.errorMessageRu ?? 'Отсутствует питание или запуск платы.',
      actionRu,
      stepsRu: [actionRu, 'Нажмите «Включить ПК» для повторной проверки.'],
      theoryRu:
        'Для запуска ПК должны быть исправны сетевой шнур 220В, тумблер БП («I»), основной кабель ATX 24-pin (дежурное 5VSB), сигнальный провод PWR_SW на колодке F_PANEL и достаточная мощность БП.',
      targetZone:
        (post.errorCode && zoneByError[post.errorCode]) || 'overview',
    };
  }

  if (!post.ok) {
    let targetZone: ZoomZoneId = 'cpu_ram';
    if (post.errorCode === 'missing_cpu_power') {
      targetZone = 'power_panel';
    } else if (
      post.errorCode === 'missing_gpu_power' ||
      post.errorCode === 'gpu_unseated' ||
      post.errorCode === 'no_graphics_device' ||
      post.errorCode === 'no_video_outputs'
    ) {
      targetZone = 'gpu_pcie';
    } else if (
      post.errorCode === 'missing_usb_keyboard' ||
      post.errorCode === 'missing_usb_mouse'
    ) {
      targetZone = 'psu_io';
    }

    const isUsbError =
      post.errorCode === 'missing_usb_keyboard' ||
      post.errorCode === 'missing_usb_mouse';

    return {
      titleRu: 'Ошибка прохождения POST',
      symptomRu: post.beepCodeRu ?? 'ПК не завершает POST.',
      causeRu:
        post.errorMessageRu ?? 'Обнаружена аппаратная проблема при старте.',
      actionRu: isUsbError
        ? 'Откройте зону «БП и периферия» (задняя панель) и подключите USB-клавиатуру и USB-мышь.'
        : 'Выключите ПК, устраните указанную проблему в соответствующей зоне 3D-корпуса и снова запустите систему.',
      stepsRu: isUsbError
        ? [
            'Откройте зону «БП и периферия» (задняя панель ПК).',
            'Подключите недостающий USB-кабель (клавиатуру или мышь) в разъём Rear I/O.',
            'Продолжите загрузку ОС на экране монитора.',
          ]
        : [
            'Выключите ПК перед изменением внутренних компонентов.',
            'Перейдите в указанную зону 3D-корпуса и устраните неисправность.',
            'Включите ПК для повторного прохождения POST.',
          ],
      theoryRu:
        'Во время POST плата последовательно инициализирует CPU -> DRAM -> VGA -> устройства ввода -> BOOT, отражая этап отказа на индикаторах EZ Debug LED, POST-карте и звуковых сигналах спикера.',
      targetZone,
    };
  }

  if (!post.videoSignal.hasSignal) {
    return {
      titleRu: 'Нет видеосигнала на мониторе',
      symptomRu:
        post.videoSignal.reasonRu ?? 'Экран монитора не показывает картинку.',
      causeRu:
        'Проблема с питанием монитора, выбором входа или подключением видеокабеля.',
      actionRu:
        'Перейдите в зону «БП и периферия», проверьте кнопку питания монитора, выбранный вход (HDMI/DP) и порт подключения кабеля (Видеокарта при наличии GPU).',
      stepsRu: [
        'Откройте зону «БП и периферия».',
        'Убедитесь, что монитор включён, кабель подключён к видеокарте (при наличии GPU) и выбран совпадающий вход монитора.',
      ],
      theoryRu:
        'Изображение появляется только при совпадении трёх условий: монитор включён, кабель подключён к активному видеовыходу (дискретной GPU при её наличии) и активный вход OSD монитора совпадает с типом кабеля.',
      targetZone: 'psu_io',
    };
  }

  if (state.powerState === 'off') {
    return {
      titleRu: 'Стенд готов к запуску',
      symptomRu: 'Питание и ключевые компоненты собраны корректно.',
      causeRu: 'ПК сейчас выключен.',
      actionRu:
        'Нажмите «Включить ПК» на верхней панели для проверки запуска.',
      stepsRu: [
        'Нажмите «Включить ПК» на верхней панели.',
        'Проверьте прохождение POST, при необходимости откройте UEFI BIOS (DEL/F2) или загрузите ОС.',
      ],
      theoryRu:
        'Перед первым включением собранного стенда проверяют: посадку ОЗУ, подключение ATX 24-pin, CPU_PWR, CPU_FAN, питание GPU, кабели накопителей и тумблер БП.',
      targetZone: 'overview',
    };
  }

  if (state.screenPhase === 'boot_error') {
    const bootEval = evaluateBootTarget(state);
    const hasDetectedDrives = getDetectedDriveIds(state).length > 0;
    return {
      titleRu: 'Ошибка загрузки ОС',
      symptomRu:
        bootEval.errorMessageRu ?? 'Загрузочное устройство не найдено.',
      causeRu: hasDetectedDrives
        ? 'На выбранном диске отсутствует операционная система.'
        : 'Не обнаружен ни один накопитель.',
      actionRu: hasDetectedDrives
        ? 'Подключите загрузочную USB-флешку в зоне «БП и периферия», перезагрузите ПК и выберите её в Boot Menu (F12) или BIOS.'
        : 'Выключите ПК и проверьте установку накопителя и подключение обоих кабелей (SATA Data и SATA Power) в зоне «Накопители».',
      stepsRu: hasDetectedDrives
        ? [
            'Подключите загрузочную USB-флешку в зоне «БП и периферия».',
            'Перезагрузите ПК, откройте Boot Menu (F12) и запустите установщик ОС.',
          ]
        : [
            'Выключите ПК и откройте зону «Накопители».',
            'Проверьте подключение обоих кабелей (SATA Data и SATA Power) либо установку M.2 SSD.',
          ],
      theoryRu:
        'Ошибка Boot Failure возникает, если в системе нет ни одного распознанного накопителя либо на первом устройстве в Boot Order отсутствует EFI-загрузчик ОС.',
      targetZone: hasDetectedDrives ? 'psu_io' : 'storage',
    };
  }

  return {
    titleRu: 'Система работает штатно',
    symptomRu: 'POST пройден, критических ошибок не обнаружено.',
    causeRu: 'Комплектующие и кабели подключены правильно.',
    actionRu: 'Вы можете тестировать сборку, зайти в BIOS или работать в ОС.',
    stepsRu: [
      'Используйте «Случайный» в Верстаке для изучения разных сокетов и типов ОЗУ (DDR3/DDR4/DDR5).',
      'Или переключитесь в «Тренировка», чтобы отработать поиск 24 неисправностей.',
    ],
    theoryRu:
      'Исправная сборка проходит POST за 1 короткий сигнал спикера без горящих светодиодов EZ Debug и передаёт управление загрузчику ОС.',
    targetZone: 'overview',
  };
}
