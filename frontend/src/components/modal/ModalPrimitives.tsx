import { X } from 'lucide-react';
import type React from 'react';
import { cx } from '../../utils/cx';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import { ModalCloseButton } from './Modal';
import styles from './ModalPrimitives.module.css';

export type ModalTone = 'neutral' | 'warning' | 'danger' | 'info' | 'success';

export interface ModalHeaderProps {
  title: React.ReactNode;
  titleId?: string;
  subtitle?: React.ReactNode;
  headingAs?: 'h2' | 'h3';
  onClose?: () => void;
  closeLabel?: string;
  closeDisabled?: boolean;
  closeTestId?: string;
  actions?: React.ReactNode;
  bordered?: boolean;
  className?: string;
}

/**
 * Minimalist dialog header: clean title, optional muted subtitle, and ghost close button.
 * Intentionally omits oversized icon badges, gradients, and uppercase overlines.
 */
export const ModalHeader: React.FC<ModalHeaderProps> = ({
  title,
  titleId,
  subtitle,
  headingAs = 'h2',
  onClose,
  closeLabel = 'Close',
  closeDisabled,
  closeTestId,
  actions,
  bordered = false,
  className,
}) => {
  const Heading = headingAs;
  return (
    <div
      className={cx(styles.header, className)}
      data-bordered={bordered ? 'true' : undefined}
    >
      <div className={styles.titleBlock}>
        <Heading id={titleId} className={styles.title}>
          {title}
        </Heading>
        {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
      </div>
      {(actions || onClose) && (
        <div className={styles.headerActions}>
          {actions}
          {onClose && (
            <ModalCloseButton
              onClick={onClose}
              disabled={closeDisabled}
              aria-label={closeLabel}
              data-testid={closeTestId}
            >
              <X size={16} />
            </ModalCloseButton>
          )}
        </div>
      )}
    </div>
  );
};

export interface ModalBodyProps extends React.HTMLAttributes<HTMLDivElement> {
  scrollable?: boolean;
  flush?: boolean;
}

/** Standard dialog body container with consistent spacing and optional thin scrollbar. */
export const ModalBody: React.FC<ModalBodyProps> = ({
  scrollable = false,
  flush = false,
  className,
  ...props
}) => (
  <div
    className={cx(styles.body, scrollable && scrollbarStyles.thin, className)}
    data-scrollable={scrollable ? 'true' : undefined}
    data-flush={flush ? 'true' : undefined}
    {...props}
  />
);

export interface ModalListProps extends React.HTMLAttributes<HTMLDivElement> {
  scrollable?: boolean;
}

/** Hairline-separated list container for dialog items (no boxed card clutter). */
export const ModalList: React.FC<ModalListProps> = ({
  scrollable = false,
  className,
  ...props
}) => (
  <div
    className={cx(styles.list, scrollable && scrollbarStyles.thin, className)}
    data-scrollable={scrollable ? 'true' : undefined}
    {...props}
  />
);

export interface ModalListItemProps {
  tone?: ModalTone;
  leading?: React.ReactNode;
  title: React.ReactNode;
  meta?: React.ReactNode;
  description?: React.ReactNode;
  trailing?: React.ReactNode;
  className?: string;
  testId?: string;
}

/** Single row inside `ModalList` with optional quiet tone indicator and trailing action. */
export const ModalListItem: React.FC<ModalListItemProps> = ({
  tone,
  leading,
  title,
  meta,
  description,
  trailing,
  className,
  testId,
}) => (
  <div
    className={cx(styles.listItem, className)}
    data-tone={tone}
    data-testid={testId}
  >
    {(leading || tone) && (
      <div className={styles.listLeading}>
        {leading ?? <span className={styles.toneDot} aria-hidden="true" />}
      </div>
    )}
    <div className={styles.listContent}>
      <div className={styles.listTitleRow}>
        <div className={styles.listTitle}>{title}</div>
        {meta && <div className={styles.listMeta}>{meta}</div>}
      </div>
      {description && (
        <div className={styles.listDescription}>{description}</div>
      )}
    </div>
    {trailing && <div className={styles.listTrailing}>{trailing}</div>}
  </div>
);

export interface ModalNoteProps {
  tone?: Exclude<ModalTone, 'info'>;
  role?: React.AriaRole;
  className?: string;
  children: React.ReactNode;
}

/** Quiet inline notice styled with a thin left accent rule instead of a loud tinted box. */
export const ModalNote: React.FC<ModalNoteProps> = ({
  tone = 'neutral',
  role,
  className,
  children,
}) => (
  <div className={cx(styles.note, className)} data-tone={tone} role={role}>
    {children}
  </div>
);

export interface ModalSectionLabelProps
  extends React.HTMLAttributes<HTMLHeadingElement> {
  children: React.ReactNode;
}

/** Quiet uppercase micro-heading for grouping items inside a modal body. */
export const ModalSectionLabel: React.FC<ModalSectionLabelProps> = ({
  className,
  children,
  ...props
}) => (
  <h3 className={cx(styles.sectionLabel, className)} {...props}>
    {children}
  </h3>
);
