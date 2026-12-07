import { Anchor, Ban, Swords } from 'lucide-react';
import type { Order, Power, ProvinceInfo } from '../../types/diplomacy';
import { isChosenWaive } from '../../utils/orderHelpers';
import { ToggleButton } from '../ui/ToggleButton';
import styles from './OrderTypeTabs.module.css';
import { useOrderButtons } from './orderButtonsContext';

interface BuildChoiceTabsProps {
  slotId: string;
  homeProv: string;
  power: Power;
  buildOrder: Order | undefined;
  pInfo: ProvinceInfo | undefined;
  compact: boolean;
  onUpdateOrder: (order: Order) => void;
}

interface BuildChoice {
  key: string;
  testId: string;
  title: string;
  /** Detailed label, and the compact one when the player picked letters. */
  label: string;
  letter: string;
  Icon: typeof Swords;
  /** A coast's fleet keeps its coast beside the icon on a compact row. */
  coast: string | null;
  active: boolean;
  order: Order;
}

/**
 * A build slot's choices, Army, Fleet (one per coast on a split-coast centre) and Waive, drawn
 * like a unit's order tabs: theme toggles marked by `data-active`, icons or letters on a compact
 * row as the player chose in Display Settings. Nothing is active until the player picks, so the
 * server's default WAIVE is not shown as a choice.
 */
export function BuildChoiceTabs({
  slotId,
  homeProv,
  power,
  buildOrder,
  pInfo,
  compact,
  onUpdateOrder,
}: BuildChoiceTabsProps) {
  const letters = useOrderButtons() === 'letters';
  const built = buildOrder?.order_type === 'BUILD' ? buildOrder : undefined;
  const builtCoast = built?.origin_coast || built?.target_coast || null;
  const orderFor = (
    order_type: 'BUILD' | 'WAIVE',
    unit_type: 'A' | 'F',
    coast: string | null,
  ): Order => ({
    unit_id: slotId,
    power,
    unit_type,
    origin: homeProv,
    origin_coast: coast,
    order_type,
    via_convoy: false,
    is_explicit: true,
  });

  const choices: BuildChoice[] = [
    {
      key: 'army',
      testId: 'btn-build-army',
      title: 'Build Army',
      label: 'Army',
      letter: 'A',
      Icon: Swords,
      coast: null,
      active: built?.unit_type === 'A',
      order: orderFor('BUILD', 'A', null),
    },
  ];
  if (pInfo?.type === 'COAST') {
    const coasts = pInfo.coasts ?? [];
    if (coasts.length > 0) {
      for (const cst of coasts) {
        choices.push({
          key: `fleet-${cst}`,
          testId: `btn-build-fleet-${cst}`,
          title: `Build Fleet (${cst})`,
          label: `Fleet (${cst})`,
          letter: `F ${cst}`,
          Icon: Anchor,
          coast: cst,
          active: built?.unit_type === 'F' && builtCoast === cst,
          order: orderFor('BUILD', 'F', cst),
        });
      }
    } else {
      choices.push({
        key: 'fleet',
        testId: 'btn-build-fleet',
        title: 'Build Fleet',
        label: 'Fleet',
        letter: 'F',
        Icon: Anchor,
        coast: null,
        active: built?.unit_type === 'F',
        order: orderFor('BUILD', 'F', null),
      });
    }
  }
  choices.push({
    key: 'waive',
    testId: 'btn-build-waive',
    title: 'Waive build',
    label: 'Waive',
    letter: 'W',
    Icon: Ban,
    coast: null,
    active: isChosenWaive(buildOrder),
    order: orderFor('WAIVE', 'A', null),
  });

  return (
    <div
      className={styles.orderTypeTabs}
      data-testid="build-choice-tabs"
      data-compact={compact ? 'true' : undefined}
    >
      {choices.map(
        ({ key, testId, title, label, letter, Icon, coast, active, order }) => {
          // A coast's fleet needs its coast written, so its compact button widens to a label.
          const labelled = compact && (letters ? letter.length > 1 : !!coast);
          return (
            <ToggleButton
              key={key}
              data-testid={testId}
              data-compact={compact ? 'true' : undefined}
              data-compact-label={labelled ? 'true' : undefined}
              active={active}
              aria-label={title}
              title={title}
              className={styles.orderTabBtn}
              onClick={() => onUpdateOrder(order)}
            >
              {!compact ? (
                <>
                  <Icon size={11} aria-hidden="true" />
                  {label}
                </>
              ) : letters ? (
                letter
              ) : (
                <>
                  <Icon size={12} aria-hidden="true" />
                  {coast}
                </>
              )}
            </ToggleButton>
          );
        },
      )}
    </div>
  );
}
