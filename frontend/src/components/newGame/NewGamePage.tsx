import { RotateCcw } from 'lucide-react';
import type React from 'react';
import { useId } from 'react';
import type { AuthUser, MultiplayerGameSummary } from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import type { NewGameDraft } from '../../utils/newGameDraft';
import { LobbyPageShell } from '../lobby/LobbyPageShell';
import { Button } from '../ui/Button';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import { useNewGameDraft } from './hooks/useNewGameDraft';
import styles from './NewGamePage.module.css';
import { NewGamePreview } from './NewGamePreview';
import { BasicsSection } from './sections/BasicsSection';
import { PaceSection } from './sections/PaceSection';
import { PlayersSection } from './sections/PlayersSection';
import { VariantsSection } from './sections/VariantsSection';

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
 * `/new`: hosting a game. The essentials come first (name, who can join, countries), the
 * variants after them, and the starting board with a summary of the game stays beside the form.
 */
export const NewGamePage: React.FC<NewGamePageProps> = ({
  user,
  initialMapId,
  mapStudioEnabled,
  onOpenAuth,
  onCreateGame,
}) => {
  const formId = useId();
  const page = useNewGameDraft({
    user,
    requestedMapId: initialMapId,
    mapStudioEnabled,
    onOpenAuth,
    onCreateGame,
  });
  const { draft, context } = page;

  return (
    <main
      className={cx(styles.newGamePage, scrollbarStyles.thin)}
      data-testid="new-game-page"
    >
      <LobbyPageShell
        title="Host Game"
        subtitle="Set up your match, then share it with your players."
        headerActions={
          <Button
            variant="secondary"
            onClick={page.reset}
            title="Forget your last settings and start from a classic game"
            data-testid="new-game-reset"
          >
            <RotateCcw size={16} aria-hidden="true" />
            <span>Reset to Defaults</span>
          </Button>
        }
      >
        <div className={styles.columns}>
          <form
            id={formId}
            className={styles.form}
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void page.submit();
            }}
          >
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
            />
            <PaceSection pace={draft.pace} onPaceChange={page.setPace} />
            <PlayersSection
              rules={draft.rules}
              context={context}
              onRuleChange={page.setRule}
            />
            <VariantsSection
              rules={draft.rules}
              context={context}
              onRuleChange={page.setRule}
            />
          </form>
          <NewGamePreview
            user={user}
            draft={draft}
            context={context}
            problem={page.problem}
            error={page.error}
            creating={page.creating}
            formId={formId}
          />
        </div>
      </LobbyPageShell>
    </main>
  );
};
