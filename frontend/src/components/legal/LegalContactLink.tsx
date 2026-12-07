import type React from 'react';

/**
 * Where legal mail goes: privacy and deletion requests, abuse reports, questions about the terms
 * and, until a DMCA agent is registered, copyright notices. Porkbun forwards it to the maintainer.
 */
export const LEGAL_CONTACT_EMAIL = 'privacy@traitoro.us';

/** A `mailto:` link to the legal contact address. */
export const LegalContactLink: React.FC = () => (
  <a href={`mailto:${LEGAL_CONTACT_EMAIL}`}>{LEGAL_CONTACT_EMAIL}</a>
);
