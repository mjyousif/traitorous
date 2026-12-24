import { Search, X } from 'lucide-react';
import type React from 'react';
import { cx } from '../../utils/cx';
import { Button } from '../ui/Button';
import { TextInput } from '../ui/TextInput';
import styles from './UnitOrderList.module.css';

export interface UnitSearchInputProps {
  value: string;
  onChange: (value: string) => void;
  inputTestId: string;
  clearTestId: string;
  inputClassName?: string;
  placeholder?: string;
  ariaLabel?: string;
  clearTitle?: string;
}

/** Search input with leading magnifying glass icon and conditional clear button. */
export const UnitSearchInput: React.FC<UnitSearchInputProps> = ({
  value,
  onChange,
  inputTestId,
  clearTestId,
  inputClassName,
  placeholder = 'Search units…',
  ariaLabel = 'Search units',
  clearTitle,
}) => (
  <div className={styles.unitSearchWrap}>
    <Search size={13} className={styles.unitSearchIcon} aria-hidden="true" />
    <TextInput
      className={cx(styles.unitSearchInput, inputClassName)}
      data-testid={inputTestId}
      placeholder={placeholder}
      aria-label={ariaLabel}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
    {value && (
      <Button
        variant="ghost"
        className={styles.unitSearchClear}
        data-testid={clearTestId}
        aria-label="Clear search"
        title={clearTitle}
        onClick={() => onChange('')}
      >
        <X size={12} aria-hidden="true" />
      </Button>
    )}
  </div>
);
