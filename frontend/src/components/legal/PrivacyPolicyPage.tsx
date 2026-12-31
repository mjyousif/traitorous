import type React from 'react';
import { LegalContactLink } from './LegalContactLink';
import { LegalPage } from './LegalPage';

/** When the policy text last changed. Update it with every change to what the page says. */
export const PRIVACY_POLICY_UPDATED = '30 December 2026';

const ContactLink = LegalContactLink;

/** The path the policy is served at, linked from sign-in and the account menu. */
export { PRIVACY_PATH } from '../../utils/viewMode';

export interface PrivacyPolicyPageProps {
  onBackToLobby: () => void;
}

/**
 * The privacy policy (`/privacy`). It describes what the app really stores, so a change to
 * accounts, press, logging, telemetry or browser storage must update it (see
 * docs/features/privacy-policy.md).
 */
export const PrivacyPolicyPage: React.FC<PrivacyPolicyPageProps> = () => (
  <LegalPage
    title="Privacy Policy"
    updated={PRIVACY_POLICY_UPDATED}
    pageTestId="privacy-policy-page"
  >
    <h2>The short version</h2>
    <p>
      Traitorous keeps only what it needs to run your games. We show no ads, run
      no analytics or tracking scripts, and never sell or share your data for
      marketing. You can watch public matches as a guest without an account;
      playing a match or making a sandbox needs one.
    </p>

    <h2>What we collect</h2>
    <ul>
      <li>
        <strong>Your account.</strong> If you sign up, we store your email
        address and a display name. If you sign in with Google or Discord, we
        receive the name and email address that service shares with us. If you
        add a passkey, we store only its public key; your device keeps the
        private part.
      </li>
      <li>
        <strong>Your profile.</strong> Your display name, the portrait you pick,
        and your career statistics and games are public, so other players can
        see who they are playing. Your email address is never shown to other
        players.
      </li>
      <li>
        <strong>Your games.</strong> The matches you host or join, your seats,
        the orders you give and each turn's results. Orders stay hidden from
        other players until their turn resolves, then become part of the match's
        public history.
      </li>
      <li>
        <strong>Press (chat).</strong> The messages you send in a match. A
        private message is shown only to the players in its thread. If you send
        a message anonymously, we still store who wrote it, so we can run the
        game, but we never show your name to anyone else.
      </li>
      <li>
        <strong>Turn emails.</strong> In matches with a long clock, we email you
        when a turn resolves and you have orders to give, and when the game
        ends. We keep whether you want these emails, which turns we have already
        emailed you about, and (if you choose one) your preferred email timezone
        to format deadlines. Your timezone is never shown to other players and
        can be cleared back to UTC at any time. You can turn emails off in
        Account Settings or with the link in any of them.
      </li>
      <li>
        <strong>Notifications.</strong> When a turn resolves and you have orders
        to give, or a match you play in ends, we keep a notice for your account
        so the bell at the top of the page can show it. A notice holds the
        match's name, the turn, your own country, the deadline and the winner,
        and whether you have read it. It never holds your orders, messages or
        other players' names.
      </li>
      <li>
        <strong>Display settings.</strong> Your piece style and similar
        preferences are kept in your browser, not on your account. Earlier
        versions also saved them to your account; we read that copy once, to
        bring your settings into your browser, and no longer update it.
      </li>
      <li>
        <strong>Server logs.</strong> Our hosting provider (Google Cloud)
        records each request to our servers, including your IP address, the page
        or address requested, your browser's user agent and the time. Our own
        performance measurements record only which kind of request it was,
        whether it worked and how long it took, with no user, game or address in
        them.
      </li>
      <li>
        <strong>Client crash reports.</strong> If the page hits a JavaScript or
        rendering error, your browser sends the error message, a trimmed
        component stack, the app version and the page template (such as{' '}
        <code>/game/:game_id</code>) to our server logs. We strip URL queries,
        game IDs, user IDs, email addresses and tokens, and never include your
        orders or press messages.
      </li>
    </ul>

    <h2>How we use it</h2>
    <ul>
      <li>To run your games, show your profile and deliver your messages.</li>
      <li>
        To email you when a turn resolves in your long matches, unless you turn
        that off. We send no marketing email.
      </li>
      <li>
        To show you which of your matches need you, with the notification bell.
      </li>
      <li>
        To keep the service secure, for example by limiting repeated wrong
        passcodes for a private match. We count those attempts by IP address in
        memory and do not save them.
      </li>
      <li>To find and fix errors and slow pages.</li>
      <li>
        To publish statistics about finished games, such as which countries win
        most often. These totals hold no names or account details.
      </li>
    </ul>

    <h2>Storage in your browser</h2>
    <p>
      We use your browser's local storage to keep you signed in and to remember
      your settings: your display preferences such as piece style, your panel
      widths, and which messages you have read. We use no advertising or
      tracking cookies.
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
        <strong>Resend</strong> delivers our emails: sign-in links, password
        resets and account confirmations, and turn emails. It receives your
        email address and the email's text (for a turn email, the match name,
        the turn and its deadline), never your orders or messages.
      </li>
      <li>
        <strong>Google</strong> or <strong>Discord</strong>, only if you choose
        to sign in with them.
      </li>
      <li>
        <strong>OpenAI</strong> checks non-empty press message text for hate
        content via its Moderation API when enabled; no account, game, or IP
        metadata is included in the request.
      </li>
      <li>
        <strong>Amazon Web Services (AWS Open Data)</strong> serves public
        elevation tiles (<code>elevation-tiles-prod</code>) directly to your
        browser when rendering topographic terrain on custom maps in Map Studio;
        AWS receives your IP address and the requested map tile coordinates,
        with no account or game data.
      </li>
    </ul>
    <p>
      These providers process data for us under their own terms and security
      practices. Your data may be stored and processed outside your country.
    </p>
    <p>
      The site's pages, fonts included, are served from our own servers. We load
      nothing from font, analytics or advertising services, so opening a page
      sends your IP address to no one else.
    </p>

    <h2>How long we keep it</h2>
    <ul>
      <li>
        Your account is kept until you delete it. Deleting it removes your
        account, email, display name and portrait straight away. Matches still
        being played carry on without you, with your countries left in civil
        disorder. Finished games keep your results and messages under the name
        "Former envoy", linked to no account, so the other players' histories
        stay whole. Sandboxes you saved are deleted.
      </li>
      <li>Server logs are deleted after 30 days.</li>
      <li>
        Notifications are deleted after 30 days, and straight away with your
        account or the match they are about.
      </li>
      <li>
        Statistics from finished games hold no personal data, so they are kept
        even after the game itself is deleted.
      </li>
    </ul>

    <h2>Your choices and rights</h2>
    <p>
      You can change your display name, portrait and settings from your account
      at any time, and delete your account yourself from Account Settings. You
      can also ask us for a copy of your data, ask us to correct it, or ask us
      to delete your account if you cannot sign in (see Contact below).
      Depending on where you live (for example in the EU or the UK), you may
      also have the right to object to or restrict how we use your data, and to
      complain to your local data protection authority.
    </p>

    <h2>Children</h2>
    <p>
      Traitorous is not meant for children under 13, and we do not knowingly
      collect their data. If you believe a child has made an account, contact us
      and we will delete it.
    </p>

    <h2>Changes to this policy</h2>
    <p>
      If we change what we collect or how we use it, we will update this page
      and the date at the top.
    </p>

    <h2>Contact</h2>
    <p>
      Message us at <ContactLink /> for any questions.
    </p>
  </LegalPage>
);
