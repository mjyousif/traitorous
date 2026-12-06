import type React from 'react';
import { cx } from '../../utils/cx';
import styles from './TextInput.module.css';

export type TextInputProps = React.ComponentPropsWithRef<'input'>;

/**
 * A single-line text box. Background, border, ink, placeholder and focus ring come from the
 * active theme's `--input-*` tokens; callers set layout and size only (padding for an icon, say).
 */
export const TextInput: React.FC<TextInputProps> = ({
  type = 'text',
  className,
  ...props
}) => <input type={type} className={cx(styles.input, className)} {...props} />;
