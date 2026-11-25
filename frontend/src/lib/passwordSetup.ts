// Remembers, for this tab only, that the user was signed in by an email link
// and still has to choose a password, and why.
//
// Why it exists: two kinds of email link sign a user in without a password.
// - A "reset your password" link, for someone who has forgotten theirs.
// - An invite link, for someone an admin invited from the Supabase dashboard
//   (Authentication → Users → Invite). Invited accounts are created with no
//   password at all.
// The account page normally asks for the current password before changing
// it. Neither of these users can give one, so while this flag is set the page
// asks only for the new password. The flag is cleared as soon as the password
// is saved, or the user signs out.
//
// Why sessionStorage: it is the browser's per-tab scratch space. It survives
// a reload of the tab (so refreshing the account page does not strand the
// user) but is cleared when the tab closes, and other tabs cannot see it.
// Every call is wrapped in try/catch because the browser can refuse storage
// (some private-browsing modes, or blocked site data); then the flag simply
// lives for one page load.

/**
 * Why the user has to choose a password:
 * - 'recovery': they opened a "reset your password" link.
 * - 'invite': they accepted an invitation and have never had a password.
 */
export type PasswordSetupReason = 'recovery' | 'invite'

// The sessionStorage key, e.g. sessionStorage["ring-planner:password-setup"] === "invite".
const STORAGE_KEY = 'ring-planner:password-setup'

/** Why this tab must choose a password, or null if it need not. */
export function readPasswordSetup(): PasswordSetupReason | null {
  try {
    const value = sessionStorage.getItem(STORAGE_KEY)
    return value === 'recovery' || value === 'invite' ? value : null
  } catch {
    return null
  }
}

/**
 * Records why this tab must choose a password, e.g. 'invite'.
 * Pass null to clear it once the password is saved.
 */
export function writePasswordSetup(reason: PasswordSetupReason | null): void {
  try {
    if (reason) sessionStorage.setItem(STORAGE_KEY, reason)
    else sessionStorage.removeItem(STORAGE_KEY)
  } catch {
    // Storage unavailable: the flag lasts only until the page reloads.
  }
}
