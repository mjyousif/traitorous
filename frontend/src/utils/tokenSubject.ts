/**
 * The user id (`sub` claim) inside an `Authorization: Bearer <jwt>` header, or null when
 * there is no header or the token cannot be read. It only labels whose data a reply holds;
 * the server verifies the token, so nothing here is trusted for access.
 */
export function bearerSubject(
  authorization: string | undefined,
): string | null {
  const payload = authorization?.match(/^Bearer [^.]+\.([^.]+)\./)?.[1];
  if (!payload) return null;
  try {
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
    const sub = JSON.parse(atob(padded))?.sub;
    return typeof sub === 'string' && sub ? sub : null;
  } catch {
    return null;
  }
}
