import { ArrowLeft, RotateCcw } from 'lucide-react';
import type React from 'react';
import { useId } from 'react';
import { useCopyFeedback } from '../../hooks/useCopyFeedback';
import type {
  AuthUser,
  MultiplayerGameSummary,
  Power,
} from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import type { NewGameDraft } from '../../utils/newGameDraft';
import {
  type CopyField,
  PrivateCampaignCreatedModal,
} from '../lobby/PrivateCampaignCreatedModal';
import { Button } from '../ui/Button';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import { useNewGameDraft } from './hooks/useNewGameDraft';
import styles from './NewGamePage.module.css';
import { NewGamePreview } from './NewGamePreview';
import { BasicsSection } from './sections/BasicsSection';
import { PlayersSection } from './sections/PlayersSection';
import { VariantsSection } from './sections/VariantsSection';

export interface NewGamePageProps {
  user: AuthUser | null;
  /** A map picked in Map Studio, which the page opens on. */
  initialMapId: string | null;
  mapStudioEnabled: boolean;
  onBackToLobby: () => void;
  onOpenAuth: (reason?: string, tab?: 'signin' | 'signup') => void;
  /** Creates the match; throws with the server's reason when it cannot. */
  onCreateGame: (
    draft: NewGameDraft,
  ) => Promise<MultiplayerGameSummary | undefined>;
  /** Takes the host to the board of a private game once they have its passcode. */
  onEnterGame: (gameId: string, power: Power) => Promise<void>;
}

/**
 * `/new`: hosting a game. The essentials come first (name, who can join, countries), the
 * variants after them, and the starting board with a summary of the game stays beside the form.
 */
export const NewGamePage: React.FC<NewGamePageProps> = ({
  user,
  initialMapId,
  mapStudioEnabled,
  onBackToLobby,
  onOpenAuth,
  onCreateGame,
  onEnterGame,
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
  const { copied, failed, copy } = useCopyFeedback();

  return (
    <main
      className={cx(styles.page, scrollbarStyles.thin)}
      data-testid="new-game-page"
    >
      <div className={styles.inner}>
        <div className={styles.topRow}>
          <Button
            variant="ghost"
            size="sm"
            onClick={onBackToLobby}
            data-testid="new-game-back"
          >
            <ArrowLeft size={14} />
            <span>Back to Lobby</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={page.reset}
            title="Forget your last settings and start from a classic game"
            data-testid="new-game-reset"
          >
            <RotateCcw size={14} />
            <span>Reset to defaults</span>
          </Button>
        </div>
        <header className={styles.header}>
          <h1 className={styles.title}>New game</h1>
          <p className={styles.lead}>
            Set up your match, then share it with your players.
          </p>
        </header>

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
            <PlayersSection
              mapId={draft.mapId}
              power={draft.power}
              onPowerChange={page.setPower}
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
      </div>

      <PrivateCampaignCreatedModal
        createdPrivateModal={page.createdPrivate}
        onClose={() => {
          const created = page.createdPrivate;
          if (created) void onEnterGame(created.gameId, created.power);
        }}
        handleCopy={copy}
        copiedGameId={copied === 'gid'}
        copiedLink={copied === 'link'}
        copiedPasscode={copied === 'pw'}
        copyFailed={failed as CopyField | null}
      />
    </main>
  );
};
