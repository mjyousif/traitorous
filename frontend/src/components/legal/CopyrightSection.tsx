import type React from 'react';
import type { CopyrightAgent } from '../../lib/featureFlags';
import { LegalContactLink } from './LegalContactLink';

export interface CopyrightSectionProps {
  /** The registered DMCA agent from `/api/features`, or null until one is registered. */
  copyrightAgent: CopyrightAgent | null;
}

/** Where notices go: the registered agent, or our contact address until one is registered. */
const AgentDetails: React.FC<CopyrightSectionProps> = ({ copyrightAgent }) =>
  copyrightAgent ? (
    <>
      <p>
        Our designated agent for copyright notices, registered with the US
        Copyright Office as <strong>{copyrightAgent.designation}</strong>, is:
      </p>
      <address data-testid="dmca-agent">
        {copyrightAgent.name}
        <br />
        {copyrightAgent.address}
        <br />
        {copyrightAgent.phone}
        <br />
        <a href={`mailto:${copyrightAgent.email}`}>{copyrightAgent.email}</a>
      </address>
    </>
  ) : (
    <p data-testid="dmca-agent-pending">
      Send copyright notices to <LegalContactLink /> with "Copyright notice" in
      the subject line.
    </p>
  );

/**
 * Copyright and takedown notices under the US Digital Millennium Copyright Act (17 U.S.C. §512):
 * what a notice and a counter-notice must hold, the repeat-infringer policy, and the agent.
 */
export const CopyrightSection: React.FC<CopyrightSectionProps> = ({
  copyrightAgent,
}) => (
  <>
    <h2 id="copyright">Copyright and takedown notices</h2>
    <p>
      We respect the rights of creators and expect you to do the same. If you
      believe something on Traitorous, such as uploaded map art, a map name or a
      message, infringes your copyright, send us a notice that includes:
    </p>
    <ol>
      <li>your physical or electronic signature;</li>
      <li>the copyrighted work you say is infringed;</li>
      <li>
        the material you want removed, with enough detail for us to find it (for
        example the map's name or the page address);
      </li>
      <li>your name, postal address, phone number and email address;</li>
      <li>
        a statement that you believe in good faith that the use is not
        authorised by the copyright owner, its agent or the law; and
      </li>
      <li>
        a statement that the information in your notice is accurate and, under
        penalty of perjury, that you are the copyright owner or authorised to
        act for them.
      </li>
    </ol>
    <AgentDetails copyrightAgent={copyrightAgent} />
    <p>
      When we receive a complete notice we remove or disable the material and
      tell the person who posted it. If you posted it and believe it was removed
      by mistake, you can send a counter-notice with your signature, the
      material and where it appeared, a statement under penalty of perjury that
      you believe in good faith it was removed by mistake or misidentification,
      and your name, address and phone number with your consent to the
      jurisdiction of the federal court for your address (or, outside the United
      States, any court where we may be found) and to accept service from the
      person who sent the notice. Unless they tell us within 10 business days
      that they have gone to court, we may restore the material 10 to 14
      business days after we receive your counter-notice.
    </p>
    <p>
      Knowingly misrepresenting that material is infringing, or that it was
      removed by mistake, can make you liable for damages. We close the accounts
      of people who repeatedly infringe others' copyright.
    </p>
  </>
);
