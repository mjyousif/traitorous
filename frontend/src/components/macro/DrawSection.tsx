import { Check, Clock, Handshake } from 'lucide-react';
import type React from 'react';
import { getPowerMeta } from '../../map/mapPackStore';
import type { DrawProposal, Power } from '../../types/diplomacy';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { PowerFlag } from '../ui/PowerFlag';
import styles from './DrawSection.module.css';

export interface DrawSectionProps {
  /** The player's own seat, or null for someone watching. */
  seatPower: Power | null;
  /** The draw on the table for the turn being played. */
  proposal: DrawProposal | null;
  /** Supply centers per power. */
  centers: Partial<Record<Power, number>>;
  /**
   * The powers with a vote: seated, not surrendered and still in the game. A draw is shared by
   * all of them and ends the game only once every one has accepted.
   */
  remainingPowers: Power[];
  /** Whether the player may propose one now (a live match, their seat still playing). */
  canPropose: boolean;
  busy?: boolean;
  error?: string | null;
  onPropose: () => void;
  onAccept: () => void;
  onDecline: () => void;
}

export const drawPowerName = (power: Power) => getPowerMeta(power).shortName;

/** The members of a proposed draw who have not accepted it yet. */
export const drawStillToAnswer = (proposal: DrawProposal): Power[] =>
  proposal.powers.filter((p) => !proposal.accepted.includes(p));

/** "France", "France and England", "France, England and Turkey". */
export const listPowerNames = (powers: Power[]): string => {
  const names = powers.map(drawPowerName);
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
};

export interface DrawCountryListProps {
  proposal: DrawProposal | null;
  centers: Partial<Record<Power, number>>;
  remainingPowers: Power[];
  error?: string | null;
}

/**
 * The powers a draw needs: before a proposal, every power still in the game; once one is on the
 * table, its members with who has accepted and who still has to answer.
 */
export const DrawCountryList: React.FC<DrawCountryListProps> = ({
  proposal,
  centers,
  remainingPowers,
  error,
}) => {
  const powers = proposal ? proposal.powers : remainingPowers;
  const waiting = proposal ? drawStillToAnswer(proposal) : [];
  return (
    <div className={styles.drawSection} data-testid="draw-section">
      <ul
        className={styles.memberList}
        aria-label={proposal ? 'Powers in the draw' : 'Powers that must agree'}
      >
        {powers.map((power) => {
          const yes = Boolean(proposal?.accepted.includes(power));
          return (
            <li key={power}>
              <Card
                density="list"
                className={styles.memberCard}
                data-static="true"
                data-accepted={yes ? 'true' : undefined}
                data-testid={`draw-member-${power}`}
              >
                <div className={styles.memberRow}>
                  <PowerFlag power={power} width={18} height={12} />
                  <span className={styles.memberName}>
                    {drawPowerName(power)}
                  </span>
                  <span className={styles.memberCenters}>
                    {centers[power] ?? 0} SC
                  </span>
                  {proposal &&
                    (yes ? (
                      <Check
                        size={14}
                        className={styles.acceptedIcon}
                        aria-label="Accepted"
                      />
                    ) : (
                      <Clock
                        size={14}
                        className={styles.waitingIcon}
                        aria-label="Waiting"
                      />
                    ))}
                </div>
              </Card>
            </li>
          );
        })}
      </ul>
      {proposal && waiting.length > 0 && (
        <p className={styles.total} data-testid="draw-waiting">
          Waiting on {listPowerNames(waiting)}
        </p>
      )}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </div>
  );
};

/** The explanation over the Draw panel: unanimity, and what a proposal is waiting for. */
export const DrawDescription: React.FC<{ proposal: DrawProposal | null }> = ({
  proposal,
}) =>
  proposal ? (
    <p className={styles.drawHeaderDesc} data-testid="draw-description">
      <strong>{drawPowerName(proposal.proposer)}</strong> has proposed a draw
      shared by every power still in the game. It ends the game only once all of
      them accept; any one can decline. Draws count separately from wins in your
      stats.
    </p>
  ) : (
    <p className={styles.drawHeaderDesc} data-testid="draw-description">
      A draw is shared by every power still in the game and ends it only once
      all of them accept. Any one of them can decline. Powers that surrendered
      or were eliminated have no vote.
    </p>
  );

export interface DrawFooterProps {
  seatPower: Power | null;
  proposal: DrawProposal | null;
  /** Whether there are enough powers still in the game (two) to share a draw. */
  canSubmit: boolean;
  busy: boolean;
  onSubmit: () => void;
  onAccept: () => void;
  onDecline: () => void;
}

/** Bottom footer actions for proposing, accepting, declining, or withdrawing a draw. */
export const DrawFooter: React.FC<DrawFooterProps> = ({
  seatPower,
  proposal,
  canSubmit,
  busy,
  onSubmit,
  onAccept,
  onDecline,
}) => {
  if (!proposal) {
    return (
      <Button
        variant={canSubmit ? 'confirm' : 'neutral'}
        size="footer"
        disabled={busy || !canSubmit || !seatPower}
        data-testid="draw-submit-btn"
        onClick={onSubmit}
      >
        <Handshake size={15} aria-hidden="true" />
        <span>Propose draw</span>
      </Button>
    );
  }

  const member = Boolean(seatPower && proposal.powers.includes(seatPower));
  const accepted = Boolean(seatPower && proposal.accepted.includes(seatPower));
  if (!member) return null;

  return (
    <div className={styles.footerBtnRow}>
      {!accepted && (
        <Button
          variant="confirm"
          size="footer"
          disabled={busy}
          data-testid="draw-accept-btn"
          onClick={onAccept}
        >
          Accept draw
        </Button>
      )}
      <Button
        variant="danger-soft"
        size="footer"
        disabled={busy}
        data-testid="draw-decline-btn"
        onClick={onDecline}
      >
        {accepted ? 'Withdraw' : 'Decline'}
      </Button>
    </div>
  );
};

/**
 * Standalone DrawSection used by unit tests (combines DrawCountryList and DrawFooter).
 */
export const DrawSection: React.FC<DrawSectionProps> = ({
  seatPower,
  proposal,
  centers,
  remainingPowers,
  busy = false,
  error,
  onPropose,
  onAccept,
  onDecline,
}) => (
  <>
    <DrawDescription proposal={proposal} />
    <DrawCountryList
      proposal={proposal}
      centers={centers}
      remainingPowers={remainingPowers}
      error={error}
    />
    <DrawFooter
      seatPower={seatPower}
      proposal={proposal}
      canSubmit={remainingPowers.length >= 2}
      busy={busy}
      onSubmit={onPropose}
      onAccept={onAccept}
      onDecline={onDecline}
    />
  </>
);
