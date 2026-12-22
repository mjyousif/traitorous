import type {
  GameParticipant,
  Order,
  Power,
  ProvinceInfo,
  Unit,
  UnitMoveOptions,
} from '../types/diplomacy';
import { formatPowerList } from './powerHelpers';
import { provinceName, unitTypeName } from './turnFormat';

export function splitProvinceCode(code: string): {
  base: string;
  coast: string | null;
} {
  if (code.includes('/')) {
    const [base, coast] = code.split('/');
    return { base: base.toUpperCase(), coast: coast.toUpperCase() };
  }
  return { base: code.toUpperCase(), coast: null };
}

/** Group move codes (e.g. `['SPA/NC', 'SPA/SC', 'POR']`) by base province with coasts. */
export function groupMoveDestinations(
  codes: string[],
): { province: string; coasts: string[] }[] {
  const byBase: Record<string, string[]> = {};
  for (const entry of codes) {
    const { base, coast } = splitProvinceCode(entry);
    if (!byBase[base]) byBase[base] = [];
    if (coast && !byBase[base].includes(coast)) {
      byBase[base].push(coast);
    }
  }
  return Object.entries(byBase).map(([province, coasts]) => ({
    province,
    coasts,
  }));
}

export function getReachableDestinations(
  unit: Unit,
  provinces: Record<string, ProvinceInfo>,
  unitOptions?: UnitMoveOptions | null,
): { province: string; coasts: string[] }[] {
  if (unitOptions) {
    return groupMoveDestinations(unitOptions.direct_moves);
  }
  const orig = provinces[unit.province];
  if (!orig) return [];

  if (unit.unit_type === 'A') {
    return orig.army_adj.map((p) => ({ province: p, coasts: [] }));
  }

  const coastKey = unit.coast || '';
  const adjEntries = orig.fleet_adj[coastKey] || [];
  return groupMoveDestinations(adjEntries);
}

export function getValidRetreatDestinations(
  unit: Unit,
  retreats: Partial<Record<Power, Record<string, string[]>>> | null | undefined,
  provinces: Record<string, ProvinceInfo>,
  unitOptions?: UnitMoveOptions | null,
): { province: string; coasts: string[] }[] {
  if (unitOptions) {
    return groupMoveDestinations(unitOptions.direct_moves);
  }
  if (!retreats) {
    return getReachableDestinations(unit, provinces);
  }
  const pwrRetreats = retreats[unit.power] || {};
  const locKey = unit.coast ? `${unit.province}/${unit.coast}` : unit.province;
  const fullKey = `${unit.unit_type} ${locKey}`;
  const fallbackKey = `${unit.unit_type} ${unit.province}`;
  const rawList = pwrRetreats[fullKey] || pwrRetreats[fallbackKey] || [];
  return groupMoveDestinations(rawList);
}

export function canUnitSupportInto(
  unit: Unit,
  targetProvince: string,
  provinces: Record<string, ProvinceInfo>,
  unitOptions?: UnitMoveOptions | null,
): boolean {
  const reachable = getReachableDestinations(unit, provinces, unitOptions);
  return reachable.some((r) => r.province === targetProvince);
}

export type OrderMenuButton = 'MOVE' | 'HOLD' | 'SUPPORT' | 'CONVOY';

// Picks the one button a unit's menu lights up. A saved Hold shows when the menu opens, because
// Hold ends the selection and has no mode of its own, and gives way once the player picks a mode.
export function getActiveOrderButton(
  interactionMode: string,
  order: Order | undefined,
  moveModeChosen: boolean,
): OrderMenuButton {
  if (interactionMode.startsWith('SUPPORT')) return 'SUPPORT';
  if (interactionMode.startsWith('CONVOY')) return 'CONVOY';
  if (!moveModeChosen && order?.order_type === 'HOLD' && order.is_explicit)
    return 'HOLD';
  return 'MOVE';
}

/**
 * A MOVE, RETREAT, SUPPORT or CONVOY the player has opened but not finished (no destination,
 * coast, unit or army yet). The server's validator flags these too, but only after it answers.
 */
export function isOrderIncomplete(
  order: Order | undefined,
  provinces?: Record<string, ProvinceInfo>,
): boolean {
  if (!order) return false;
  if (order.order_type === 'MOVE') return !order.target;
  if (order.order_type === 'RETREAT') {
    if (!order.target) return true;
    if (
      order.unit_type === 'F' &&
      provinces?.[order.target]?.coasts?.length &&
      !order.target_coast
    ) {
      return true;
    }
    return false;
  }
  if (order.order_type === 'SUPPORT' || order.order_type === 'CONVOY') {
    return !order.aux_unit_origin || !order.target;
  }
  return false;
}

/**
 * A DISBAND the player chose. The server seeds every dislodged unit with a default DISBAND
 * (`is_explicit: false`) so an unordered retreat disbands, but that is what happens if nobody
 * acts, not a choice, so the board must not show it as one (issue #257).
 */
export function isChosenDisband(order: Order | undefined): boolean {
  return order?.order_type === 'DISBAND' && order.is_explicit;
}

/**
 * Whether a build slot's WAIVE is the player's choice. The server waives every unordered slot,
 * so a non-explicit WAIVE is the default, shown as unordered like a default DISBAND.
 */
export function isChosenWaive(order: Order | undefined): boolean {
  return order?.order_type === 'WAIVE' && order.is_explicit;
}

/**
 * Whether a power has picked every disband it owes this winter (or owes none). Until it has, the
 * game may still take any unit it did not pick, so none of them is safe (#983).
 */
export function disbandsSettled(
  power: Power,
  builds: Record<Power, { count: number }> | null | undefined,
  orders: Record<string, Order>,
): boolean {
  const owed = -(builds?.[power]?.count ?? 0);
  if (!(owed > 0)) return true;
  const picked = Object.values(orders).filter(
    (o) => o.power === power && o.order_type === 'DISBAND',
  ).length;
  return picked >= owed;
}

/**
 * Whether a winter unit's Keep is lit: the player pressed it, or every disband owed has been
 * picked from the others. The server's default hold is not a choice while disbands are owed.
 */
export function isUnitKept(
  order: Order | undefined,
  settled: boolean,
): boolean {
  if (order?.order_type === 'DISBAND') return false;
  return settled || Boolean(order?.is_explicit);
}

/**
 * The colour of each kind of order, as theme tokens (`--order-*` in `styles/theme-default.css`),
 * so a theme package restyles the order cards without a code change.
 */
export const ORDER_COLOR = {
  hold: 'var(--order-hold)',
  move: 'var(--order-move)',
  support: 'var(--order-support)',
  convoy: 'var(--order-convoy)',
  build: 'var(--order-build)',
  retreat: 'var(--order-retreat)',
  disband: 'var(--order-disband)',
} as const;

export function formatOrderSummary(
  order: Order | undefined,
  provinces: Record<string, ProvinceInfo>,
  unitsByProvince: Record<string, Unit>,
): {
  verb: string;
  targetText: string;
  badgeColor: string;
  fullSymbolic: string;
} {
  if (!order || order.order_type === 'HOLD') {
    return {
      verb: 'HOLD',
      targetText: `Defending ${provinceName(provinces, order?.origin)}`,
      badgeColor: ORDER_COLOR.hold,
      fullSymbolic: `${order?.unit_type || 'A'} ${order?.origin || ''} HOLD`,
    };
  }

  // Picked in the sidebar but not finished: say so, rather than reading as a real order
  // (a SUPPORT with no unit and no target would otherwise look like a support-hold).
  if (order.order_type === 'MOVE' && !order.target) {
    return {
      verb: 'MOVE',
      targetText: 'Choose a destination',
      badgeColor: ORDER_COLOR.move,
      fullSymbolic: `${order.unit_type} ${order.origin} ──► ?`,
    };
  }
  if (order.order_type === 'SUPPORT' && !order.aux_unit_origin) {
    return {
      verb: 'SUPPORT',
      targetText: 'Choose a unit to support',
      badgeColor: ORDER_COLOR.support,
      fullSymbolic: `${order.unit_type} ${order.origin} S ?`,
    };
  }
  if (order.order_type === 'SUPPORT' && !order.target) {
    return {
      verb: 'SUPPORT',
      targetText: `Supports ${provinceName(provinces, order.aux_unit_origin)} → choose where`,
      badgeColor: ORDER_COLOR.support,
      fullSymbolic: `${order.unit_type} ${order.origin} S ${order.aux_unit_origin} ──► ?`,
    };
  }
  if (order.order_type === 'CONVOY' && !order.aux_unit_origin) {
    return {
      verb: 'CONVOY',
      targetText: 'Choose an army to convoy',
      badgeColor: ORDER_COLOR.convoy,
      fullSymbolic: `F ${order.origin} C ?`,
    };
  }
  if (order.order_type === 'CONVOY' && !order.target) {
    return {
      verb: 'CONVOY',
      targetText: `Convoys A ${provinceName(provinces, order.aux_unit_origin)} → choose where`,
      badgeColor: ORDER_COLOR.convoy,
      fullSymbolic: `F ${order.origin} C A ${order.aux_unit_origin} ──► ?`,
    };
  }

  if (order.order_type === 'MOVE') {
    const coastSuffix = order.target_coast ? ` (${order.target_coast})` : '';
    const convoySuffix = order.via_convoy ? ' [via Convoy]' : '';
    return {
      verb: 'MOVE',
      targetText: `→ ${provinceName(provinces, order.target)}${coastSuffix}${convoySuffix}`,
      badgeColor: ORDER_COLOR.move,
      fullSymbolic: `${order.unit_type} ${order.origin} ──► ${order.target || '?'}${coastSuffix}`,
    };
  }

  if (order.order_type === 'SUPPORT') {
    const supUnit = order.aux_unit_origin
      ? unitsByProvince[order.aux_unit_origin]
      : undefined;
    const uType = supUnit ? supUnit.unit_type : 'Unit';
    const isHoldSupport = order.aux_unit_origin === order.target;
    if (isHoldSupport) {
      return {
        verb: 'SUPPORT HOLD',
        targetText: `Supports ${uType} ${provinceName(provinces, order.aux_unit_origin)} (Hold)`,
        badgeColor: ORDER_COLOR.support,
        fullSymbolic: `${order.unit_type} ${order.origin} S ${uType} ${order.aux_unit_origin} H`,
      };
    }
    return {
      verb: 'SUPPORT MOVE',
      targetText: `Supports ${uType} ${provinceName(provinces, order.aux_unit_origin)} → ${provinceName(provinces, order.target)}`,
      badgeColor: ORDER_COLOR.support,
      fullSymbolic: `${order.unit_type} ${order.origin} S ${uType} ${order.aux_unit_origin} ──► ${order.target}`,
    };
  }

  if (order.order_type === 'CONVOY') {
    return {
      verb: 'CONVOY',
      targetText: `Convoys A ${provinceName(provinces, order.aux_unit_origin)} → ${provinceName(provinces, order.target)}`,
      badgeColor: ORDER_COLOR.convoy,
      fullSymbolic: `F ${order.origin} C A ${order.aux_unit_origin} ──► ${order.target}`,
    };
  }

  if (order.order_type === 'BUILD') {
    const cst = order.origin_coast || order.target_coast;
    const coastSuffix = order.unit_type === 'F' && cst ? ` (${cst})` : '';
    return {
      verb: 'BUILD',
      targetText: `Build ${unitTypeName(order.unit_type)} in ${provinceName(provinces, order.origin)}${coastSuffix}`,
      badgeColor: ORDER_COLOR.build,
      fullSymbolic: `+ ${order.unit_type} ${order.origin}${coastSuffix} BUILD`,
    };
  }

  if (order.order_type === 'DISBAND' && !isChosenDisband(order)) {
    // The server's default for a dislodged unit nobody has ordered yet (issue #257).
    return {
      verb: 'NO ORDER',
      targetText: 'Disbands unless it retreats',
      badgeColor: ORDER_COLOR.retreat,
      fullSymbolic: `${order.unit_type} ${order.origin} (dislodged, unordered)`,
    };
  }

  if (order.order_type === 'DISBAND') {
    return {
      verb: 'DISBAND',
      targetText: `Disband ${unitTypeName(order.unit_type)} in ${provinceName(provinces, order.origin)}`,
      badgeColor: ORDER_COLOR.disband,
      fullSymbolic: `- ${order.unit_type} ${order.origin} DISBAND`,
    };
  }

  if (order.order_type === 'WAIVE') {
    return {
      verb: 'WAIVE',
      targetText: `Waive build in ${provinceName(provinces, order.origin)}`,
      badgeColor: ORDER_COLOR.hold,
      fullSymbolic: `WAIVE ${order.origin}`,
    };
  }

  if (order.order_type === 'RETREAT' && !order.target) {
    return {
      verb: 'RETREAT',
      targetText: 'Choose a destination',
      badgeColor: ORDER_COLOR.retreat,
      fullSymbolic: `${order.unit_type} ${order.origin} R ?`,
    };
  }

  if (
    order.order_type === 'RETREAT' &&
    order.unit_type === 'F' &&
    order.target &&
    provinces[order.target]?.coasts?.length &&
    !order.target_coast
  ) {
    return {
      verb: 'RETREAT',
      targetText: `Retreat → ${provinceName(provinces, order.target)} (choose coast)`,
      badgeColor: ORDER_COLOR.retreat,
      fullSymbolic: `RETREAT ${order.unit_type} ${order.origin} ──► ${order.target}/?`,
    };
  }

  if (order.order_type === 'RETREAT') {
    const coastSuffix = order.target_coast ? ` (${order.target_coast})` : '';
    return {
      verb: 'RETREAT',
      targetText: `Retreat → ${provinceName(provinces, order.target)}${coastSuffix}`,
      badgeColor: ORDER_COLOR.retreat,
      fullSymbolic: `RETREAT ${order.unit_type} ${order.origin} ──► ${order.target}${coastSuffix}`,
    };
  }

  return {
    verb: 'HOLD',
    targetText: 'Holding',
    badgeColor: ORDER_COLOR.hold,
    fullSymbolic: 'HOLD',
  };
}

export interface ConsensusStatusInfo {
  isWaitingForPlayers: boolean;
  title: string;
  description: string;
}

export function getConsensusStatusInfo({
  isMultiplayer,
  lobbyStatus,
  participants,
  surrenderedPowers = [],
  requiredPowers,
  finalizedPowers,
  isGameCreator,
  gameOver,
}: {
  isMultiplayer: boolean;
  lobbyStatus?: string;
  participants?: Record<string, GameParticipant>;
  surrenderedPowers?: Power[];
  requiredPowers: Power[];
  finalizedPowers: Power[];
  isGameCreator: boolean;
  gameOver: boolean;
}): ConsensusStatusInfo {
  const activeEnvoys = participants
    ? Object.values(participants).filter(
        (p) => !surrenderedPowers.includes(p.power),
      )
    : [];

  const isWaitingForPlayers =
    isMultiplayer && (lobbyStatus === 'waiting' || activeEnvoys.length < 2);

  const totalRequiredCount = requiredPowers.length;
  const finalizedCount = requiredPowers.filter((p) =>
    finalizedPowers.includes(p),
  ).length;
  const missingPowers = requiredPowers.filter(
    (p) => !finalizedPowers.includes(p),
  );

  if (gameOver) {
    return {
      isWaitingForPlayers,
      title: 'Campaign Finished',
      description: 'Hostilities concluded.',
    };
  }

  if (totalRequiredCount === 0) {
    return {
      isWaitingForPlayers,
      title: 'Waiting for Players',
      description:
        'No active envoys have claimed powers with active units yet.',
    };
  }

  if (isWaitingForPlayers) {
    const isReady = missingPowers.length === 0;
    const title = isReady
      ? 'Orders Locked • Waiting for Players (1/2 min)'
      : `Lobby: Waiting for Players (${totalRequiredCount}/2 min)`;
    const description = !isReady
      ? 'Multiplayer campaigns require at least 2 players to auto-resolve turns. Orders can be prepared and finalized while waiting for opponents.'
      : isGameCreator
        ? 'Your orders are locked. Auto-resolution begins once 2+ players join. As host, you can use Administrator → Resolve Turn to advance now without waiting.'
        : 'Your orders are locked. Auto-resolution begins once 2+ players join. Waiting for opponents to join or the host to advance.';

    return {
      isWaitingForPlayers: true,
      title,
      description,
    };
  }

  // Active multiplayer match (2+ players)
  if (missingPowers.length > 0) {
    return {
      isWaitingForPlayers: false,
      title: `Resolution Progress: ${finalizedCount}/${totalRequiredCount} Finalized`,
      description: `Waiting on: ${formatPowerList(missingPowers)}`,
    };
  }

  return {
    isWaitingForPlayers: false,
    title: `Consensus Reached (${totalRequiredCount}/${totalRequiredCount})`,
    description: 'All required powers finalized! Resolving phase...',
  };
}
