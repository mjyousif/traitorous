import type {
  GameState,
  MultiplayerGameSummary,
  Power,
  ProvinceInfo,
} from '../../../types/diplomacy';
import { pressReopens } from '../../../utils/quietPhases';
import { turnLabel } from '../../../utils/timerHelpers';
import type { PressSectionProps } from '../PressSection';
import type { PressDrawContext } from './PressDrawCard';
import type { PressAdminContext } from './PressEventCard';
import type { PastTurnOpener } from './PressSuggestionCard';

export interface PressSectionInput {
  /** The match whose press is shown; null where there is none (a sandbox). */
  gameId: string | null;
  /** The player's seat; null while watching. */
  seatPower: Power | null;
  gameState: GameState;
  provinces: Record<string, ProvinceInfo>;
  summary: MultiplayerGameSummary | null;
  gameOver: boolean;
  /** The live turn is on the board (no sandbox, Edit Board or past turn), so moves can be suggested. */
  liveBoard: boolean;
  onHighlightProvinces: (ids: string[]) => void;
  onProvincePicked?: () => void;
  draw?: PressDrawContext;
  admin?: PressAdminContext;
  pastTurns?: PastTurnOpener;
}

/** What the Press section, the phone Press sheet and the drawer are drawn from. */
export function buildPressSectionProps(
  input: PressSectionInput,
): Omit<PressSectionProps, 'visible' | 'variant'> | undefined {
  const { gameId, seatPower, gameState, gameOver } = input;
  if (!gameId) return undefined;
  const turn = turnLabel(gameState);
  const quietUntil = gameOver ? null : pressReopens(gameState);
  return {
    gameId,
    power: seatPower,
    surrendered: seatPower
      ? (gameState.surrendered_powers ?? []).includes(seatPower)
      : false,
    provinces: input.provinces,
    units: gameState.units,
    participants: input.summary?.participants,
    drawnSeats: gameState.rules?.assignment === 'random',
    turn,
    // Orders can be suggested, shown and taken while the live turn is on the board.
    suggestTurn: !gameOver && !quietUntil && input.liveBoard ? turn : null,
    pressRule: gameState.rules?.press ?? 'full',
    quietUntil,
    gameOver,
    onHighlightProvinces: input.onHighlightProvinces,
    onProvincePicked: input.onProvincePicked,
    draw: input.draw,
    admin: input.admin,
    pastTurns: input.pastTurns,
  };
}
