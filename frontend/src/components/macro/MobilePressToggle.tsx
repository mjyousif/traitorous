import { MessagesSquare } from 'lucide-react';
import type React from 'react';
import { cx } from '../../utils/cx';
import {
  PressUnreadBadge,
  pressBadgeAnchor,
} from '../tools/press/PressUnreadBadge';
import { Button } from '../ui/Button';
import macroSheetStyles from './MacroSheet.module.css';

export interface MobilePressToggleProps {
  onClick: () => void;
  buttonRef?: React.Ref<HTMLButtonElement>;
  disabled?: boolean;
  inert?: boolean;
}

/** Shared phone-sheet Press button with unread badge. */
export const MobilePressToggle: React.FC<MobilePressToggleProps> = ({
  onClick,
  buttonRef,
  disabled = false,
  inert,
}) => (
  <Button
    ref={buttonRef}
    variant="ghost"
    data-testid="mobile-press-toggle"
    className={cx(macroSheetStyles.mobilePressBtn, pressBadgeAnchor)}
    disabled={disabled}
    inert={inert || undefined}
    onClick={onClick}
    aria-label="Open Press"
  >
    <MessagesSquare size={16} aria-hidden="true" />
    <span>Press</span>
    <PressUnreadBadge />
  </Button>
);
