import type { LucideIcon } from 'lucide-react';
import { Button } from '../ui/Button';
import styles from './SettingsCategorySidebar.module.css';

export interface SettingsCategoryItem<T extends string> {
  id: T;
  label: string;
  icon: LucideIcon;
}

export interface SettingsCategorySidebarProps<T extends string> {
  categories: readonly SettingsCategoryItem<T>[];
  activeCategory: T;
  onSelect: (id: T) => void;
  ariaLabel: string;
  tabIdPrefix: string;
  panelId: string;
  testIdPrefix: string;
}

/**
 * Shared left-pane category tablist used by both `/settings` (`AccountSettingsPage`)
 * and `/display` (`DisplaySettingsPage`). Collapses to a horizontal scrollable strip on compact layouts.
 */
export function SettingsCategorySidebar<T extends string>({
  categories,
  activeCategory,
  onSelect,
  ariaLabel,
  tabIdPrefix,
  panelId,
  testIdPrefix,
}: SettingsCategorySidebarProps<T>) {
  return (
    <div
      className={styles.categorySidebar}
      role="tablist"
      aria-label={ariaLabel}
    >
      {categories.map(({ id, label, icon: Icon }) => (
        <Button
          key={id}
          variant="ghost"
          role="tab"
          id={`${tabIdPrefix}-${id}`}
          aria-selected={activeCategory === id}
          aria-controls={panelId}
          data-testid={`${testIdPrefix}-${id}`}
          className={styles.categoryBtn}
          onClick={() => onSelect(id)}
        >
          <span className={styles.categoryIcon} aria-hidden="true">
            <Icon size={16} />
          </span>
          <span>{label}</span>
        </Button>
      ))}
    </div>
  );
}
