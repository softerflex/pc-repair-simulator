import { useMemo, useState, type Dispatch } from 'react';
import {
  COOLERS,
  CPUS,
  GPUS,
  MOTHERBOARDS,
  PSUS,
  RAM_MODULES,
  STORAGE_DRIVES,
  getCoolerById,
  getCpuById,
  getGpuById,
  getMotherboardById,
  getPsuById,
  getRamById,
  getStorageById,
} from '../data';
import {
  checkCoolerCompatibility,
  checkCpuMotherboardCompatibility,
  checkGpuCompatibility,
  checkPsuMotherboardCompatibility,
  checkRamMotherboardCompatibility,
  checkStorageCompatibility,
  getRequiredGpuPcieConnectors,
  type RigAction,
} from '../engine';
import type { CoolerStyle, HardwareCategory } from '../types/hardware';
import type { CompatibilityResult, RigState } from '../types/rig';
import { getDimmSlotNames } from '../utils/portLabels';

interface WorkbenchPanelProps {
  state: RigState;
  dispatch: Dispatch<RigAction>;
}

interface CatalogTag {
  label: string;
  tone: 'info' | 'ok' | 'warn' | 'neutral';
}

const COOLER_STYLE_LABELS: Record<CoolerStyle, string> = {
  box_low_profile: 'Боксовый',
  tower_single: 'Башня',
  tower_dual: 'Двойная башня',
  aio_liquid: 'СЖО 240мм',
};

const CATEGORIES: { id: HardwareCategory; label: string }[] = [
  { id: 'motherboard', label: 'Плата' },
  { id: 'cpu', label: 'CPU' },
  { id: 'cooler', label: 'Кулер' },
  { id: 'ram', label: 'ОЗУ' },
  { id: 'gpu', label: 'GPU' },
  { id: 'storage', label: 'Диски' },
  { id: 'psu', label: 'БП' },
];

export function WorkbenchPanel({ state, dispatch }: WorkbenchPanelProps) {
  const [activeCategory, setActiveCategory] =
    useState<HardwareCategory>('motherboard');
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyCompatible, setOnlyCompatible] = useState(false);

  const mb = getMotherboardById(state.motherboardId) ?? null;
  const cpu = getCpuById(state.cpuId) ?? null;
  const cooler = getCoolerById(state.coolerId) ?? null;
  const gpu = getGpuById(state.gpuId) ?? null;
  const psu = getPsuById(state.psuId) ?? null;
  const dimmSlotNames = getDimmSlotNames(mb?.memorySlots ?? 4);

  const query = searchQuery.trim().toLowerCase();

  const items = useMemo(() => {
    const ok: CompatibilityResult = { compatible: true, severity: 'ok' };

    if (activeCategory === 'motherboard') {
      return MOTHERBOARDS.filter((item) =>
        `${item.name} ${item.socket} ${item.chipset} ${item.memoryType}`
          .toLowerCase()
          .includes(query),
      ).map((item) => ({
        id: item.id,
        name: item.name,
        installed: state.motherboardId === item.id,
        tags: [] as CatalogTag[],
        specs: [
          `${item.socket} · ${item.chipset} · ${item.formFactor}`,
          `Память: ${item.memoryType} ×${item.memorySlots} (до ${item.maxMemoryGb} ГБ / ${item.maxMemorySpeedMt} MT/s)`,
          `M.2: ${item.m2Slots} · SATA: ${item.sataPorts} · Выходы: ${item.onboardVideoOutputs.length > 0 ? item.onboardVideoOutputs.join(', ') : 'нет'}`,
        ],
        compat: ok,
        actionLabel: state.motherboardId === item.id ? 'Установлена' : 'Установить',
        onClick: () => dispatch({ type: 'INSTALL_MOTHERBOARD', motherboardId: item.id }),
      }));
    }

    if (activeCategory === 'cpu') {
      return CPUS.filter((item) =>
        `${item.name} ${item.socket} ${item.brand} ${item.integratedGraphics ? `igpu встроенная графика ${item.integratedGraphics}` : 'без igpu'}`
          .toLowerCase()
          .includes(query),
      ).map((item) => {
        const compat: CompatibilityResult = mb
          ? checkCpuMotherboardCompatibility(item, mb)
          : {
              compatible: false,
              severity: 'error',
              reasonRu: 'Сначала установите материнскую плату',
            };
        const hasIgpu = item.integratedGraphics !== null;
        const tags: CatalogTag[] = [
          hasIgpu
            ? { label: 'iGPU · Встроенная графика', tone: 'info' }
            : { label: 'Без iGPU', tone: 'neutral' },
          { label: `TDP ${item.tdpWatts} Вт`, tone: 'neutral' },
        ];
        return {
          id: item.id,
          name: item.name,
          installed: state.cpuId === item.id,
          tags,
          specs: [
            `${item.socket} · ${item.cores}C/${item.threads}T · ${item.baseClockGhz}–${item.boostClockGhz} ГГц`,
            `TDP: ${item.tdpWatts} Вт · Память: ${item.supportedMemory.join('/')} (до ${item.maxMemorySpeedMt} MT/s)`,
            `Графика: ${item.integratedGraphics ?? 'отсутствует (требуется дискретная GPU)'}`,
          ],
          compat,
          actionLabel: state.cpuId === item.id ? 'Установлен' : 'Установить',
          onClick: () => dispatch({ type: 'INSTALL_CPU', cpuId: item.id }),
        };
      });
    }

    if (activeCategory === 'cooler') {
      return COOLERS.filter((item) => {
        const styleLabel = COOLER_STYLE_LABELS[item.coolerStyle];
        return `${item.name} ${item.type} ${styleLabel} ${item.maxTdpWatts}W ${item.supportedSockets.join(' ')}`
          .toLowerCase()
          .includes(query);
      }).map((item) => {
        const compat: CompatibilityResult = mb
          ? checkCoolerCompatibility(item, mb, cpu)
          : {
              compatible: false,
              severity: 'error',
              reasonRu: 'Сначала установите материнскую плату',
            };
        const styleLabel = COOLER_STYLE_LABELS[item.coolerStyle];
        const tdpEnough = cpu ? item.maxTdpWatts >= cpu.tdpWatts : true;
        const tags: CatalogTag[] = [
          {
            label: styleLabel,
            tone: item.coolerStyle === 'aio_liquid' ? 'info' : 'neutral',
          },
          {
            label: `до ${item.maxTdpWatts} Вт`,
            tone: cpu ? (tdpEnough ? 'ok' : 'warn') : 'neutral',
          },
        ];
        return {
          id: item.id,
          name: item.name,
          installed: state.coolerId === item.id,
          tags,
          specs: [
            `${styleLabel} · Рассеивание: до ${item.maxTdpWatts} Вт · ${item.fanConnector}`,
            cpu
              ? tdpEnough
                ? `Соответствует TDP установленного CPU (${cpu.tdpWatts} Вт)`
                : `Ниже TDP установленного CPU (${cpu.tdpWatts} Вт)`
              : `Сокеты: ${item.supportedSockets.join(', ')}`,
            ...(cpu ? [`Сокеты: ${item.supportedSockets.join(', ')}`] : []),
          ],
          compat,
          actionLabel: state.coolerId === item.id ? 'Установлен' : 'Установить',
          onClick: () => dispatch({ type: 'INSTALL_COOLER', coolerId: item.id }),
        };
      });
    }

    if (activeCategory === 'ram') {
      return RAM_MODULES.filter((item) =>
        `${item.name} ${item.memoryType} ${item.capacityGb}GB ${item.speedMt}`
          .toLowerCase()
          .includes(query),
      ).map((item) => {
        const compat: CompatibilityResult = mb
          ? checkRamMotherboardCompatibility(item, mb, state.ramSticks)
          : {
              compatible: false,
              severity: 'error',
              reasonRu: 'Сначала установите материнскую плату',
            };
        const installedCount = state.ramSticks.filter((s) => s.ramId === item.id).length;
        return {
          id: item.id,
          name: item.name,
          installed: installedCount > 0,
          tags: [] as CatalogTag[],
          specs: [
            `${item.memoryType} · ${item.capacityGb} ГБ · ${item.speedMt} MT/s`,
            `Форм-фактор: ${item.pinCount}-pin DIMM · Ключ: ${item.notchKey}`,
          ],
          compat,
          actionLabel:
            installedCount > 0 ? `Добавить (уст.: ${installedCount})` : 'Добавить в слот',
          onClick: () => dispatch({ type: 'INSTALL_RAM', ramId: item.id }),
        };
      });
    }

    if (activeCategory === 'gpu') {
      return GPUS.filter((item) =>
        `${item.name} ${item.brand} ${item.vramGb}GB`
          .toLowerCase()
          .includes(query),
      ).map((item) => {
        const compat: CompatibilityResult = mb
          ? checkGpuCompatibility(item, mb, psu)
          : {
              compatible: false,
              severity: 'error',
              reasonRu: 'Сначала установите материнскую плату',
            };
        const needed = getRequiredGpuPcieConnectors(item);
        const connLabel =
          needed === 0
            ? 'Питание по шине PCIe'
            : [
                item.powerConnectors.pcie8Pin > 0
                  ? `${item.powerConnectors.pcie8Pin}×8-pin`
                  : null,
                item.powerConnectors.pcie6Pin > 0
                  ? `${item.powerConnectors.pcie6Pin}×6-pin`
                  : null,
              ]
                .filter(Boolean)
                .join(' + ');

        return {
          id: item.id,
          name: item.name,
          installed: state.gpuId === item.id,
          tags: [] as CatalogTag[],
          specs: [
            `${item.vramGb} ГБ ${item.vramType} · ${item.pcieInterface} · TDP ${item.tdpWatts} Вт`,
            `Питание: ${connLabel} · Рек. БП: ${item.recommendedPsuWatts} Вт`,
            `Выходы: ${item.videoOutputs.join(', ')}`,
          ],
          compat,
          actionLabel: state.gpuId === item.id ? 'Установлена' : 'Установить',
          onClick: () => dispatch({ type: 'INSTALL_GPU', gpuId: item.id }),
        };
      });
    }

    if (activeCategory === 'storage') {
      return STORAGE_DRIVES.filter((item) => {
        const searchIface =
          item.interface === 'M2_NVME'
            ? 'm.2 nvme ssd'
            : item.interface === 'SATA_25_SSD'
              ? '2.5 sata ssd'
              : '3.5 sata hdd жёсткий диск';
        return `${item.name} ${item.interface} ${searchIface} ${item.capacityGb}GB`
          .toLowerCase()
          .includes(query);
      }).map((item) => {
        const compat: CompatibilityResult = mb
          ? checkStorageCompatibility(item, mb, psu, state.drives)
          : {
              compatible: false,
              severity: 'error',
              reasonRu: 'Сначала установите материнскую плату',
            };
        const installedCount = state.drives.filter((d) => d.storageId === item.id).length;
        const ifaceLabel =
          item.interface === 'M2_NVME'
            ? 'M.2 NVMe'
            : item.interface === 'SATA_25_SSD'
              ? '2.5" SATA SSD'
              : '3.5" SATA HDD';
        const ifaceTone: CatalogTag['tone'] =
          item.interface === 'M2_NVME'
            ? 'info'
            : item.interface === 'SATA_25_SSD'
              ? 'ok'
              : 'warn';

        return {
          id: item.id,
          name: item.name,
          installed: installedCount > 0,
          tags: [
            { label: ifaceLabel, tone: ifaceTone },
            { label: `${item.capacityGb} ГБ`, tone: 'neutral' },
          ] as CatalogTag[],
          specs: [
            `${ifaceLabel} · ${item.capacityGb} ГБ · Чтение до ${item.readMbps} МБ/с`,
            item.interface === 'M2_NVME'
              ? 'Устанавливается напрямую в слот M.2'
              : 'Требует кабели SATA Data и SATA Power',
          ],
          compat,
          actionLabel:
            installedCount > 0 ? `Добавить (уст.: ${installedCount})` : 'Добавить диск',
          onClick: () => dispatch({ type: 'INSTALL_STORAGE', storageId: item.id }),
        };
      });
    }

    // psu
    const sataCount = state.drives.reduce((acc, drive) => {
      const spec = getStorageById(drive.storageId);
      return spec && spec.interface !== 'M2_NVME' ? acc + 1 : acc;
    }, 0);

    return PSUS.filter((item) =>
      `${item.name} ${item.wattage}W ${item.efficiencyRating}`
        .toLowerCase()
        .includes(query),
    ).map((item) => {
      const mbCompat: CompatibilityResult = mb
        ? checkPsuMotherboardCompatibility(item, mb)
        : ok;

      let compat: CompatibilityResult;
      if (!mbCompat.compatible) {
        compat = mbCompat;
      } else {
        const warnings: string[] = [];
        if (mbCompat.severity === 'warning' && mbCompat.reasonRu) {
          warnings.push(mbCompat.reasonRu);
        }
        if (gpu) {
          const needed = getRequiredGpuPcieConnectors(gpu);
          if (needed > item.pcie6Plus2Count) {
            warnings.push(
              `Разъёмов PCIe (${item.pcie6Plus2Count}) меньше требуемых GPU (${needed})`,
            );
          } else if (item.wattage < gpu.recommendedPsuWatts) {
            warnings.push(
              `Мощность ниже рекомендуемой для ${gpu.name} (${gpu.recommendedPsuWatts} Вт)`,
            );
          }
        }
        if (sataCount > item.sataPowerCount) {
          warnings.push(
            `Установлено SATA накопителей (${sataCount}) больше разъёмов питания на БП (${item.sataPowerCount})`,
          );
        }

        compat =
          warnings.length > 0
            ? {
                compatible: true,
                severity: 'warning',
                reasonRu: warnings.join(' · '),
              }
            : ok;
      }

      return {
        id: item.id,
        name: item.name,
        installed: state.psuId === item.id,
        tags: [] as CatalogTag[],
        specs: [
          `${item.wattage} Вт · ${item.efficiencyRating}`,
          `EPS 8-pin: ${item.eps8PinCount} · PCIe 6+2 pin: ${item.pcie6Plus2Count} · SATA Power: ${item.sataPowerCount}`,
        ],
        compat,
        actionLabel: state.psuId === item.id ? 'Установлен' : 'Установить',
        onClick: () => dispatch({ type: 'INSTALL_PSU', psuId: item.id }),
      };
    });
  }, [activeCategory, query, mb, cpu, gpu, psu, state, dispatch]);

  const visibleItems = onlyCompatible
    ? items.filter((i) => i.compat.compatible)
    : items;

  return (
    <section
      className="workbench-panel"
      aria-label="Верстак и каталог комплектующих"
    >
      <div className="workbench-panel-controls">
        {/* Stand presets (moved from TopBar) */}
        <div className="workbench-presets-section">
          <div className="workbench-section-header">
            <span className="workbench-section-title">Пресеты сборки</span>
          </div>
          <div
            className="workbench-presets-group"
            role="group"
            aria-label="Пресеты стенда"
          >
            <button
              type="button"
              data-testid="preset-working-btn"
              className="btn btn-xs btn-secondary workbench-preset-btn"
              title="Загрузить исправную сборку"
              onClick={() =>
                dispatch({ type: 'LOAD_PRESET', preset: 'working' })
              }
            >
              Рабочий
            </button>
            <button
              type="button"
              data-testid="preset-random-btn"
              className="btn btn-xs btn-secondary workbench-preset-btn"
              title="Собрать случайную совместимую конфигурацию"
              onClick={() =>
                dispatch({ type: 'LOAD_PRESET', preset: 'random' })
              }
            >
              Случайный
            </button>
            <button
              type="button"
              data-testid="preset-empty-btn"
              className="btn btn-xs btn-secondary workbench-preset-btn"
              title="Очистить системный блок"
              onClick={() =>
                dispatch({ type: 'LOAD_PRESET', preset: 'empty' })
              }
            >
              Пустой
            </button>
          </div>
        </div>

        <div className="workbench-section-header">
          <span className="workbench-section-title">Установленные компоненты</span>
        </div>

        {/* Installed summary */}
        <div className="installed-summary" aria-label="Установленные компоненты">
          <div className="installed-chip">
            <span>Плата:</span>
            <strong>{mb?.name ?? 'Нет'}</strong>
            {mb && (
              <button
                type="button"
                className="chip-remove"
                aria-label="Снять материнскую плату"
                onClick={() => dispatch({ type: 'INSTALL_MOTHERBOARD', motherboardId: null })}
              >
                ✕
              </button>
            )}
          </div>
          <div className="installed-chip">
            <span>CPU:</span>
            <strong>{cpu?.name ?? 'Нет'}</strong>
            {cpu?.integratedGraphics && (
              <em className="installed-chip-tag">iGPU</em>
            )}
            {cpu && (
              <button
                type="button"
                className="chip-remove"
                aria-label="Снять процессор"
                onClick={() => dispatch({ type: 'INSTALL_CPU', cpuId: null })}
              >
                ✕
              </button>
            )}
          </div>
          <div className="installed-chip">
            <span>Кулер:</span>
            <strong>
              {cooler ? `${cooler.name} (${cooler.maxTdpWatts}Вт)` : 'Нет'}
            </strong>
            {cooler && (
              <button
                type="button"
                className="chip-remove"
                aria-label="Снять кулер"
                onClick={() => dispatch({ type: 'INSTALL_COOLER', coolerId: null })}
              >
                ✕
              </button>
            )}
          </div>
          {state.ramSticks.length === 0 ? (
            <div className="installed-chip">
              <span>ОЗУ:</span>
              <strong>Нет</strong>
            </div>
          ) : (
            state.ramSticks
              .slice()
              .sort((a, b) => a.slotIndex - b.slotIndex)
              .map((stick) => {
                const spec = getRamById(stick.ramId);
                const slotLabel =
                  dimmSlotNames[stick.slotIndex] ?? `DIMM_${stick.slotIndex + 1}`;
                return (
                  <div
                    key={stick.slotIndex}
                    className="installed-chip"
                    title={spec?.name}
                  >
                    <span>ОЗУ {slotLabel}:</span>
                    <strong>{spec ? `${spec.capacityGb} ГБ` : stick.ramId}</strong>
                    <button
                      type="button"
                      className="chip-remove"
                      data-testid={`workbench-remove-ram-${stick.slotIndex}`}
                      aria-label={`Снять модуль ОЗУ ${slotLabel}`}
                      onClick={() =>
                        dispatch({ type: 'REMOVE_RAM', slotIndex: stick.slotIndex })
                      }
                    >
                      ✕
                    </button>
                  </div>
                );
              })
          )}
          <div className="installed-chip">
            <span>GPU:</span>
            <strong>{gpu?.name ?? 'Нет (iGPU)'}</strong>
            {gpu && (
              <button
                type="button"
                className="chip-remove"
                aria-label="Снять видеокарту"
                onClick={() => dispatch({ type: 'INSTALL_GPU', gpuId: null })}
              >
                ✕
              </button>
            )}
          </div>
          {state.drives.length === 0 ? (
            <div className="installed-chip">
              <span>Диски:</span>
              <strong>Нет</strong>
            </div>
          ) : (
            state.drives.map((drive) => {
              const spec = getStorageById(drive.storageId);
              const kind =
                spec?.interface === 'M2_NVME'
                  ? 'NVMe'
                  : spec?.interface === 'SATA_25_SSD'
                    ? '2.5" SSD'
                    : '3.5" HDD';
              return (
                <div
                  key={drive.instanceId}
                  className="installed-chip"
                  title={spec?.name}
                >
                  <span>{drive.slotLabel}:</span>
                  <strong>
                    {spec ? `${spec.capacityGb} ГБ ${kind}` : drive.storageId}
                  </strong>
                  <button
                    type="button"
                    className="chip-remove"
                    data-testid={`workbench-remove-drive-${drive.instanceId}`}
                    aria-label={`Удалить накопитель ${drive.slotLabel}`}
                    onClick={() =>
                      dispatch({
                        type: 'REMOVE_STORAGE',
                        instanceId: drive.instanceId,
                      })
                    }
                  >
                    ✕
                  </button>
                </div>
              );
            })
          )}
          <div className="installed-chip">
            <span>БП:</span>
            <strong>{psu ? `${psu.name} (${psu.wattage}Вт)` : 'Нет'}</strong>
            {psu && (
              <button
                type="button"
                className="chip-remove"
                aria-label="Снять блок питания"
                onClick={() => dispatch({ type: 'INSTALL_PSU', psuId: null })}
              >
                ✕
              </button>
            )}
          </div>
        </div>

        {/* Category Tabs */}
        <div className="catalog-tabs" role="tablist" aria-label="Категории комплектующих">
          {CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={activeCategory === cat.id}
              data-testid={`catalog-category-${cat.id}`}
              className={`catalog-tab-btn ${activeCategory === cat.id ? 'active' : ''}`}
              onClick={() => setActiveCategory(cat.id)}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {/* Search & Filter */}
        <div className="catalog-filters">
          <input
            type="search"
            className="search-input"
            placeholder="Поиск по модели, сокету, объёму..."
            aria-label="Поиск комплектующих"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          <label className="checkbox-inline">
            <input
              type="checkbox"
              checked={onlyCompatible}
              onChange={(e) => setOnlyCompatible(e.target.checked)}
            />
            <span>Только совместимые</span>
          </label>
        </div>
      </div>

      <div className="catalog-list">
        {visibleItems.length === 0 ? (
          <div className="catalog-empty">
            {onlyCompatible &&
            !mb &&
            activeCategory !== 'motherboard' &&
            activeCategory !== 'psu'
              ? 'Сначала установите материнскую плату (или снимите фильтр «Только совместимые»).'
              : 'Комплектующие по вашему запросу не найдены.'}
          </div>
        ) : (
          visibleItems.map((item) => {
            const badgeClass = !item.compat.compatible
              ? 'badge-error'
              : item.compat.severity === 'warning'
                ? 'badge-warn'
                : 'badge-ok';
            const badgeLabel = !item.compat.compatible
              ? 'Несовместим'
              : item.compat.severity === 'warning'
                ? 'Предупреждение'
                : 'Совместим';

            return (
              <button
                key={item.id}
                type="button"
                data-testid={`catalog-item-${item.id}`}
                className={`catalog-item-card ${item.installed ? 'installed' : ''} ${
                  !item.compat.compatible ? 'incompatible' : ''
                }`}
                onClick={item.onClick}
              >
                <div className="catalog-item-top">
                  <span className="catalog-item-name">{item.name}</span>
                  <span className={`badge ${badgeClass}`}>{badgeLabel}</span>
                </div>
                {item.tags.length > 0 && (
                  <div className="catalog-item-tags">
                    {item.tags.map((tag, idx) => (
                      <span key={idx} className={`badge badge-${tag.tone}`}>
                        {tag.label}
                      </span>
                    ))}
                  </div>
                )}
                <div className="catalog-item-specs">
                  {item.specs.map((line, idx) => (
                    <span key={idx}>{line}</span>
                  ))}
                </div>
                {item.compat.reasonRu && (
                  <div
                    className={`catalog-item-reason ${
                      item.compat.compatible ? 'reason-warn' : 'reason-error'
                    }`}
                  >
                    {item.compat.reasonRu}
                  </div>
                )}
                <div className="catalog-item-footer">
                  <span className="catalog-action-pill">
                    {item.actionLabel}
                  </span>
                </div>
              </button>
            );
          })
        )}
      </div>
    </section>
  );
}
