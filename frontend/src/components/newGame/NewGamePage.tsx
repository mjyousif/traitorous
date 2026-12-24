import {
  Clock,
  PlusCircle,
  RotateCcw,
  Settings2,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import type React from 'react';
import { useId, useState } from 'react';
import { rulesProblem } from '../../gameOptions/registry';
import type { AuthUser, MultiplayerGameSummary } from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import { paceProblem } from '../../utils/gamePace';
import type { NewGameDraft } from '../../utils/newGameDraft';
import { LobbyPageShell } from '../lobby/LobbyPageShell';
import {
  type SettingsCategoryItem,
  SettingsCategorySidebar,
} from '../settings/SettingsCategorySidebar';
import { Button } from '../ui/Button';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import { Spinner } from '../ui/Spinner';
import { useNewGameDraft } from './hooks/useNewGameDraft';
import styles from './NewGamePage.module.css';
import { NewGamePreview } from './NewGamePreview';
import { BasicsSection } from './sections/BasicsSection';
import { PaceSection } from './sections/PaceSection';
import { PlayersSection } from './sections/PlayersSection';
import { VariantsSection } from './sections/VariantsSection';

type NewGameCategory = 'basics' | 'pace' | 'players' | 'variants';

const NEW_GAME_CATEGORIES: readonly SettingsCategoryItem<NewGameCategory>[] = [
  { id: 'basics', label: 'Basics', icon: Settings2 },
  { id: 'pace', label: 'Pace', icon: Clock },
  { id: 'players', label: 'Players', icon: Users },
  { id: 'variants', label: 'Variants', icon: SlidersHorizontal },
];

export interface NewGamePageProps {
  user: AuthUser | null;
  /** A map picked in Map Studio, which the page opens on. */
  initialMapId: string | null;
  mapStudioEnabled: boolean;
  onBackToLobby?: () => void;
  onOpenAuth: (reason?: string, tab?: 'signin' | 'signup') => void;
  /** Creates the match and opens its waiting room; throws with the server's reason when it cannot. */
  onCreateGame: (
    draft: NewGameDraft,
  ) => Promise<MultiplayerGameSummary | undefined>;
}

/**
 * `/new`: hosting a game in the same three-pane layout as Display Settings (`LobbyPageShell`,
 * shared `SettingsCategorySidebar`, active options pane, and sticky preview pane with divider).
 */
export const NewGamePage: React.FC<NewGamePageProps> = ({
  user,
  initialMapId,
  mapStudioEnabled,
  onOpenAuth,
  onCreateGame,
}) => {
  const formId = useId();
  const [category, setCategory] = useState<NewGameCategory>('basics');
  const page = useNewGameDraft({
    user,
    requestedMapId: initialMapId,
    mapStudioEnabled,
    onOpenAuth,
    onCreateGame,
  });
  const { draft, context } = page;
  const blocked = Boolean(user && page.problem);
  const basicsProblem =
    draft.isPrivate && !draft.passcode.trim()
      ? 'A private game needs a passcode.'
      : null;
  const paceIssue = paceProblem(draft.pace);
  const playersIssue = rulesProblem(draft.rules, context);

  const categories: readonly SettingsCategoryItem<NewGameCategory>[] =
    NEW_GAME_CATEGORIES.map((item) => ({
      ...item,
      hasWarning:
        (item.id === 'basics' && Boolean(basicsProblem)) ||
        (item.id === 'pace' && Boolean(paceIssue)) ||
        (item.id === 'players' && Boolean(playersIssue)),
    }));

  return (
    <main
      className={cx(styles.newGamePage, scrollbarStyles.thin)}
      data-testid="new-game-page"
    >
      <LobbyPageShell
        title="Host Game"
        subtitle="Set up your match, then share it with your players."
        headerActions={
          <>
            <Button
              variant="secondary"
              className={styles.resetBtn}
              onClick={page.reset}
              aria-label="Reset to defaults"
              title="Forget your last settings and start from a classic game"
              data-icon-only="true"
              data-testid="new-game-reset"
            >
              <RotateCcw size={16} aria-hidden="true" />
            </Button>
            <Button
              type="submit"
              form={formId}
              variant="primary"
              disabled={page.creating || blocked}
              data-testid="new-game-create"
            >
              {page.creating ? (
                <Spinner size={16} />
              ) : (
                <PlusCircle size={16} aria-hidden="true" />
              )}
              <span>
                {page.creating
                  ? 'Creating game…'
                  : user
                    ? 'Create game'
                    : 'Sign in to create'}
              </span>
            </Button>
          </>
        }
      >
        <div className={styles.threePane}>
          <SettingsCategorySidebar
            categories={categories}
            activeCategory={category}
            onSelect={setCategory}
            ariaLabel="Host game categories"
            tabIdPrefix="new-game-tab"
            panelId="new-game-tabpanel"
            testIdPrefix="new-game-category"
          />

          <form
            id={formId}
            role="tabpanel"
            aria-labelledby={`new-game-tab-${category}`}
            className={styles.form}
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void page.submit();
            }}
          >
            {category === 'basics' && (
              <BasicsSection
                name={draft.name}
                onNameChange={page.setName}
                onRerollName={page.rerollName}
                mapId={draft.mapId}
                maps={page.maps}
                onMapChange={page.setMapId}
                isPrivate={draft.isPrivate}
                onPrivateChange={page.setPrivate}
                passcode={draft.passcode}
                onPasscodeChange={page.setPasscode}
                problem={basicsProblem}
              />
            )}
            {category === 'pace' && (
              <PaceSection
                pace={draft.pace}
                onPaceChange={page.setPace}
                problem={paceIssue}
              />
            )}
            {category === 'players' && (
              <PlayersSection
                rules={draft.rules}
                context={context}
                onRuleChange={page.setRule}
                problem={playersIssue}
              />
            )}
            {category === 'variants' && (
              <VariantsSection
                rules={draft.rules}
                context={context}
                onRuleChange={page.setRule}
              />
            )}
          </form>

          <NewGamePreview draft={draft} context={context} error={page.error} />
        </div>
      </LobbyPageShell>
    </main>
  );
};
