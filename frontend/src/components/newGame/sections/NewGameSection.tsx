import type React from 'react';
import { useId } from 'react';
import styles from './NewGameSection.module.css';

export interface NewGameSectionProps {
  title: string;
  icon: React.ReactNode;
  /** Draws the card lighter, for choices most hosts leave as they are. */
  quiet?: boolean;
  testId: string;
  children: React.ReactNode;
}

/** One card of the new game page's form. Cards carry no explanation: a choice's tooltip does. */
export const NewGameSection: React.FC<NewGameSectionProps> = ({
  title,
  icon,
  quiet = false,
  testId,
  children,
}) => {
  const titleId = useId();
  return (
    <section
      className={styles.section}
      aria-labelledby={titleId}
      data-tone={quiet ? 'quiet' : undefined}
      data-testid={testId}
    >
      <header className={styles.header}>
        <span className={styles.icon} aria-hidden="true">
          {icon}
        </span>
        <h2 id={titleId} className={styles.title}>
          {title}
        </h2>
      </header>
      <div className={styles.body}>{children}</div>
    </section>
  );
};

export interface SectionFieldProps {
  label: string;
  /** The id of the control the label names; omit for a group named by `aria-labelledby`. */
  htmlFor?: string;
  labelId?: string;
  children: React.ReactNode;
}

/** A labelled row inside a section. */
export const SectionField: React.FC<SectionFieldProps> = ({
  label,
  htmlFor,
  labelId,
  children,
}) => (
  <div className={styles.field}>
    {htmlFor ? (
      <label className={styles.fieldLabel} htmlFor={htmlFor} id={labelId}>
        {label}
      </label>
    ) : (
      <span className={styles.fieldLabel} id={labelId}>
        {label}
      </span>
    )}
    {children}
  </div>
);
