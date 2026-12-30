import { Send } from 'lucide-react';
import type React from 'react';
import { Button } from '../ui/Button';
import styles from './SuggestionDraftSidebar.module.css';

export interface SuggestionDraftFooterProps {
  readOnly: boolean;
  hasChanges: boolean;
  orderCount: number;
  hasIncomplete: boolean;
  canSend: boolean;
  sending: boolean;
  sendLabel: string;
  accepting: boolean;
  acceptError: string | null;
  onSend?: () => void;
  onAcceptOrders?: () => void;
  onDeclineOrders?: () => void;
  onDiscard: () => void;
}

/** Footer actions for `SuggestionDraftSidebar`: Accept/Acknowledge/Decline, Send, or status hint. */
export const SuggestionDraftFooter: React.FC<SuggestionDraftFooterProps> = ({
  readOnly,
  hasChanges,
  orderCount,
  hasIncomplete,
  canSend,
  sending,
  sendLabel,
  accepting,
  acceptError,
  onSend,
  onAcceptOrders,
  onDeclineOrders,
  onDiscard,
}) => {
  if (onAcceptOrders || onDeclineOrders) {
    return (
      <div className={styles.responseFooter}>
        {acceptError && (
          <p className={styles.sendError} role="alert">
            {acceptError}
          </p>
        )}
        {!onAcceptOrders && (
          <p className={styles.draftHint}>
            {readOnly
              ? 'No orders for your units.'
              : 'No orders for your units — acknowledge, decline, or edit to counter-suggest.'}
          </p>
        )}
        <div className={styles.footerBtnRow}>
          {onAcceptOrders ? (
            <Button
              variant="confirm"
              size="footer"
              disabled={accepting}
              data-testid="suggestion-accept-btn"
              onClick={onAcceptOrders}
            >
              {accepting ? 'Accepting…' : 'Accept orders'}
            </Button>
          ) : (
            <Button
              variant="confirm"
              size="footer"
              disabled={accepting}
              data-testid="suggestion-acknowledge-btn"
              onClick={onDiscard}
            >
              Acknowledge
            </Button>
          )}
          {onDeclineOrders && (
            <Button
              variant="danger-soft"
              size="footer"
              disabled={accepting}
              data-testid="suggestion-decline-btn"
              onClick={onDeclineOrders}
            >
              {onAcceptOrders ? 'Decline orders' : 'Decline'}
            </Button>
          )}
        </div>
      </div>
    );
  }

  if (!readOnly && onSend && hasChanges) {
    return (
      <div className={styles.responseFooter}>
        <div className={styles.footerBtnRow}>
          <Button
            variant="primary"
            size="footer"
            className={styles.counterSendBtn}
            disabled={!canSend}
            data-testid="press-suggestion-send"
            onClick={onSend}
            title={
              hasIncomplete
                ? 'Finish incomplete orders before sending'
                : orderCount === 0
                  ? 'Stage at least one order to send'
                  : sendLabel
            }
          >
            {sending ? (
              'Sending…'
            ) : (
              <>
                <Send size={13} aria-hidden="true" />
                <span>{sendLabel}</span>
              </>
            )}
          </Button>
        </div>
      </div>
    );
  }

  return null;
};
