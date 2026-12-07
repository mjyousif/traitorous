import { ScrollText } from 'lucide-react';
import type React from 'react';
import type { CopyrightAgent } from '../../lib/featureFlags';
import { PRIVACY_PATH } from '../../utils/viewMode';
import { CopyrightSection } from './CopyrightSection';
import { LegalContactLink } from './LegalContactLink';
import { LegalPage } from './LegalPage';

/** When the terms last changed. Update it with every change to what the page says. */
export const TERMS_UPDATED = '6 December 2026';

/** The path the terms are served at, linked from the lobby footer, sign-in and the account menu. */
export { TERMS_PATH } from '../../utils/viewMode';

export interface TermsOfServicePageProps {
  onBackToLobby: () => void;
  /** The registered DMCA agent from `/api/features`, or null until one is registered. */
  copyrightAgent: CopyrightAgent | null;
}

/**
 * The Terms of Service (`/terms`): who may play, acceptable use, the licence for what players
 * post, our right to remove content, the disclaimers, the trademark notice and the copyright
 * takedown process. See docs/features/terms-of-service.md.
 */
export const TermsOfServicePage: React.FC<TermsOfServicePageProps> = ({
  onBackToLobby,
  copyrightAgent,
}) => (
  <LegalPage
    title="Terms of Service"
    updated={TERMS_UPDATED}
    icon={<ScrollText size={26} />}
    pageTestId="terms-page"
    backTestId="terms-back-lobby-btn"
    onBackToLobby={onBackToLobby}
  >
    <h2>The short version</h2>
    <p>
      Traitorous is a free, independent fan project for playing a classic game
      of negotiation and betrayal online. Betray your rivals on the board as
      much as you like; treat the people behind them with respect. By using
      Traitorous you agree to these terms and to our{' '}
      <a href={PRIVACY_PATH}>Privacy Policy</a>. If you do not agree, please do
      not use the service.
    </p>

    <h2>Who can use Traitorous</h2>
    <p>
      You must be at least 13 years old, or 16 where the law of your country
      sets a higher age for using online services without a parent's consent. If
      you are under the age of majority where you live, a parent or guardian
      must agree to these terms for you. You are responsible for what happens on
      your account, so keep your sign-in details to yourself.
    </p>

    <h2>Acceptable use</h2>
    <p>
      Lying, scheming and breaking alliances inside a game are part of play.
      Outside the rules of the game, you must not:
    </p>
    <ul>
      <li>
        harass, threaten, bully or stalk other players, in press or anywhere
        else on the service;
      </li>
      <li>
        post hate speech, sexual content, or anything that attacks people for
        who they are;
      </li>
      <li>
        cheat: play more than one seat in a match through several accounts,
        collude with players you secretly control, use bugs to gain an edge, or
        interfere with another player's account;
      </li>
      <li>spam, advertise, or flood games or press with automated messages;</li>
      <li>
        impersonate another person, or pick a display name that is offensive or
        misleading;
      </li>
      <li>
        upload or post anything you do not have the right to share, including
        other people's art or maps;
      </li>
      <li>
        attack, overload, scrape or probe the service, or try to read anything
        that is hidden from you, such as other players' orders or private press.
      </li>
    </ul>

    <h2>What you post and upload</h2>
    <p>
      You keep ownership of what you create: your display name, press messages,
      and any maps or art you upload. So that we can run the service, you give
      us a worldwide, non-exclusive, royalty-free licence to store, copy,
      display, adapt (for example to resize or reformat it) and share that
      content within Traitorous, for as long as it is on the service. A map you
      publish may also be played by other players. Messages and moves that are
      part of a match's history stay with that match after you leave it.
    </p>
    <p>
      You promise that you have the rights to everything you upload, and that it
      does not break these terms or the law.
    </p>

    <h2>Removing content and accounts</h2>
    <p>
      We may remove or hide content, remove players from matches, and suspend or
      close accounts that break these terms or the law, or that put other
      players or the service at risk. We will usually tell you why, unless that
      would be unsafe or unlawful. You can stop using Traitorous at any time and
      delete your account yourself from Account Settings. If you cannot sign in,
      ask us to delete it at <LegalContactLink />.
    </p>

    <CopyrightSection copyrightAgent={copyrightAgent} />

    <h2>Trademarks</h2>
    <p>
      Traitorous is an independent fan project. Diplomacy is a registered
      trademark of Hasbro, Inc. Traitorous is not affiliated with, endorsed or
      sponsored by Hasbro, Inc. or Renegade Game Studios.
    </p>

    <h2>No warranty</h2>
    <p>
      Traitorous is provided free of charge, "as is" and "as available", without
      warranties of any kind, express or implied, including fitness for a
      particular purpose and non-infringement. Games may be interrupted, rolled
      back or lost, and features may change or end at any time.
    </p>

    <h2>Limitation of liability</h2>
    <p>
      To the fullest extent the law allows, the people who run Traitorous are
      not liable for any indirect, incidental, special or consequential damages,
      or for any loss of data, games or goodwill, arising from your use of the
      service. Because the service is free, our total liability to you for all
      claims is limited to US$50. Some places do not allow these limits, so they
      may not all apply to you; nothing here limits rights you have by law that
      cannot be waived.
    </p>

    <h2>Changes to these terms</h2>
    <p>
      We may update these terms as the service changes. When we do, we will
      update this page and the date at the top. If you keep using Traitorous
      after a change, the new terms apply.
    </p>

    <h2>Contact and reporting abuse</h2>
    <p>
      To report a player, content that breaks these terms, or a security
      problem, or to ask about these terms, email <LegalContactLink />. Tell us
      the match, the player's display name and what happened.
    </p>
  </LegalPage>
);
