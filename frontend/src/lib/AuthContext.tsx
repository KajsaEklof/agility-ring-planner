import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { Session, User } from '@supabase/supabase-js'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { supabase } from './supabase'
import { emailLinkType, hasAuthRedirectParams, isAuthCallbackPath, landedWithSession, landingLinkError } from './authRedirect'
import UpgradeModal, { type AccountReason } from '@/components/UpgradeModal'
import LoginModal, { type LoginMode } from '@/components/LoginModal'
import { readPasswordSetup, writePasswordSetup, type PasswordSetupReason } from './passwordSetup'
import ProGateModal from '@/components/ProGateModal'

type AuthContextType = {
  session: Session | null
  user: User | null
  loading: boolean
  // Entitlement from app_metadata.plan: 'beta' | 'pro' | null (free tier).
  // Server-written only; lands in the session on token refresh (ADR 0004).
  plan: string | null
  isPro: boolean
  signIn: (email: string, password: string) => Promise<{ error: string | null }>
  // signUp: (email: string, password: string) => Promise<{ error: string | null }>
  signOut: () => Promise<void>
  // Opens the account-upgrade modal if the current session is anonymous, then
  // calls onSuccess once the identity is linked. Calls onSuccess immediately if
  // the user already has a permanent account.
  // `reason` names the action that needs the account ('save' or 'export'), so
  // the dialog can explain that action instead of pitching accounts in
  // general. Leave it out when the visitor asked for an account directly
  // (the "Create account" buttons).
  requireAccount: (onSuccess: () => void, reason?: AccountReason) => void
  // Opens the log-in dialog. `mode` picks the form it opens on: 'login'
  // (the default) or 'forgot', the "reset your password" form.
  showLogin: (mode?: LoginMode) => void
  // Set while this tab was signed in by an email link and the user still has
  // to choose a password: 'recovery' after a "reset your password" link,
  // 'invite' after accepting an invitation; null otherwise. The account page
  // then asks only for the new password instead of the current one (see
  // passwordSetup.ts).
  passwordSetup: PasswordSetupReason | null
  // Marks this tab as needing a password, e.g. startPasswordSetup('invite')
  // once an invite link has signed the user in.
  startPasswordSetup: (reason: PasswordSetupReason) => void
  // Call once the password has been saved, to clear passwordSetup.
  finishPasswordSetup: () => void
  // Opens the pro-gate dialog, typically with the upgrade_required error
  // message returned by the API.
  showProGate: (message?: string) => void
}

const AuthContext = createContext<AuthContextType | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate()
  const [session, setSession] = useState<Session | null>(null)
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const [upgradeModalOpen, setUpgradeModalOpen] = useState(false)
  // Why the create-account dialog is open, e.g. 'export'; undefined when the
  // visitor opened it themselves. Picks the dialog's title and explanation.
  const [upgradeReason, setUpgradeReason] = useState<AccountReason | undefined>(undefined)
  const [loginModalOpen, setLoginModalOpen] = useState(false)
  // Which form the log-in dialog opens on, e.g. 'forgot'.
  const [loginMode, setLoginMode] = useState<LoginMode>('login')
  // Starts from sessionStorage so a reload of the account page mid-reset
  // keeps asking only for the new password. `useState(fn)` calls fn once, on
  // the first render.
  const [passwordSetup, setPasswordSetup] = useState(readPasswordSetup)
  const [proGateMessage, setProGateMessage] = useState<string | null>(null)
  const [proGateOpen, setProGateOpen] = useState(false)
  const pendingCallback = useRef<(() => void) | null>(null)
  // Set once the email link this page was opened from has been acted on, so
  // later sign-ins in the same page load (e.g. the account page checking the
  // current password) are not mistaken for it.
  const landingHandled = useRef(false)

  const plan = (user?.app_metadata?.plan as string | undefined) ?? null
  const isPro = plan === 'beta' || plan === 'pro'

  useEffect(() => {
    let cancelled = false

    // A confirmation link is landing on this page load. AuthCallback owns the
    // URL and will produce the session; minting an anonymous one here would
    // race the token exchange and could win it. A link that came back with an
    // error carries no session, so there is nothing to race and the visitor
    // still needs an anonymous session.
    const linkError = landingLinkError()
    const authRedirectLanding = hasAuthRedirectParams() && !linkError

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (cancelled) return

      // An email link that failed (expired, or already used) and landed on a
      // normal page rather than /auth/callback, which shows its own error.
      // Say what happened, offer a fresh link, and clear the error from the
      // address bar so a reload does not show it again.
      if (linkError && !isAuthCallbackPath()) {
        landingHandled.current = true
        toast.error(`${linkError.description}.`, {
          description: 'Email links work once and expire. You can ask for a password reset link instead.',
          duration: Infinity,
          closeButton: true,
          // Opens the log-in dialog on its reset form (what showLogin('forgot')
          // does; showLogin itself is declared further down).
          action: {
            label: 'Send reset link',
            onClick: () => {
              setLoginMode('forgot')
              setLoginModalOpen(true)
            },
          },
        })
        window.history.replaceState(null, '', window.location.pathname + window.location.search)
      }

      console.log('Initial session', session)
      if (session) {
        setSession(session)
        setUser(session.user)
        setLoading(false)
      } else if (authRedirectLanding) {
        setLoading(false)
      } else {
        // No session at all — create an anonymous one so every visitor has a
        // stable identity from the first page load.
        console.log('No session found, signing in anonymously')
        supabase.auth.signInAnonymously().then(({ data, error }) => {
          if (cancelled) return
          if (!error && data.session) {
            console.log('Anonymous session created', data.session)
            setSession(data.session)
            setUser(data.user)
          } else if (error) {
            console.error('Failed to create anonymous session', error, data)
          }
          setLoading(false)
        })
      }
    })

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      // console.log('Auth state changed', event, session)
      setSession(session)
      setUser(session?.user ?? null)

      // Supabase fires PASSWORD_RECOVERY instead of SIGNED_IN when the session
      // came from a "reset your password" link. Remember it for this tab until
      // the new password is saved. Signing out ends the reset too. (Invite
      // links fire a plain SIGNED_IN; they are handled below and in
      // AuthCallback.)
      if (event === 'PASSWORD_RECOVERY') {
        writePasswordSetup('recovery')
        setPasswordSetup('recovery')
      }
      if (event === 'SIGNED_OUT') {
        writePasswordSetup(null)
        setPasswordSetup(null)
      }

      // An email link that signed the user in on a normal page rather than on
      // /auth/callback (which toasts and decides where to go itself). Links
      // land here when their email template uses Supabase's default link,
      // which goes to the project's Site URL. By the time this event fires
      // the client has already wiped the tokens from the address bar, so the
      // copies captured at load (authRedirect.ts) are what tell us it was a
      // link. `landingHandled` makes this happen once per page load.
      const fromEmailLink =
        (event === 'SIGNED_IN' || event === 'PASSWORD_RECOVERY') &&
        !!session?.user &&
        !session.user.is_anonymous &&
        !isAuthCallbackPath() &&
        !landingHandled.current &&
        landedWithSession()
      if (fromEmailLink) {
        landingHandled.current = true
        const linkType = emailLinkType(new URLSearchParams(window.location.search))
        // Invited accounts have no password yet, and a reset link means the
        // old one is forgotten: either way, send them to choose one.
        if (linkType === 'invite' || linkType === 'recovery') {
          writePasswordSetup(linkType)
          setPasswordSetup(linkType)
          toast.success(
            linkType === 'invite'
              ? 'Welcome! Set a password for your account.'
              : 'You are signed in. Choose a new password.',
          )
          navigate('/account-settings')
          return
        }
      }

      // Email confirmation redirect: the sign-up confirmation link signed the
      // user in. Explicit password sign-ins are not from a link, so this
      // avoids showing the toast on normal sign-ins.
      if (event === 'SIGNED_IN' && session?.user && !session.user.is_anonymous && !isAuthCallbackPath()) {
        const isAuthRedirect = fromEmailLink
        if (isAuthRedirect) {
          // Clear the persistent "check your email" toast from UpgradeModal now
          // that the wait it describes is over. No-op if it was never shown.
          toast.dismiss('confirm-email')
           toast.success('Email confirmed! You are now logged in.', {
              id: 'success-confirm-email',
              duration: Infinity,
              closeButton: true,
            })
          navigate('/')
        } else {
          const allToasts = toast.getToasts();
          const confirmEmailToast = allToasts.find(toast => toast.id === 'confirm-email');
          if (confirmEmailToast) {
            toast.dismiss('confirm-email')
            toast.success('Email confirmed! You are now logged in.', {
              id: 'success-confirm-email',
              duration: Infinity,
              closeButton: true,
            })
          }
        }
      }
      if (event === 'SIGNED_OUT' && !session) {
        supabase.auth.signInAnonymously().then(({ data, error }) => {
          if (cancelled) return
          if (!error && data.session) {
            // console.log('Anonymous session created', data.session)
            setSession(data.session)
            setUser(data.user)
          } else if (error) {
            console.error('Failed to create anonymous session', error, data)
          }
          setLoading(false)
        })
      }

      // When an anonymous identity is upgraded to a permanent account, fire
      // any pending action that was waiting behind the upgrade modal.
      if (event === 'USER_UPDATED' && session?.user && !session.user.is_anonymous) {
        // console.log('User upgraded to permanent account, firing pending callback')
        // Covers the cross-tab case: confirming in another tab syncs the session
        // here and fires USER_UPDATED, so this tab's persistent "check your
        // email" toast is cleared even though it never saw the redirect.
        toast.dismiss('confirm-email')
        const cb = pendingCallback.current
        if (cb) {
          pendingCallback.current = null
          setUpgradeModalOpen(false)
          // Small delay to allow session state to propagate before the callback
          // makes authenticated requests.
          setTimeout(cb, 50)
        }
      }
    })

    return () => {
      cancelled = true
      subscription.unsubscribe()
    }
  }, [])

  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    return { error: error?.message ?? null }
  }

  // const signUp = async (email: string, password: string) => {
  //   const { error } = await supabase.auth.signUp({ email, password })
  //   return { error: error?.message ?? null }
  // }

  const signOut = async () => {
    await supabase.auth.signOut()
  }

  const requireAccount = (onSuccess: () => void, reason?: AccountReason) => {
    if (!user?.is_anonymous) {
      onSuccess()
      return
    }
    pendingCallback.current = onSuccess
    setUpgradeReason(reason)
    setUpgradeModalOpen(true)
  }

  const showLogin = (mode: LoginMode = 'login') => {
    setLoginMode(mode)
    setLoginModalOpen(true)
  }

  const startPasswordSetup = (reason: PasswordSetupReason) => {
    writePasswordSetup(reason)
    setPasswordSetup(reason)
  }

  const finishPasswordSetup = () => {
    writePasswordSetup(null)
    setPasswordSetup(null)
  }

  const showProGate = (message?: string) => {
    setProGateMessage(message ?? null)
    setProGateOpen(true)
  }

  return (
    <AuthContext.Provider
      value={{ session, user, loading, plan, isPro, signIn, signOut, requireAccount, showLogin, showProGate, passwordSetup, startPasswordSetup, finishPasswordSetup }}
    >
      {children}
      <UpgradeModal
        open={upgradeModalOpen}
        reason={upgradeReason}
        onClose={() => setUpgradeModalOpen(false)}
        onShowLogin={() => { setUpgradeModalOpen(false); setLoginModalOpen(true) }}
      />
      <LoginModal
        open={loginModalOpen}
        initialMode={loginMode}
        onClose={() => setLoginModalOpen(false)}
        onShowSignUp={() => { setLoginModalOpen(false); setUpgradeReason(undefined); setUpgradeModalOpen(true) }}
      />
      <ProGateModal
        open={proGateOpen}
        onClose={() => setProGateOpen(false)}
        message={proGateMessage}
      />
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
