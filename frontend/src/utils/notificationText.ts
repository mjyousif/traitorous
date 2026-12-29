import type { AppNotification } from '../types/notifications';
import { formatDeadline } from './timerHelpers';

/** What a notice says, built only from what it carries (#683). */
export interface NotificationText {
  title: string;
  detail: string;
}

function phaseDue(turn: string): string {
  const [season, year, phase] = turn.split(' ');
  if (!season || !year) return `${turn} orders`;
  if (phase === 'Retreats') return `${season} ${year} retreats`;
  if (phase === 'Adjustments') return `${season} ${year} builds`;
  return `${season} ${year} orders`;
}

function formatPowerList(names: string[]): string {
  if (names.length === 0) return '';
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`;
}

export function notificationText(
  notice: AppNotification,
  now: Date = new Date(),
): NotificationText {
  const match = notice.game_name || 'Your match';
  if (notice.kind === 'game_over') {
    if (notice.winner_name) {
      return {
        title: `${match}: the game is over`,
        detail: notice.end_year
          ? `${notice.winner_name} has won: the most centers at the end year, ${notice.end_year}.`
          : `${notice.winner_name} has won in ${notice.turn}.`,
      };
    }
    const drawPowers = notice.draw_powers ?? [];
    if (notice.end_year) {
      return {
        title: `${match}: the game is over`,
        detail: `Draw between ${formatPowerList(drawPowers)}: tied for the most centers at the end year, ${notice.end_year}.`,
      };
    }
    return {
      title: `${match}: draw agreed`,
      detail:
        drawPowers.length > 0
          ? `Agreed draw between ${formatPowerList(drawPowers)} in ${notice.turn}.`
          : `The match ended in a draw in ${notice.turn}.`,
    };
  }
  const due = phaseDue(notice.turn);
  const by =
    notice.deadline !== null
      ? ` Due ${formatDeadline(new Date(notice.deadline * 1000), now)}.`
      : '';
  return {
    title: `${match}: ${due} due`,
    detail: `${notice.power_name || 'Your power'} must act.${by}`,
  };
}
