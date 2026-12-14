import { describe, expect, it } from 'vitest';
import type {
  GameParticipant,
  Order,
  Power,
  ProvinceInfo,
  Unit,
} from '../types/diplomacy';
import {
  canUnitSupportInto,
  formatOrderSummary,
  getActiveOrderButton,
  getConsensusStatusInfo,
  getReachableDestinations,
  getValidRetreatDestinations,
  isOrderIncomplete,
  splitProvinceCode,
} from './orderHelpers';

describe('splitProvinceCode', () => {
  it('parses base province without coast', () => {
    expect(splitProvinceCode('bur')).toEqual({ base: 'BUR', coast: null });
    expect(splitProvinceCode('PAR')).toEqual({ base: 'PAR', coast: null });
  });

  it('parses province with coast', () => {
    expect(splitProvinceCode('spa/nc')).toEqual({ base: 'SPA', coast: 'NC' });
    expect(splitProvinceCode('STP/SC')).toEqual({ base: 'STP', coast: 'SC' });
    expect(splitProvinceCode('bul/ec')).toEqual({ base: 'BUL', coast: 'EC' });
  });
});

describe('getActiveOrderButton', () => {
  const holdOrder = (isExplicit: boolean) =>
    ({ order_type: 'HOLD', is_explicit: isExplicit }) as Order;

  it('defaults to Move, including for a default hold the player never chose', () => {
    expect(getActiveOrderButton('MOVE', undefined, false)).toBe('MOVE');
    expect(getActiveOrderButton('MOVE', holdOrder(false), false)).toBe('MOVE');
  });

  it('shows a saved Hold when the menu opens', () => {
    expect(getActiveOrderButton('MOVE', holdOrder(true), false)).toBe('HOLD');
  });

  it('lets a chosen mode replace a saved Hold', () => {
    expect(getActiveOrderButton('MOVE', holdOrder(true), true)).toBe('MOVE');
    expect(
      getActiveOrderButton('SUPPORT_PICK_UNIT', holdOrder(true), false),
    ).toBe('SUPPORT');
    expect(
      getActiveOrderButton('SUPPORT_PICK_TARGET', holdOrder(true), false),
    ).toBe('SUPPORT');
    expect(
      getActiveOrderButton('CONVOY_PICK_ARMY', holdOrder(true), false),
    ).toBe('CONVOY');
    expect(
      getActiveOrderButton('CONVOY_PICK_TARGET', holdOrder(true), false),
    ).toBe('CONVOY');
  });
});

describe('getReachableDestinations and canUnitSupportInto', () => {
  const mockProvinces: Record<string, ProvinceInfo> = {
    PAR: {
      id: 'PAR',
      name: 'Paris',
      type: 'LAND',
      is_supply_center: true,
      home_power: 'FRANCE',
      coasts: [],
      army_adj: ['BRE', 'BUR', 'GAS', 'PIC'],
      fleet_adj: {},
    },
    BRE: {
      id: 'BRE',
      name: 'Brest',
      type: 'COAST',
      is_supply_center: true,
      home_power: 'FRANCE',
      coasts: [],
      army_adj: ['ENG', 'GAS', 'PAR', 'PIC'],
      fleet_adj: {
        '': ['ENG', 'GAS', 'MAO', 'PIC'],
      },
    },
    SPA: {
      id: 'SPA',
      name: 'Spain',
      type: 'COAST',
      is_supply_center: true,
      home_power: null,
      coasts: ['NC', 'SC'],
      army_adj: ['GAS', 'MAR', 'POR'],
      fleet_adj: {
        NC: ['GAS', 'MAO', 'POR'],
        SC: ['GOL', 'LYO', 'MAO', 'MAR', 'POR', 'WES'],
      },
    },
    MAO: {
      id: 'MAO',
      name: 'Mid-Atlantic Ocean',
      type: 'SEA',
      is_supply_center: false,
      home_power: null,
      coasts: [],
      army_adj: [],
      fleet_adj: {
        '': [
          'BRE',
          'ENG',
          'GAS',
          'IRI',
          'NAO',
          'POR',
          'SPA/NC',
          'SPA/SC',
          'WES',
        ],
      },
    },
  };

  it('calculates reachable destinations for an army', () => {
    const army: Unit = {
      id: 'FRA_A_PAR',
      power: 'FRANCE',
      unit_type: 'A',
      province: 'PAR',
      coast: null,
    };
    const reachable = getReachableDestinations(army, mockProvinces);
    expect(reachable.map((r) => r.province).sort()).toEqual(
      ['BRE', 'BUR', 'GAS', 'PIC'].sort(),
    );
    expect(canUnitSupportInto(army, 'BUR', mockProvinces)).toBe(true);
    expect(canUnitSupportInto(army, 'MAO', mockProvinces)).toBe(false);
  });

  it('calculates reachable destinations for a coastal fleet', () => {
    const fleet: Unit = {
      id: 'FRA_F_BRE',
      power: 'FRANCE',
      unit_type: 'F',
      province: 'BRE',
      coast: null,
    };
    const reachable = getReachableDestinations(fleet, mockProvinces);
    expect(reachable.map((r) => r.province).sort()).toEqual(
      ['ENG', 'GAS', 'MAO', 'PIC'].sort(),
    );
    expect(canUnitSupportInto(fleet, 'MAO', mockProvinces)).toBe(true);
    expect(canUnitSupportInto(fleet, 'PAR', mockProvinces)).toBe(false);
  });

  it('calculates split coast destinations for fleet in MAO moving to Spain', () => {
    const fleetMao: Unit = {
      id: 'FRA_F_MAO',
      power: 'FRANCE',
      unit_type: 'F',
      province: 'MAO',
      coast: null,
    };
    const reachable = getReachableDestinations(fleetMao, mockProvinces);
    const spaEntry = reachable.find((r) => r.province === 'SPA');
    expect(spaEntry).toBeDefined();
    expect(spaEntry?.coasts.sort()).toEqual(['NC', 'SC']);
  });
});

describe('formatOrderSummary', () => {
  const mockProvinces: Record<string, ProvinceInfo> = {
    PAR: {
      id: 'PAR',
      name: 'Paris',
      type: 'LAND',
      is_supply_center: true,
      home_power: 'FRANCE',
      coasts: [],
      army_adj: [],
      fleet_adj: {},
    },
    BUR: {
      id: 'BUR',
      name: 'Burgundy',
      type: 'LAND',
      is_supply_center: false,
      home_power: null,
      coasts: [],
      army_adj: [],
      fleet_adj: {},
    },
    MAR: {
      id: 'MAR',
      name: 'Marseilles',
      type: 'COAST',
      is_supply_center: true,
      home_power: 'FRANCE',
      coasts: [],
      army_adj: [],
      fleet_adj: {},
    },
    SPA: {
      id: 'SPA',
      name: 'Spain',
      type: 'COAST',
      is_supply_center: true,
      home_power: null,
      coasts: ['NC', 'SC'],
      army_adj: [],
      fleet_adj: {},
    },
    MAO: {
      id: 'MAO',
      name: 'Mid-Atlantic Ocean',
      type: 'SEA',
      is_supply_center: false,
      home_power: null,
      coasts: [],
      army_adj: [],
      fleet_adj: {},
    },
  };

  const unitsByProv: Record<string, Unit> = {
    PAR: {
      id: 'FRA_A_PAR',
      power: 'FRANCE',
      unit_type: 'A',
      province: 'PAR',
      coast: null,
    },
    MAR: {
      id: 'FRA_A_MAR',
      power: 'FRANCE',
      unit_type: 'A',
      province: 'MAR',
      coast: null,
    },
  };

  it('formats HOLD order', () => {
    const order: Order = {
      unit_id: 'FRA_A_PAR',
      power: 'FRANCE',
      unit_type: 'A',
      origin: 'PAR',
      order_type: 'HOLD',
      via_convoy: false,
      is_explicit: true,
    };
    const summary = formatOrderSummary(order, mockProvinces, unitsByProv);
    expect(summary.verb).toBe('HOLD');
    expect(summary.targetText).toContain('Defending Paris');
    expect(summary.badgeColor).toBe('var(--order-hold)');
  });

  it('says an unfinished MOVE, SUPPORT or CONVOY is waiting for a choice, not a real order', () => {
    const base = {
      unit_id: 'FRA_A_PAR',
      power: 'FRANCE' as const,
      unit_type: 'A' as const,
      origin: 'PAR',
      via_convoy: false,
      is_explicit: true,
    };
    const move = formatOrderSummary(
      { ...base, order_type: 'MOVE', target: null },
      mockProvinces,
      unitsByProv,
    );
    expect(move.targetText).toBe('Choose a destination');
    // A SUPPORT with neither unit nor target used to read as a support-hold (null === null).
    const support = formatOrderSummary(
      { ...base, order_type: 'SUPPORT', aux_unit_origin: null, target: null },
      mockProvinces,
      unitsByProv,
    );
    expect(support.verb).toBe('SUPPORT');
    expect(support.targetText).toBe('Choose a unit to support');
    const convoy = formatOrderSummary(
      { ...base, order_type: 'CONVOY', aux_unit_origin: null, target: null },
      mockProvinces,
      unitsByProv,
    );
    expect(convoy.targetText).toBe('Choose an army to convoy');
  });

  it('formats MOVE order with coast and convoy flag', () => {
    const order: Order = {
      unit_id: 'FRA_A_PAR',
      power: 'FRANCE',
      unit_type: 'A',
      origin: 'PAR',
      order_type: 'MOVE',
      target: 'SPA',
      target_coast: 'SC',
      via_convoy: true,
      is_explicit: true,
    };
    const summary = formatOrderSummary(order, mockProvinces, unitsByProv);
    expect(summary.verb).toBe('MOVE');
    expect(summary.targetText).toBe('→ Spain (SC) [via Convoy]');
    expect(summary.fullSymbolic).toContain('PAR ──► SPA (SC)');
  });

  it('formats SUPPORT HOLD order', () => {
    const order: Order = {
      unit_id: 'FRA_A_MAR',
      power: 'FRANCE',
      unit_type: 'A',
      origin: 'MAR',
      order_type: 'SUPPORT',
      aux_unit_origin: 'PAR',
      target: 'PAR',
      via_convoy: false,
      is_explicit: true,
    };
    const summary = formatOrderSummary(order, mockProvinces, unitsByProv);
    expect(summary.verb).toBe('SUPPORT HOLD');
    expect(summary.targetText).toBe('Supports A Paris (Hold)');
  });

  it('formats SUPPORT MOVE order', () => {
    const order: Order = {
      unit_id: 'FRA_A_MAR',
      power: 'FRANCE',
      unit_type: 'A',
      origin: 'MAR',
      order_type: 'SUPPORT',
      aux_unit_origin: 'PAR',
      target: 'BUR',
      via_convoy: false,
      is_explicit: true,
    };
    const summary = formatOrderSummary(order, mockProvinces, unitsByProv);
    expect(summary.verb).toBe('SUPPORT MOVE');
    expect(summary.targetText).toBe('Supports A Paris → Burgundy');
  });

  it('formats CONVOY order', () => {
    const order: Order = {
      unit_id: 'FRA_F_MAO',
      power: 'FRANCE',
      unit_type: 'F',
      origin: 'MAO',
      order_type: 'CONVOY',
      aux_unit_origin: 'PAR',
      target: 'SPA',
      via_convoy: false,
      is_explicit: true,
    };
    const summary = formatOrderSummary(order, mockProvinces, unitsByProv);
    expect(summary.verb).toBe('CONVOY');
    expect(summary.targetText).toBe('Convoys A Paris → Spain');
  });

  it('formats BUILD, DISBAND, WAIVE, and RETREAT orders', () => {
    const buildOrder: Order = {
      unit_id: 'BUILD_FRANCE_PAR',
      power: 'FRANCE',
      unit_type: 'A',
      origin: 'PAR',
      order_type: 'BUILD',
      via_convoy: false,
      is_explicit: true,
    };
    expect(
      formatOrderSummary(buildOrder, mockProvinces, unitsByProv).verb,
    ).toBe('BUILD');

    const disbandOrder: Order = {
      unit_id: 'DISBAND_FRANCE_PAR',
      power: 'FRANCE',
      unit_type: 'A',
      origin: 'PAR',
      order_type: 'DISBAND',
      via_convoy: false,
      is_explicit: true,
    };
    expect(
      formatOrderSummary(disbandOrder, mockProvinces, unitsByProv).verb,
    ).toBe('DISBAND');
    // The server's default for an unordered dislodged unit is not shown as a choice (#257).
    expect(
      formatOrderSummary(
        { ...disbandOrder, is_explicit: false },
        mockProvinces,
        unitsByProv,
      ).verb,
    ).toBe('NO ORDER');

    const waiveOrder: Order = {
      unit_id: 'WAIVE_FRANCE_PAR',
      power: 'FRANCE',
      unit_type: 'A',
      origin: 'PAR',
      order_type: 'WAIVE',
      via_convoy: false,
      is_explicit: true,
    };
    expect(
      formatOrderSummary(waiveOrder, mockProvinces, unitsByProv).verb,
    ).toBe('WAIVE');

    const retreatOrder: Order = {
      unit_id: 'FRA_A_PAR',
      power: 'FRANCE',
      unit_type: 'A',
      origin: 'PAR',
      order_type: 'RETREAT',
      target: 'BUR',
      via_convoy: false,
      is_explicit: true,
    };
    expect(
      formatOrderSummary(retreatOrder, mockProvinces, unitsByProv).verb,
    ).toBe('RETREAT');

    const unit: Unit = {
      id: 'GER_A_BUR',
      power: 'GERMANY',
      unit_type: 'A',
      province: 'BUR',
      coast: null,
      is_dislodged: true,
    };
    const retreats = {
      GERMANY: {
        'A BUR': ['MUN', 'RUH', 'GAS'],
      },
    };
    const dests = getValidRetreatDestinations(unit, retreats, mockProvinces);
    expect(dests.map((d) => d.province)).toEqual(['MUN', 'RUH', 'GAS']);
  });
});

describe('getConsensusStatusInfo', () => {
  const francePart: GameParticipant = {
    user_id: 'usr_fra',
    display_name: 'Napoleon',
    power: 'FRANCE' as Power,
    joined_at: '2026-01-01T00:00:00Z',
  };

  const englandPart: GameParticipant = {
    user_id: 'usr_eng',
    display_name: 'Churchill',
    power: 'ENGLAND' as Power,
    joined_at: '2026-01-01T00:00:00Z',
  };

  it('shows waiting lobby state when single player has not finalized orders', () => {
    const info = getConsensusStatusInfo({
      isMultiplayer: true,
      lobbyStatus: 'waiting',
      participants: { FRANCE: francePart },
      requiredPowers: ['FRANCE' as Power],
      finalizedPowers: [],
      isGameCreator: true,
      gameOver: false,
    });

    expect(info.isWaitingForPlayers).toBe(true);
    expect(info.title).toContain('Lobby: Waiting for Players');
    expect(info.title).toContain('1/2 min');
  });

  it('shows orders locked and host solo advance guidance when single player has finalized', () => {
    const info = getConsensusStatusInfo({
      isMultiplayer: true,
      lobbyStatus: 'waiting',
      participants: { FRANCE: francePart },
      requiredPowers: ['FRANCE' as Power],
      finalizedPowers: ['FRANCE' as Power],
      isGameCreator: true,
      gameOver: false,
    });

    expect(info.isWaitingForPlayers).toBe(true);
    expect(info.title).toBe('Orders Locked • Waiting for Players (1/2 min)');
    expect(info.description).toContain('Administrator → Resolve Turn');
  });

  it('displays waiting on missing powers in active multiplayer match', () => {
    const info = getConsensusStatusInfo({
      isMultiplayer: true,
      lobbyStatus: 'active',
      participants: { FRANCE: francePart, ENGLAND: englandPart },
      requiredPowers: ['FRANCE' as Power, 'ENGLAND' as Power],
      finalizedPowers: ['FRANCE' as Power],
      isGameCreator: false,
      gameOver: false,
    });

    expect(info.isWaitingForPlayers).toBe(false);
    expect(info.title).toBe('Resolution Progress: 1/2 Finalized');
    expect(info.description).toContain('England');
  });

  it('displays consensus reached when all required powers finalize in active match', () => {
    const info = getConsensusStatusInfo({
      isMultiplayer: true,
      lobbyStatus: 'active',
      participants: { FRANCE: francePart, ENGLAND: englandPart },
      requiredPowers: ['FRANCE' as Power, 'ENGLAND' as Power],
      finalizedPowers: ['FRANCE' as Power, 'ENGLAND' as Power],
      isGameCreator: true,
      gameOver: false,
    });

    expect(info.isWaitingForPlayers).toBe(false);
    expect(info.title).toBe('Consensus Reached (2/2)');
    expect(info.description).toContain('Resolving phase...');
  });

  it('handles game over state', () => {
    const info = getConsensusStatusInfo({
      isMultiplayer: true,
      lobbyStatus: 'active',
      participants: { FRANCE: francePart, ENGLAND: englandPart },
      requiredPowers: ['FRANCE' as Power, 'ENGLAND' as Power],
      finalizedPowers: ['FRANCE' as Power, 'ENGLAND' as Power],
      isGameCreator: true,
      gameOver: true,
    });

    expect(info.title).toBe('Campaign Finished');
    expect(info.description).toBe('Hostilities concluded.');
  });
});

describe('isOrderIncomplete for retreats', () => {
  const spaProvince = {
    SPA: {
      id: 'SPA',
      name: 'Spain',
      type: 'COAST' as const,
      is_supply_center: true,
      home_power: null,
      coasts: ['NC', 'SC'],
      army_adj: [],
      fleet_adj: {},
    },
    GAS: {
      id: 'GAS',
      name: 'Gascony',
      type: 'COAST' as const,
      is_supply_center: false,
      home_power: 'FRANCE',
      coasts: [],
      army_adj: [],
      fleet_adj: {},
    },
  };

  it('treats a retreat with no target as incomplete', () => {
    expect(
      isOrderIncomplete({
        unit_id: 'FRA_F_MAO',
        power: 'FRANCE',
        unit_type: 'F',
        origin: 'MAO',
        order_type: 'RETREAT',
        target: null,
        target_coast: null,
        via_convoy: false,
        is_explicit: true,
      }),
    ).toBe(true);
  });

  it('treats a coastless fleet retreat to a split-coast province as incomplete', () => {
    expect(
      isOrderIncomplete(
        {
          unit_id: 'FRA_F_MAO',
          power: 'FRANCE',
          unit_type: 'F',
          origin: 'MAO',
          order_type: 'RETREAT',
          target: 'SPA',
          target_coast: null,
          via_convoy: false,
          is_explicit: true,
        },
        spaProvince,
      ),
    ).toBe(true);
  });

  it('treats a coast-qualified fleet retreat and army retreat as complete', () => {
    expect(
      isOrderIncomplete(
        {
          unit_id: 'FRA_F_MAO',
          power: 'FRANCE',
          unit_type: 'F',
          origin: 'MAO',
          order_type: 'RETREAT',
          target: 'SPA',
          target_coast: 'NC',
          via_convoy: false,
          is_explicit: true,
        },
        spaProvince,
      ),
    ).toBe(false);

    expect(
      isOrderIncomplete(
        {
          unit_id: 'FRA_A_GAS',
          power: 'FRANCE',
          unit_type: 'A',
          origin: 'GAS',
          order_type: 'RETREAT',
          target: 'SPA',
          target_coast: null,
          via_convoy: false,
          is_explicit: true,
        },
        spaProvince,
      ),
    ).toBe(false);
  });
});
