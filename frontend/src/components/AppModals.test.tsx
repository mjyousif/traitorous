// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AuthUser,
  GameState,
  MultiplayerGameSummary,
  ValidationIssue,
} from '../types/diplomacy';
import { AppModals, type AppModalsProps } from './AppModals';

const { seen, stub } = vi.hoisted(() => {
  const seen: Record<string, any> = {};
  const stub = (name: string) => (p: any) => {
    seen[name] = p;
    return <div data-modal={name} />;
  };
  return { seen, stub };
});
vi.mock('./game/SanityCheckModal', () => ({
  SanityCheckModal: stub('sanity'),
}));
vi.mock('./game/SurrenderModal', () => ({
  SurrenderModal: stub('surrender'),
}));
vi.mock('./tools/SaveSandboxModal', () => ({
  SaveSandboxModal: stub('save'),
}));
vi.mock('./admin/AdminActionWarningModal', () => ({
  AdminActionWarningModal: stub('admin-warning'),
}));
vi.mock('./auth/AuthModal', () => ({ AuthModal: stub('auth') }));

const STATE = { season: 'Fall', year: 1903 } as GameState;
const USER = { id: 'u1', displayName: 'Ada' } as AuthUser;
const GAME = { game_id: 'mp_1' } as MultiplayerGameSummary;

function props(over: Partial<AppModalsProps> = {}): AppModalsProps {
  return {
    gameState: STATE,
    playerPower: 'FRANCE',
    sanityModalOpen: true,
    setSanityModalOpen: vi.fn(),
    sanityModalIssues: [],
    handleFinalizeClick: vi.fn(),
    setSelectedUnitId: vi.fn(),
    setHighlightedProvinces: vi.fn(),
    surrenderModalOpen: true,
    setSurrenderModalOpen: vi.fn(),
    surrenderModalGame: GAME,
    surrenderModalPower: 'FRANCE',
    handleSurrenderPower: vi.fn(),
    handleReleaseSeat: vi.fn(),
    handleHideGame: vi.fn(),
    handleDeleteSavedSandbox: vi.fn(),
    saveSandboxModalOpen: false,
    setSaveSandboxModalOpen: vi.fn(),
    savingSandbox: true,
    handleSaveSandboxToAccount: vi.fn(),
    fetchGamesList: vi.fn(async () => {}),
    triggerToast: vi.fn(),
    authUser: USER,
    setAuthUser: vi.fn(),
    authModalOpen: false,
    setAuthModalOpen: vi.fn(),
    authModalTab: 'signup',
    authModalReason: 'Why',
    confirmModal: <p>confirm here</p>,
    ...over,
  };
}

beforeEach(() => {
  for (const k of Object.keys(seen)) delete seen[k];
});

describe('AppModals', () => {
  it('renders only open modals in order, then the confirm prompt', async () => {
    const { container } = render(
      <AppModals
        {...props({ saveSandboxModalOpen: true, authModalOpen: true })}
      />,
    );
    await waitFor(() => {
      const order = [...container.children].map(
        (el) => el.getAttribute('data-modal') ?? el.textContent,
      );
      expect(order).toEqual([
        'sanity',
        'surrender',
        'save',
        'auth',
        'confirm here',
      ]);
    });
  });

  it('does not mount closed modals', () => {
    const { container } = render(
      <AppModals
        {...props({ sanityModalOpen: false, surrenderModalOpen: false })}
      />,
    );
    const order = [...container.children].map(
      (el) => el.getAttribute('data-modal') ?? el.textContent,
    );
    expect(order).toEqual(['confirm here']);
  });

  it('wires the Sanity Check modal', async () => {
    const p = props({ sanityModalIssues: [{} as ValidationIssue] });
    render(<AppModals {...p} />);
    await waitFor(() => expect(seen.sanity).toBeDefined());
    const s = seen.sanity;
    expect(s.isOpen).toBe(true);
    expect(s.power).toBe('FRANCE');
    expect(s.issues).toBe(p.sanityModalIssues);
    s.onClose();
    expect(p.setSanityModalOpen).toHaveBeenCalledWith(false);
    s.onConfirmFinalizeAnyway();
    expect(p.handleFinalizeClick).toHaveBeenCalledWith(true);
  });

  it('inspecting an issue closes the check, selects its unit and lights its provinces', async () => {
    const p = props();
    render(<AppModals {...p} />);
    await waitFor(() => expect(seen.sanity).toBeDefined());
    seen.sanity.onInspectIssue({ unit_ids: ['U1', 'U2'], provinces: ['BUR'] });
    expect(p.setSanityModalOpen).toHaveBeenCalledWith(false);
    expect(p.setSelectedUnitId).toHaveBeenCalledWith('U1');
    expect(p.setHighlightedProvinces).toHaveBeenCalledWith(['BUR']);
    vi.mocked(p.setSelectedUnitId).mockClear();
    seen.sanity.onInspectIssue({ unit_ids: [], provinces: [] });
    expect(p.setSelectedUnitId).not.toHaveBeenCalled();
    expect(p.setHighlightedProvinces).toHaveBeenLastCalledWith([]);
  });

  it('wires the Surrender & Leave modal', async () => {
    const p = props();
    render(<AppModals {...p} />);
    await waitFor(() => expect(seen.surrender).toBeDefined());
    const s = seen.surrender;
    expect(s.isOpen).toBe(true);
    expect(s.game).toBe(GAME);
    expect(s.power).toBe('FRANCE');
    expect(s.onSurrender).toBe(p.handleSurrenderPower);
    expect(s.onReleaseSeat).toBe(p.handleReleaseSeat);
    expect(s.onHideGame).toBe(p.handleHideGame);
    expect(s.onDeleteSandbox).toBe(p.handleDeleteSavedSandbox);
    s.onClose();
    expect(p.setSurrenderModalOpen).toHaveBeenCalledWith(false);
  });

  it('names a saved sandbox after the player, the turn and their power', async () => {
    const p = props({ saveSandboxModalOpen: true });
    render(<AppModals {...p} />);
    await waitFor(() => expect(seen.save).toBeDefined());
    const s = seen.save;
    expect(s.isOpen).toBe(true);
    expect(s.defaultName).toBe("Ada's Fall 1903 Study (France)");
    expect(s.saving).toBe(true);
    expect(s.onSave).toBe(p.handleSaveSandboxToAccount);
    s.onCancel();
    expect(p.setSaveSandboxModalOpen).toHaveBeenCalledWith(false);
    render(
      <AppModals {...props({ saveSandboxModalOpen: true, authUser: null })} />,
    );
    expect(seen.save.defaultName).toBe('Tactical Sandbox Study');
    const blank = { season: '', year: 0 } as unknown as GameState;
    render(
      <AppModals
        {...props({ saveSandboxModalOpen: true, gameState: blank })}
      />,
    );
    expect(seen.save.defaultName).toBe("Ada's Spring 1901 Study (France)");
  });

  it('wires the sign-in modal', async () => {
    const p = props({ authModalOpen: true });
    render(<AppModals {...p} />);
    await waitFor(() => expect(seen.auth).toBeDefined());
    const a = seen.auth;
    expect(a.isOpen).toBe(true);
    expect(a.initialTab).toBe('signup');
    expect(a.reasonBanner).toBe('Why');
    a.onClose();
    expect(p.setAuthModalOpen).toHaveBeenCalledWith(false);
    a.onSuccess(USER, 'Welcome');
    expect(p.setAuthUser).toHaveBeenCalledWith(USER);
    expect(p.triggerToast).toHaveBeenCalledWith('Welcome');
    expect(p.fetchGamesList).toHaveBeenCalledTimes(1);
    a.onSuccess(USER);
    expect(p.triggerToast).toHaveBeenCalledTimes(1);
    expect(p.fetchGamesList).toHaveBeenCalledTimes(2);
    expect(screen.getByText('confirm here')).toBeInTheDocument();
  });
});
