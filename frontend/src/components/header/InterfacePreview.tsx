import type { Order, ProvinceInfo, Unit } from '../../types/diplomacy';
import type { DisplayPrefs } from '../../utils/displayPrefs';
import { themePieceFor } from '../../utils/themePieces';
import { OrderButtonsContext } from '../macro/orderButtonsContext';
import { UnitMacroCard } from '../macro/UnitMacroCard';
import { MapCameraBar } from '../map/hud/MapCameraBar';
import { StandingsSection } from '../tools/StandingsSection';
import { Button } from '../ui/Button';
import styles from './DisplaySettingsPage.module.css';
import { PiecePreviewCard } from './PiecePreviewCard';

const noop = () => {};

const FRANCE_META = {
  name: 'French Republic',
  shortName: 'France',
  color: 'var(--info-sky)',
};

const SAMPLE_PROVINCES: Record<string, ProvinceInfo> = {
  PAR: {
    id: 'PAR',
    name: 'Paris',
    type: 'LAND',
    is_supply_center: true,
    home_power: 'FRANCE',
    coasts: [],
    army_adj: ['BUR', 'PIC', 'BRE', 'GAS'],
    fleet_adj: {},
  },
  MAR: {
    id: 'MAR',
    name: 'Marseilles',
    type: 'COAST',
    is_supply_center: true,
    home_power: 'FRANCE',
    coasts: [],
    army_adj: ['BUR', 'GAS', 'PIE', 'SPA'],
    fleet_adj: { main: ['SPA', 'PIE', 'LYO'] },
  },
  BRE: {
    id: 'BRE',
    name: 'Brest',
    type: 'COAST',
    is_supply_center: true,
    home_power: 'FRANCE',
    coasts: [],
    army_adj: ['PAR', 'PIC', 'GAS'],
    fleet_adj: { main: ['PIC', 'GAS', 'ENG', 'MAO'] },
  },
  BUR: {
    id: 'BUR',
    name: 'Burgundy',
    type: 'LAND',
    is_supply_center: false,
    home_power: null,
    coasts: [],
    army_adj: ['PAR', 'MAR', 'PIC', 'BEL', 'RUH', 'MUN', 'GAS'],
    fleet_adj: {},
  },
};

const SAMPLE_UNITS: Unit[] = [
  { id: 'u1', unit_type: 'A', province: 'PAR', power: 'FRANCE' },
  { id: 'u2', unit_type: 'A', province: 'MAR', power: 'FRANCE' },
  { id: 'u3', unit_type: 'F', province: 'BRE', power: 'FRANCE' },
];

const SAMPLE_UNITS_BY_PROV: Record<string, Unit> = {
  PAR: SAMPLE_UNITS[0],
  MAR: SAMPLE_UNITS[1],
  BRE: SAMPLE_UNITS[2],
};

const SAMPLE_ORDERS: Record<string, Order> = {
  u1: {
    unit_id: 'u1',
    power: 'FRANCE',
    unit_type: 'A',
    origin: 'PAR',
    order_type: 'MOVE',
    target: 'BUR',
    via_convoy: false,
    is_explicit: true,
  },
  u2: {
    unit_id: 'u2',
    power: 'FRANCE',
    unit_type: 'A',
    origin: 'MAR',
    order_type: 'SUPPORT',
    target: 'BUR',
    aux_unit_origin: 'PAR',
    via_convoy: false,
    is_explicit: true,
  },
  u3: {
    unit_id: 'u3',
    power: 'FRANCE',
    unit_type: 'F',
    origin: 'BRE',
    order_type: 'HOLD',
    via_convoy: false,
    is_explicit: true,
  },
};

const SAMPLE_SUMMARIES: Record<
  string,
  { verb: string; targetText: string; badgeColor: string }
> = {
  u1: { verb: 'MOVE', targetText: 'PAR → BUR', badgeColor: 'var(--info-sky)' },
  u2: {
    verb: 'SUPPORT',
    targetText: 'PAR → BUR',
    badgeColor: 'var(--success-text)',
  },
  u3: { verb: 'HOLD', targetText: 'BRE', badgeColor: 'var(--text-muted)' },
};

const SAMPLE_OWNERSHIP: Record<string, string> = {
  VIE: 'AUSTRIA',
  BUD: 'AUSTRIA',
  TRI: 'AUSTRIA',
  SER: 'AUSTRIA',
  LON: 'ENGLAND',
  EDI: 'ENGLAND',
  LVP: 'ENGLAND',
  BEL: 'ENGLAND',
  NWY: 'ENGLAND',
  PAR: 'FRANCE',
  BRE: 'FRANCE',
  MAR: 'FRANCE',
  SPA: 'FRANCE',
  POR: 'FRANCE',
  BER: 'GERMANY',
  MUN: 'GERMANY',
  KIE: 'GERMANY',
  HOL: 'GERMANY',
  DEN: 'GERMANY',
  SWE: 'GERMANY',
};

/**
 * Live visual preview for the Interface tab on `/display`: three separate boxes
 * reusing the actual in-game `PiecePreviewCard` + vertical `MapCameraBar`,
 * `UnitMacroCard`, and `StandingsSection`.
 */
export function InterfacePreview({ prefs }: { prefs: DisplayPrefs }) {
  const isCompact = prefs.uiSpacing === 'compact';
  const themePiece = themePieceFor(prefs.theme);
  const previewStyle = themePiece ?? 'compact';
  const previewMark = themePiece
    ? prefs.themeUnitMark === 'theme'
      ? themePiece
      : prefs.themeUnitMark
    : prefs.unitMark;

  return (
    <div
      className={styles.interfacePreview}
      data-spacing={prefs.uiSpacing}
      data-testid="interface-preview"
    >
      <div className={styles.previewBox}>
        <span className={styles.previewSectionLabel}>Map</span>
        <div className={styles.previewMapWrap}>
          <PiecePreviewCard
            className={styles.previewBoard}
            style={previewStyle}
            mark={previewMark}
            names={prefs.territoryNames}
            scale={prefs.unitSize / 100}
            theme={prefs.theme}
            mapLook={prefs.mapLook}
          />
          {prefs.cameraPosition !== 'hidden' && (
            <div
              className={styles.previewCameraOverlay}
              data-corner={prefs.cameraPosition}
              data-testid="preview-zoom-controls"
            >
              <MapCameraBar
                position={prefs.cameraPosition}
                onZoomIn={noop}
                onZoomOut={noop}
                onResetCamera={noop}
              />
            </div>
          )}
        </div>
      </div>

      <div className={styles.previewBox}>
        <span className={styles.previewSectionLabel}>Buttons</span>
        <div
          className={styles.themePreviewButtons}
          data-theme={prefs.theme}
          aria-hidden="true"
        >
          <Button variant="primary" tabIndex={-1}>
            Submit
          </Button>
          <Button variant="secondary" tabIndex={-1}>
            Save
          </Button>
          <Button variant="danger" tabIndex={-1}>
            Surrender
          </Button>
        </div>
      </div>

      <div className={styles.previewBox} aria-label="Units preview">
        <span className={styles.previewSectionLabel}>Units</span>
        <OrderButtonsContext.Provider value={prefs.orderButtons}>
          <div className={styles.previewUnits} data-compact={isCompact}>
            {SAMPLE_UNITS.map((unit) => (
              <UnitMacroCard
                key={unit.id}
                unit={unit}
                order={SAMPLE_ORDERS[unit.id]}
                powerMeta={FRANCE_META}
                provinces={SAMPLE_PROVINCES}
                units={SAMPLE_UNITS}
                unitsByProv={SAMPLE_UNITS_BY_PROV}
                orders={SAMPLE_ORDERS}
                ownership={SAMPLE_OWNERSHIP}
                reachable={[{ province: 'BUR', coasts: [] }]}
                validRetreats={[]}
                summary={SAMPLE_SUMMARIES[unit.id]}
                unitIssues={[]}
                simRes={null}
                isSelected={false}
                isHovered={false}
                hasError={false}
                hasWarn={false}
                isDisbanding={false}
                isRetreatPhase={false}
                isAdjustmentPhase={false}
                buildCount={0}
                compact={isCompact}
                unitMark={previewMark}
                onSelectUnit={noop}
                onHoverUnit={noop}
                onHighlightProvinces={noop}
                onUpdateOrder={noop}
                handleOrderTypeChange={noop}
              />
            ))}
          </div>
        </OrderButtonsContext.Provider>
      </div>

      <div
        className={styles.previewStandingsBox}
        data-testid="preview-standings"
      >
        <span className={styles.previewSectionLabel}>Diplomatic Standing</span>
        <StandingsSection
          bare
          activePower="FRANCE"
          onSelectPower={noop}
          ownership={SAMPLE_OWNERSHIP}
          units={SAMPLE_UNITS}
          finalizedPowers={[]}
          issues={[]}
          isMultiplayer={false}
          participants={{}}
          showAllMoves={false}
          onChangeShowAllMoves={noop}
          sandboxMode={true}
          standingsSort={prefs.standingsSort}
        />
      </div>
    </div>
  );
}
