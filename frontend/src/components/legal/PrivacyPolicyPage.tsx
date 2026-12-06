import { ArrowLeft, ShieldCheck } from 'lucide-react';
import type React from 'react';
import { cx } from '../../utils/cx';
import { Button } from '../ui/Button';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import styles from './PrivacyPolicyPage.module.css';

/** When the policy text last changed. Update it with every change to what the page says. */
export const PRIVACY_POLICY_UPDATED = '6 December 2026';

/** Where privacy questions and deletion requests go. */
export const PRIVACY_CONTACT_EMAIL = 'privacy@traitoro.us';

const ContactLink: React.FC = () => (
  <a href={`mailto:${PRIVACY_CONTACT_EMAIL}`}>{PRIVACY_CONTACT_EMAIL}</a>
);

/** The path the policy is served at, linked from sign-in and the account menu. */
export const PRIVACY_PATH = '/privacy';

export interface PrivacyPolicyPageProps {
  onBackToLobby: () => void;
}

/**
 * The privacy policy (`/privacy`). It describes what the app really stores, so a change to
 * accounts, press, logging, telemetry or browser storage must update it (see
 * docs/features/privacy-policy.md).
 */
export const PrivacyPolicyPage: React.FC<PrivacyPolicyPageProps> = ({
  onBackToLobby,
}) => (
  <main
    className={cx(styles.page, scrollbarStyles.thin)}
    data-testid="privacy-policy-page"
  >
    <div className={styles.inner}>
      <div className={styles.topNavRow}>
        <Button
          variant="ghost"
          size="sm"
          onClick={onBackToLobby}
          data-testid="privacy-back-lobby-btn"
        >
          <ArrowLeft size={14} />
          <span>Back to Lobby</span>
        </Button>
      </div>

      <header className={styles.headerCard}>
        <ShieldCheck size={26} className={styles.goldAccent} aria-hidden />
        <div className={styles.headerText}>
          <h1 className={styles.title}>Privacy Policy</h1>
          <p className={styles.subtitle}>
            Last updated {PRIVACY_POLICY_UPDATED}
          </p>
        </div>
      </header>

      <article className={styles.body}>
        <h2>The short version</h2>
        <p>
          Traitorous keeps only what it needs to run your games. We show no ads,
          run no analytics or tracking scripts, and never sell or share your
          data for marketing. You can watch public matches as a guest without an
          account; playing a match or making a sandbox needs one.
        </p>

        <h2>What we collect</h2>
        <ul>
          <li>
            <strong>Your account.</strong> If you sign up, we store your email
            address and a display name. If you sign in with Google or Discord,
            we receive the name and email address that service shares with us.
            If you add a passkey, we store only its public key; your device
            keeps the private part.
          </li>
          <li>
            <strong>Your profile.</strong> Your display name, the portrait you
            pick, and your career statistics and games are public, so other
            players can see who they are playing. Your email address is never
            shown to other players.
          </li>
          <li>
            <strong>Your games.</strong> The matches you host or join, your
            seats, the orders you give and each turn's results. Orders stay
            hidden from other players until their turn resolves, then become
            part of the match's public history.
          </li>
          <li>
            <strong>Press (chat).</strong> The messages you send in a match. A
            private message is shown only to the players in its thread. If you
            send a message anonymously, we still store who wrote it, so we can
            run the game, but we never show your name to anyone else.
          </li>
          <li>
            <strong>Display settings.</strong> Your piece style and similar
            preferences, saved to your account so they follow you between
            devices.
          </li>
          <li>
            <strong>Server logs.</strong> Our hosting provider (Google Cloud)
            records each request to our servers, including your IP address, the
            page or address requested, your browser's user agent and the time.
            Our own performance measurements record only which kind of request
            it was, whether it worked and how long it took, with no user, game
            or address in them.
          </li>
        </ul>

        <h2>How we use it</h2>
        <ul>
          <li>
            To run your games, show your profile and deliver your messages.
          </li>
          <li>
            To keep the service secure, for example by limiting repeated wrong
            passcodes for a private match. We count those attempts by IP address
            in memory and do not save them.
          </li>
          <li>To find and fix errors and slow pages.</li>
          <li>
            To publish statistics about finished games, such as which countries
            win most often. These totals hold no names or account details.
          </li>
        </ul>

        <h2>Storage in your browser</h2>
        <p>
          We use your browser's local storage to keep you signed in and to
          remember your settings: your display preferences such as piece style,
          your panel widths, whether order cards are compact, and which messages
          you have read. We use no advertising or tracking cookies.
        </p>

        <h2>Who processes your data</h2>
        <ul>
          <li>
            <strong>Supabase</strong> hosts our database and sign-in.
          </li>
          <li>
            <strong>Google Cloud</strong> runs our servers and keeps their logs.
          </li>
          <li>
            <strong>Google</strong> or <strong>Discord</strong>, only if you
            choose to sign in with them.
          </li>
        </ul>
        <p>
          These providers process data for us under their own terms and security
          practices. Your data may be stored and processed outside your country.
        </p>
        <p>
          The site's pages, fonts included, are served from our own servers. We
          load nothing from font, analytics or advertising services, so opening
          a page sends your IP address to no one else.
        </p>

        <h2>How long we keep it</h2>
        <ul>
          <li>
            Your account and games are kept until you ask us to delete them.
          </li>
          <li>Server logs are deleted after 30 days.</li>
          <li>
            Statistics from finished games hold no personal data, so they are
            kept even after the game itself is deleted.
          </li>
        </ul>

        <h2>Your choices and rights</h2>
        <p>
          You can change your display name, portrait and settings from your
          account at any time. To get a copy of your data, correct it, or delete
          your account, email us at <ContactLink />. Depending on where you live
          (for example in the EU, the UK or California), you may also have the
          right to object to or restrict how we use your data, and to complain
          to your local data protection authority.
        </p>

        <h2>Children</h2>
        <p>
          Traitorous is not meant for children under 13, and we do not knowingly
          collect their data. If you believe a child has made an account,
          contact us and we will delete it.
        </p>

        <h2>Changes to this policy</h2>
        <p>
          If we change what we collect or how we use it, we will update this
          page and the date at the top.
        </p>

        <h2>Contact</h2>
        <p>
          Questions about your privacy go to <ContactLink />.
        </p>
      </article>
    </div>
  </main>
);
