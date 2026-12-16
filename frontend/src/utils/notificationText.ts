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

export function notificationText(
  notice: AppNotification,
  now: Date = new Date(),
): NotificationText {
  const match = notice.game_name || 'Your match';
  if (notice.kind === 'game_over') {
    return {
      title: `${match}: the game is over`,
      detail: notice.winner_name
        ? `${notice.winner_name} has won in ${notice.turn}.`
        : `The match ended in ${notice.turn}.`,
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
