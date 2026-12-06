import { Check, Clock, Handshake } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { getPowerMeta } from '../../map/mapPackStore';
import type { DrawProposal, Power } from '../../types/diplomacy';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { PowerFlag } from '../ui/PowerFlag';
import styles from './DrawSection.module.css';
import orderFooterStyles from './OrderFooter.module.css';

export interface DrawSectionProps {
  /** The player's own seat, or null for someone watching. */
  seatPower: Power | null;
  /** The draw on the table for the turn being played. */
  proposal: DrawProposal | null;
  /** Supply centers per power. */
  centers: Partial<Record<Power, number>>;
  /** More than half of the map's supply centers: what a draw's members must hold between them. */
  majority: number;
  /** Seated, not surrendered powers: the only ones that can share a draw. */
  eligiblePowers: Power[];
  /** Whether the player may propose one now (a live match, their seat still playing). */
  canPropose: boolean;
  busy?: boolean;
  error?: string | null;
  onPropose: (partners: Power[]) => void;
  onAccept: () => void;
  onDecline: () => void;
}

export const drawPowerName = (power: Power) => getPowerMeta(power).shortName;

export interface DrawControlledListProps {
  seatPower: Power | null;
  proposal: DrawProposal | null;
  centers: Partial<Record<Power, number>>;
  eligiblePowers: Power[];
  partners: Power[];
  onTogglePartner: (power: Power) => void;
  error?: string | null;
}

/** Country list for proposing or reviewing a draw, styled like unit cards without checkboxes. */
export const DrawCountryList: React.FC<DrawControlledListProps> = ({
  seatPower,
  proposal,
  centers,
  eligiblePowers,
  partners,
  onTogglePartner,
  error,
}) => (
  <div className={styles.drawSection} data-testid="draw-section">
    {proposal ? (
      <ul className={styles.memberList} aria-label="Powers in the draw">
        {proposal.powers.map((power) => {
          const yes = proposal.accepted.includes(power);
          return (
            <li key={power}>
              <Card
                className={styles.memberCard}
                data-static="true"
                data-accepted={yes ? 'true' : undefined}
              >
                <div className={styles.memberRow}>
                  <PowerFlag power={power} width={18} height={12} />
                  <span className={styles.memberName}>
                    {drawPowerName(power)}
                  </span>
                  <span className={styles.memberCenters}>
                    {centers[power] ?? 0} SC
                  </span>
                  {yes ? (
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
                  )}
                </div>
              </Card>
            </li>
          );
        })}
      </ul>
    ) : (
      <ul className={styles.memberList} aria-label="Draw partners">
        {eligiblePowers
          .filter((p) => p !== seatPower)
          .map((power) => {
            const picked = partners.includes(power);
            return (
              <li key={power}>
                <Card
                  className={styles.memberCard}
                  selected={picked}
                  data-clickable="true"
                >
                  <Button
                    variant="ghost"
                    className={styles.pickBtn}
                    aria-pressed={picked}
                    data-testid={`draw-partner-${power}`}
                    onClick={() => onTogglePartner(power)}
                  >
                    <PowerFlag power={power} width={18} height={12} />
                    <span className={styles.memberName}>
                      {drawPowerName(power)}
                    </span>
                    <span className={styles.memberCenters}>
                      {centers[power] ?? 0} SC
                    </span>
                  </Button>
                </Card>
              </li>
            );
          })}
      </ul>
    )}
    {error && (
      <p className={styles.error} role="alert">
        {error}
      </p>
    )}
  </div>
);

export interface DrawFooterProps {
  seatPower: Power | null;
  proposal: DrawProposal | null;
  enough: boolean;
  busy: boolean;
  onSubmit: () => void;
  onAccept: () => void;
  onDecline: () => void;
}

/** Bottom footer actions for proposing, accepting, declining, or withdrawing a draw. */
export const DrawFooter: React.FC<DrawFooterProps> = ({
  seatPower,
  proposal,
  enough,
  busy,
  onSubmit,
  onAccept,
  onDecline,
}) => {
  if (!proposal) {
    return (
      <Button
        variant={enough ? 'confirm' : 'neutral'}
        className={orderFooterStyles.finalizeBtn}
        disabled={busy || !enough || !seatPower}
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
          className={orderFooterStyles.finalizeBtn}
          disabled={busy}
          data-testid="draw-accept-btn"
          onClick={onAccept}
        >
          Accept draw
        </Button>
      )}
      <Button
        variant="danger-soft"
        className={orderFooterStyles.finalizeBtn}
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
  majority,
  eligiblePowers,
  busy = false,
  error,
  onPropose,
  onAccept,
  onDecline,
}) => {
  const [partners, setPartners] = useState<Power[]>([]);

  const togglePartner = (power: Power) =>
    setPartners((prev) =>
      prev.includes(power) ? prev.filter((p) => p !== power) : [...prev, power],
    );

  const coalition = seatPower ? [seatPower, ...partners] : partners;
  const held = coalition.reduce((sum, p) => sum + (centers[p] ?? 0), 0);
  const enough = partners.length > 0 && held >= majority;

  const submit = () => {
    onPropose(partners);
    setPartners([]);
  };

  return (
    <>
      {!proposal && (
        <p
          className={styles.total}
          data-enough={enough ? 'true' : undefined}
          data-testid="draw-total"
        >
          {held} of {majority} centers
        </p>
      )}
      <DrawCountryList
        seatPower={seatPower}
        proposal={proposal}
        centers={centers}
        eligiblePowers={eligiblePowers}
        partners={partners}
        onTogglePartner={togglePartner}
        error={error}
      />
      <DrawFooter
        seatPower={seatPower}
        proposal={proposal}
        enough={enough}
        busy={busy}
        onSubmit={submit}
        onAccept={onAccept}
        onDecline={onDecline}
      />
    </>
  );
};
