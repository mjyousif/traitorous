import type { Power, ProvinceInfo } from '../types/diplomacy';
import type { UnitLoss, UnitLossReason } from '../types/unitLoss';
import { provinceName, unitTypeName } from './turnFormat';

const WHAT_HAPPENED: Record<UnitLossReason, string> = {
  no_retreat: 'had no retreat and was destroyed',
  retreat_failed: 'could not complete its retreat and was disbanded',
  no_order: 'was not ordered to retreat and was disbanded',
  winter: 'was disbanded by the game, as you left a disband unpicked',
};

export function lossesOf(
  losses: UnitLoss[] | undefined,
  power: Power | null,
): UnitLoss[] {
  return losses?.filter((loss) => loss.power === power) ?? [];
}

/** One loss told to the player it happened to: "Your fleet in Brest had no retreat and …". */
export function describeLoss(
  loss: UnitLoss,
  provinces: Record<string, ProvinceInfo> | undefined,
): string {
  const unit = unitTypeName(loss.unit_type).toLowerCase();
  return `Your ${unit} in ${provinceName(provinces, loss.province)} ${WHAT_HAPPENED[loss.reason]}.`;
}

/** Every loss in one line, short enough for a toast. Empty when nothing was lost. */
export function summarizeLosses(
  losses: UnitLoss[],
  provinces: Record<string, ProvinceInfo> | undefined,
): string {
  if (losses.length === 0) return '';
  if (losses.length === 1) return describeLoss(losses[0], provinces);
  const places = losses.map((loss) => provinceName(provinces, loss.province));
  return `You lost ${losses.length} units: ${places.join(', ')}.`;
}
