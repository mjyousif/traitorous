import { Check, Clock, Handshake } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { getPowerMeta } from '../../map/mapPackStore';
import type { DrawProposal, Power } from '../../types/diplomacy';
import { Button } from '../ui/Button';
import { CollapsibleSection } from '../ui/CollapsibleSection';
import { PowerFlag } from '../ui/PowerFlag';
import styles from './DrawSection.module.css';

export interface DrawSectionProps {
  /** The player's own seat, or null for someone watching. */
  seatPower: Power | null;
  /** The draw on the table for the turn being played. */
  proposal: DrawProposal | null;
  /** Supply centres per power. */
  centers: Partial<Record<Power, number>>;
  /** More than half of the map's supply centres: what a draw's members must hold between them. */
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

const powerName = (power: Power) => getPowerMeta(power).shortName;

/**
 * Draws: a coalition holding most of the supply centres may agree to end the game together. The
 * proposal is public, so every player sees who offered it and who has accepted.
 */
export const DrawSection: React.FC<DrawSectionProps> = ({
  seatPower,
  proposal,
  centers,
  majority,
  eligiblePowers,
  canPropose,
  busy = false,
  error,
  onPropose,
  onAccept,
  onDecline,
}) => {
  const [picking, setPicking] = useState(false);
  const [partners, setPartners] = useState<Power[]>([]);

  const togglePartner = (power: Power) =>
    setPartners((prev) =>
      prev.includes(power) ? prev.filter((p) => p !== power) : [...prev, power],
    );

  const member = Boolean(seatPower && proposal?.powers.includes(seatPower));
  const accepted = Boolean(seatPower && proposal?.accepted.includes(seatPower));

  const coalition = seatPower ? [seatPower, ...partners] : partners;
  const held = coalition.reduce((sum, p) => sum + (centers[p] ?? 0), 0);
  const enough = partners.length > 0 && held >= majority;

  const submit = () => {
    onPropose(partners);
    setPicking(false);
    setPartners([]);
  };

  return (
    <CollapsibleSection
      title="DRAW"
      icon={<Handshake size={14} aria-hidden="true" />}
      badge={
        proposal ? (
          <span className={styles.pendingPill} data-testid="draw-pending-pill">
            PROPOSED
          </span>
        ) : undefined
      }
    >
      <div className={styles.drawSection} data-testid="draw-section">
        {proposal ? (
          <>
            <p className={styles.drawDesc}>
              <strong>{powerName(proposal.proposer)}</strong> proposes a draw
              shared by these powers. Every one of them must accept.
            </p>
            <ul className={styles.memberList} aria-label="Powers in the draw">
              {proposal.powers.map((power) => {
                const yes = proposal.accepted.includes(power);
                return (
                  <li
                    key={power}
                    className={styles.memberRow}
                    data-accepted={yes ? 'true' : undefined}
                  >
                    <PowerFlag power={power} width={18} height={12} />
                    <span className={styles.memberName}>
                      {powerName(power)}
                    </span>
                    <span className={styles.memberCenters}>
                      {centers[power] ?? 0} SC
                    </span>
                    {yes ? (
                      <Check size={13} aria-label="Accepted" />
                    ) : (
                      <Clock size={13} aria-label="Waiting" />
                    )}
                  </li>
                );
              })}
            </ul>
            {member && (
              <div className={styles.actions}>
                {!accepted && (
                  <Button
                    size="sm"
                    variant="confirm"
                    fullWidth
                    disabled={busy}
                    data-testid="draw-accept-btn"
                    onClick={onAccept}
                  >
                    Accept draw
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="danger-soft"
                  fullWidth
                  disabled={busy}
                  data-testid="draw-decline-btn"
                  onClick={onDecline}
                >
                  {accepted ? 'Withdraw' : 'Decline'}
                </Button>
              </div>
            )}
          </>
        ) : picking && seatPower ? (
          <>
            <p className={styles.drawDesc}>
              Pick the powers to share the draw with. Together you need at least{' '}
              <strong>{majority}</strong> supply centres.
            </p>
            <ul className={styles.memberList} aria-label="Draw partners">
              {eligiblePowers
                .filter((p) => p !== seatPower)
                .map((power) => (
                  <li key={power} className={styles.memberRow}>
                    <label className={styles.pickLabel}>
                      <input
                        type="checkbox"
                        checked={partners.includes(power)}
                        onChange={() => togglePartner(power)}
                        data-testid={`draw-partner-${power}`}
                      />
                      <PowerFlag power={power} width={18} height={12} />
                      <span className={styles.memberName}>
                        {powerName(power)}
                      </span>
                      <span className={styles.memberCenters}>
                        {centers[power] ?? 0} SC
                      </span>
                    </label>
                  </li>
                ))}
            </ul>
            <p
              className={styles.total}
              data-enough={enough ? 'true' : undefined}
              data-testid="draw-total"
            >
              {held} of {majority} centres
            </p>
            <div className={styles.actions}>
              <Button
                size="sm"
                variant="primary"
                fullWidth
                disabled={busy || !enough}
                data-testid="draw-submit-btn"
                onClick={submit}
              >
                Propose draw
              </Button>
              <Button
                size="sm"
                variant="neutral"
                fullWidth
                onClick={() => {
                  setPicking(false);
                  setPartners([]);
                }}
              >
                Cancel
              </Button>
            </div>
          </>
        ) : (
          <>
            <p className={styles.drawDesc}>
              Powers holding more than half of the supply centres between them
              may agree to end the game as a shared draw. Everyone else loses.
            </p>
            {canPropose && (
              <Button
                size="sm"
                variant="secondary"
                fullWidth
                disabled={busy}
                data-testid="draw-propose-btn"
                onClick={() => setPicking(true)}
              >
                <Handshake size={14} aria-hidden="true" />
                <span>Propose a draw</span>
              </Button>
            )}
          </>
        )}
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
      </div>
    </CollapsibleSection>
  );
};
