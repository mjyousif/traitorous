import type { AuthUser } from '../types/diplomacy';
import { apiUrl, readErrorDetail } from './api';
import { getLocalStoredUser, setLocalStoredUser } from './localAuthStorage';
import { supabase } from './supabase';

export const MIN_PASSWORD_LEN = 6;

export function hasPasswordIdentity(user: AuthUser): boolean {
  if (user.authProviders && user.authProviders.length > 0) {
    return user.authProviders.includes('email');
  }
  return !user.id.startsWith('local_oauth_');
}

export function validateNewPassword(
  newPassword: string,
  confirmPassword: string,
): string | null {
  if (!newPassword || newPassword.length < MIN_PASSWORD_LEN) {
    return `Password must be at least ${MIN_PASSWORD_LEN} characters.`;
  }
  if (newPassword !== confirmPassword) {
    return 'Passwords do not match.';
  }
  return null;
}

export async function requestPasswordReset(
  identifier: string,
): Promise<{ sent: boolean; error: string | null }> {
  const clean = identifier.trim().replace(/\s+/g, ' ');
  if (!clean || (clean.includes('@') && clean.length < 3)) {
    return {
      sent: false,
      error: 'Please enter a valid email address or username.',
    };
  }
  if (!supabase) {
    return { sent: true, error: null };
  }
  try {
    const res = await fetch(apiUrl('/account/password-reset'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: clean,
        redirect_to: window.location.origin,
      }),
    });
    if (!res.ok) {
      return {
        sent: false,
        error: await readErrorDetail(
          res,
          'Unable to send password reset email right now.',
        ),
      };
    }
    return { sent: true, error: null };
  } catch {
    return { sent: false, error: 'Unable to reach the server.' };
  }
}

export async function updateAccountPassword(
  newPassword: string,
  confirmPassword: string,
  currentPassword?: string,
  currentEmail?: string | null,
): Promise<{ error: string | null }> {
  const validationError = validateNewPassword(newPassword, confirmPassword);
  if (validationError) {
    return { error: validationError };
  }
  if (!supabase) {
    return { error: null };
  }
  try {
    if (currentPassword !== undefined) {
      if (!currentPassword) {
        return { error: 'Please enter your current password.' };
      }
      if (!currentEmail) {
        return {
          error: 'Current email address is required to verify password.',
        };
      }
      const { error: verifyError } = await supabase.auth.signInWithPassword({
        email: currentEmail,
        password: currentPassword,
      });
      if (verifyError) {
        return { error: 'Current password is incorrect.' };
      }
    }
    const { error } = await supabase.auth.updateUser({
      password: newPassword,
    });
    return { error: error ? error.message : null };
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : 'Account unavailable.',
    };
  }
}

export async function updateAccountEmail(
  newEmail: string,
  currentEmail?: string | null,
): Promise<{ error: string | null; message?: string; user?: AuthUser }> {
  const clean = newEmail.trim().toLowerCase();
  if (!clean || !clean.includes('@') || clean.length < 3) {
    return { error: 'Please enter a valid email address.' };
  }
  if (currentEmail && clean === currentEmail.trim().toLowerCase()) {
    return { error: 'Please enter a different email address.' };
  }
  if (supabase) {
    try {
      const { error } = await supabase.auth.updateUser(
        { email: clean },
        { emailRedirectTo: window.location.origin },
      );
      if (error) return { error: error.message };
      return {
        error: null,
        message:
          'Confirmation links sent to both your current and new email addresses. Confirm both to finish the change.',
      };
    } catch (err) {
      return {
        error: err instanceof Error ? err.message : 'Account unavailable.',
      };
    }
  }
  const stored = getLocalStoredUser();
  const updatedUser = stored ? { ...stored, email: clean } : undefined;
  if (updatedUser) {
    setLocalStoredUser(updatedUser);
  }
  return {
    error: null,
    user: updatedUser,
    message: `Email updated to ${clean} (local dev mode).`,
  };
}
