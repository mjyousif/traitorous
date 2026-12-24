import type React from 'react';
import { useEffect, useRef } from 'react';
import { cx } from '../../utils/cx';
import styles from './Modal.module.css';
import { useModalFocus } from './useModalFocus';

const escapeStack: Array<() => void> = [];

function handleWindowEscape(event: KeyboardEvent) {
  if (event.key !== 'Escape') return;
  const top = escapeStack[escapeStack.length - 1];
  if (top) {
    event.stopPropagation();
    top();
  }
}

/** Native attributes for the backdrop or the card, plus `data-*` such as a test id. */
type DivProps = Omit<
  React.HTMLAttributes<HTMLDivElement>,
  'className' | 'children' | 'onClick'
> & { [attribute: `data-${string}`]: string | undefined };

/**
 * How the backdrop dims the page. `raised` (the game-over notice) and `emphatic` (surrender) sit
 * above `standard`, and `blocking` (ConfirmModal) above every other modal.
 */
type ModalScrim = 'standard' | 'raised' | 'emphatic' | 'blocking';

/** Standard card widths so dialogs share a consistent, balanced proportion. */
export type ModalSize = 'sm' | 'md' | 'lg' | 'xl' | 'wide';

/**
 * What the card does on a phone: `scroll` fits the visible height and scrolls when taller,
 * `fit` only limits its height (a card whose body scrolls on its own), `none` leaves the card
 * alone.
 */
type ModalPhoneFit = 'scroll' | 'fit' | 'none';

interface ModalProps {
  scrim?: ModalScrim;
  /** Optional preset max-width for the dialog card. */
  size?: ModalSize;
  /** Phone only; see `ModalPhoneFit`. */
  phone?: ModalPhoneFit;
  /** A click on the dimmed area outside the card. */
  onBackdropClick?: () => void;
  /** Called when pressing Escape while this modal is the topmost dismissible modal, and on the
   * browser's Back or Forward, which leaves the page the dialog belongs to. */
  onEscape?: () => void;
  /** Keep clicks inside the card from reaching the page behind it. Defaults to `true` when
   * there is an `onBackdropClick`, which the click would otherwise trigger. */
  isolateClicks?: boolean;
  cardClassName?: string;
  backdropProps?: DivProps;
  cardProps?: DivProps;
  children: React.ReactNode;
}

/**
 * The shell the app's dialogs share: a dimmed backdrop and a card in its middle. It owns the
 * dimming, the base minimalist surface, optional preset widths, and the phone rules (the card
 * fits the visible height); each dialog composes primitives from `ModalPrimitives` inside. The
 * card is a `letter` surface, so a theme can give a dialog a palette of its own (ink on paper,
 * say). Keyboard focus moves into the card, stays there and goes back afterwards (`useModalFocus`).
 */
export const Modal: React.FC<ModalProps> = ({
  scrim = 'standard',
  size,
  phone = 'scroll',
  onBackdropClick,
  onEscape,
  isolateClicks = Boolean(onBackdropClick),
  cardClassName,
  backdropProps,
  cardProps,
  children,
}) => {
  const cardRef = useModalFocus();
  const onEscapeRef = useRef(onEscape);
  onEscapeRef.current = onEscape;
  const hasEscape = Boolean(onEscape);

  useEffect(() => {
    if (!hasEscape) return;
    const invoke = () => onEscapeRef.current?.();
    escapeStack.push(invoke);
    if (escapeStack.length === 1) {
      window.addEventListener('keydown', handleWindowEscape, true);
    }
    return () => {
      const idx = escapeStack.lastIndexOf(invoke);
      if (idx !== -1) escapeStack.splice(idx, 1);
      if (escapeStack.length === 0) {
        window.removeEventListener('keydown', handleWindowEscape, true);
      }
    };
  }, [hasEscape]);

  useEffect(() => {
    if (!hasEscape) return;
    const dismiss = () => onEscapeRef.current?.();
    // Captured, so it runs before `useGameRoute` follows the address: a confirmation asked
    // while leaving must not be the one dismissed.
    window.addEventListener('popstate', dismiss, true);
    return () => window.removeEventListener('popstate', dismiss, true);
  }, [hasEscape]);

  return (
    <div
      className={styles.backdrop}
      data-scrim={scrim}
      onClick={onBackdropClick}
      {...backdropProps}
    >
      <div
        ref={cardRef}
        role="dialog"
        aria-modal
        tabIndex={-1}
        className={cx(styles.card, cardClassName)}
        data-size={size}
        data-phone={phone}
        data-surface="letter"
        onClick={isolateClicks ? (e) => e.stopPropagation() : undefined}
        {...cardProps}
      >
        {children}
      </div>
    </div>
  );
};

/** The ✕ in a dialog's header. `className` is optional for positioning overrides. */
export const ModalCloseButton: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement>
> = ({ className, ...props }) => (
  <button type="button" className={cx(styles.close, className)} {...props} />
);

export interface ModalFooterProps extends React.HTMLAttributes<HTMLDivElement> {
  align?: 'end' | 'between';
  bordered?: boolean;
}

/** A dialog's row of buttons: stacked full-width on a phone, the main action on top. */
export const ModalFooter: React.FC<ModalFooterProps> = ({
  align = 'end',
  bordered = true,
  className,
  ...props
}) => (
  <div
    className={cx(styles.footer, className)}
    data-align={align}
    data-bordered={bordered ? 'true' : undefined}
    {...props}
  />
);
