import { Eye, LogOut, Plus } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { usePowersInPlay } from '../../hooks/usePowersInPlay';
import type { SpectatorControls } from '../../hooks/useSpectate';
import type { GameParticipant, Power } from '../../types/diplomacy';
import { accessiblePowerColor, powerShortName } from '../../utils/powerHelpers';
import { Button } from '../ui/Button';
import { PowerFlag } from '../ui/PowerFlag';
import { Spinner } from '../ui/Spinner';
import styles from './SpectatorBar.module.css';

export interface SpectatorBarProps {
  controls: SpectatorControls;
  /** The power whose units the panel lists. */
  activePower: Power;
  participants?: Record<string, GameParticipant>;
  gameOver: boolean;
  /** Shows another power's units, on this screen only. */
  onSelectPower?: (power: Power) => void;
}

/**
 * Over the order panel while the player watches a match without a seat: which power's units
 * are listed (a flag per power picks another), Claim for that power's seat while it is free,
 * and Leave. Every power's orders stay hidden until the turn resolves.
 */
export const SpectatorBar: React.FC<SpectatorBarProps> = ({
  controls,
  activePower,
  participants,
  gameOver,
  onSelectPower,
}) => {
  const powers = usePowersInPlay();
  const [claiming, setClaiming] = useState(false);
  const seatFree = !Object.values(participants ?? {}).some(
    (seat) => seat.power === activePower,
  );
  const handleClaim = async () => {
    if (claiming) return;
    setClaiming(true);
    try {
      await controls.onClaimSeat(activePower);
    } finally {
      setClaiming(false);
    }
  };
  return (
    <div className={styles.bar} data-testid="spectator-bar">
      <div className={styles.mainRow}>
        <Eye size={14} className={styles.icon} aria-hidden="true" />
        <span className={styles.label}>
          <strong>Watching</strong> · you hold no seat. Orders stay hidden until
          each turn resolves.
        </span>
      </div>
      <div className={styles.controls}>
        <fieldset className={styles.powers}>
          <legend className={styles.legend}>Show units of</legend>
          {powers.map((power) => (
            <button
              key={power}
              type="button"
              className={styles.power}
              data-active={power === activePower ? 'true' : undefined}
              aria-pressed={power === activePower}
              aria-label={`Show ${powerShortName(power)}'s units`}
              title={powerShortName(power)}
              onClick={() => onSelectPower?.(power)}
              style={
                {
                  '--seat-color': accessiblePowerColor(power),
                } as React.CSSProperties
              }
            >
              <PowerFlag power={power} width={18} height={12} />
            </button>
          ))}
        </fieldset>
        <div className={styles.actions}>
          {seatFree && !gameOver && !controls.surrenderBanned && (
            <Button
              variant="ghost"
              size="sm"
              className={styles.action}
              data-claim="true"
              data-testid="spectator-claim"
              disabled={claiming}
              onClick={() => void handleClaim()}
            >
              {claiming ? <Spinner size={12} /> : <Plus size={12} />}
              <span>
                {claiming
                  ? 'Claiming…'
                  : `Claim ${powerShortName(activePower)}`}
              </span>
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            className={styles.action}
            data-testid="spectator-leave"
            onClick={controls.onLeave}
          >
            <LogOut size={12} />
            <span>Leave</span>
          </Button>
        </div>
      </div>
    </div>
  );
};
