import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { PhaseTimer } from '../../types/diplomacy';
import {
  PhaseTimerWidget,
  type PhaseTimerWidgetProps,
} from './PhaseTimerWidget';

const voting: PhaseTimer = {
  stage: 'voting',
  deadline: 0,
  minutes: null,
  players: ['FRANCE', 'ENGLAND', 'ITALY'],
  votes: { FRANCE: '20' },
  extend_requests: [],
  pause_requests: [],
  seconds_left: null,
  ready_powers: [],
  remaining_seconds: 42,
  extensions_needed: 3,
  vote_minutes: [15, 20, 30],
  host_paused: false,
};
const running: PhaseTimer = {
  ...voting,
  stage: 'running',
  minutes: 15,
  remaining_seconds: 845,
};
const paused: PhaseTimer = {
  ...voting,
  stage: 'paused',
  remaining_seconds: null,
  ready_powers: ['ENGLAND'],
};

function render(props: Partial<PhaseTimerWidgetProps>): string {
  const noop = () => undefined;
  return renderToString(
    React.createElement(PhaseTimerWidget, {
      timer: null,
      seatPower: 'FRANCE',
      isHost: false,
      hypothetical: false,
      onStart: noop,
      onVote: noop,
      onExtend: noop,
      onReady: noop,
      ...props,
    }),
  );
}

describe('PhaseTimerWidget on a phone', () => {
  it('starts as a pill that says what the clock is doing', () => {
    const html = render({ compact: true, timer: running });
    expect(html).toContain('data-testid="phase-timer-pill"');
    expect(html).toContain('14:05');
    expect(html).not.toContain('5 Minutes');
    expect(html).not.toContain('data-testid="phase-timer-widget"');
  });

  it('labels each stage in one short line', () => {
    expect(render({ compact: true, timer: voting })).toContain('Vote · 0:42');
    expect(render({ compact: true, timer: paused })).toContain(
      'Paused · 1/3 ready',
    );
    expect(render({ compact: true, isHost: true })).toContain(
      'Start the clock',
    );
    expect(render({ compact: true })).toContain('No clock yet');
  });

  it('marks the pill while the real clock runs behind Hypothetical Mode', () => {
    expect(
      render({ compact: true, timer: running, hypothetical: true }),
    ).toContain('data-testid="phase-timer-pill-dot"');
    expect(render({ compact: true, timer: running })).not.toContain(
      'data-testid="phase-timer-pill-dot"',
    );
  });

  it('is unchanged on a wide screen', () => {
    const html = render({ timer: running });
    expect(html).toContain('data-testid="phase-timer-widget"');
    expect(html).not.toContain('data-testid="phase-timer-pill"');
    expect(html).not.toContain('data-testid="phase-timer-collapse"');
  });
});

describe('PhaseTimerWidget', () => {
  it('offers the start button to the host only', () => {
    expect(render({ isHost: true })).toContain('Start First Vote');
    const guest = render({ isHost: false });
    expect(guest).not.toContain('Start First Vote');
    expect(guest).toContain('Waiting for the host');
  });

  it('shows inactiveReason instead of active controls when the game is not running', () => {
    const html = render({
      isHost: true,
      inactiveReason: 'Turn clock starts once the match is active.',
    });
    expect(html).toContain('Turn Clock');
    expect(html).toContain('Turn clock starts once the match is active.');
    expect(html).not.toContain('Start First Vote');
  });

  it('shows the vote options and who has yet to vote without a large timer', () => {
    const html = render({ timer: voting });
    for (const option of ['15 min', '20 min', '30 min', 'Pause']) {
      expect(html).toContain(option);
    }
    expect(html).toContain('data-active="true"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).not.toContain('data-selected="true"');
    expect(html).not.toContain('role="timer"');
    expect(html).toContain('Yet to vote:');
    expect(html).toContain('England, Italy');
    expect(html).not.toContain('France, England');
  });

  it('shows the extend button without duplicating the large countdown clock', () => {
    const html = render({ timer: running });
    expect(html).not.toContain('role="timer"');
    expect(html.replace(/<!-- -->/g, '')).toContain('5 Minutes (0/3)');
    expect(html).not.toContain('Undo');
    const asked = render({
      timer: { ...running, extend_requests: ['FRANCE'] },
    });
    expect(asked).toContain('data-active="true"');
    expect(asked).toContain('aria-pressed="true"');
    expect(asked).toContain('· Undo');
  });

  it('shows who a paused game is waiting on', () => {
    const html = render({ timer: paused }).replace(/<!-- -->/g, '');
    expect(html).toContain('Game Paused');
    expect(html).toContain('Ready Up');
    expect(html).toContain('Ready 1/3');
    expect(html).toContain('Waiting on: France, Italy');
  });

  it('lets someone without a seat watch but not act', () => {
    const watching = render({ timer: running, seatPower: null });
    expect(watching).toContain('Clock is running.');
    expect(watching).not.toContain('5 Minutes');
    expect(render({ timer: paused, seatPower: 'TURKEY' })).not.toContain(
      'Ready Up',
    );
    expect(render({ timer: voting, seatPower: null })).toContain('disabled');
  });

  it('warns that the real clock runs on behind Hypothetical Mode', () => {
    expect(render({ timer: running, hypothetical: true })).toContain(
      'real clock is still running',
    );
    expect(render({ timer: running })).not.toContain(
      'real clock is still running',
    );
  });
});

describe('PhaseTimerWidget when the host takes over', () => {
  it('offers the lengths this vote opened with', () => {
    const html = render({ timer: { ...voting, vote_minutes: [10, 60] } });
    expect(html).toContain('10 min');
    expect(html).toContain('1 h');
    expect(html).not.toContain('20 min');
  });

  it('gives no ready-up during a host pause', () => {
    const html = render({ timer: { ...paused, host_paused: true } });
    expect(html).toContain('Paused by the Host');
    expect(html).not.toContain('data-testid="btn-timer-ready"');
    expect(render({ timer: paused })).toContain(
      'data-testid="btn-timer-ready"',
    );
  });

  it('says when a clock over a day out ends', () => {
    const html = render({
      timer: { ...running, remaining_seconds: 8 * 86400 + 13 * 3600 + 51 * 60 },
    });
    expect(html).toMatch(/Ends \w{3} /);
    expect(html).toContain('8 d 13 h left');
  });

  it('renders multiplayer consensus / resolution progress when consensusInfo is passed', () => {
    const html = render({
      timer: running,
      consensusInfo: {
        title: 'Resolution Progress: 1/2 Finalized',
        description: 'Waiting on: England',
        isWaitingForPlayers: false,
      },
    });
    expect(html).toContain('Resolution Progress: 1/2 Finalized');
    expect(html).toContain('Waiting on: England');
  });

  it('does not render resolution progress during the voting stage', () => {
    const html = render({
      timer: voting,
      consensusInfo: {
        title: 'Resolution Progress: 1/2 Finalized',
        description: 'Waiting on: England',
        isWaitingForPlayers: false,
      },
    });
    expect(html).toContain('Vote on how long this turn should last:');
    expect(html).not.toContain('Resolution Progress: 1/2 Finalized');
    expect(html).not.toContain('Waiting on: England');
  });
});
