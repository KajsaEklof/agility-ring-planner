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
import UpgradeModal from '@/components/UpgradeModal'
import LoginModal from '@/components/LoginModal'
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
  signUp: (email: string, password: string) => Promise<{ error: string | null }>
  signOut: () => Promise<void>
  // Opens the account-upgrade modal if the current session is anonymous, then
  // calls onSuccess once the identity is linked. Calls onSuccess immediately if
  // the user already has a permanent account.
  requireAccount: (onSuccess: () => void) => void
  showLogin: () => void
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
  const [loginModalOpen, setLoginModalOpen] = useState(false)
  const [proGateMessage, setProGateMessage] = useState<string | null>(null)
  const [proGateOpen, setProGateOpen] = useState(false)
  const pendingCallback = useRef<(() => void) | null>(null)

  const plan = (user?.app_metadata?.plan as string | undefined) ?? null
  const isPro = plan === 'beta' || plan === 'pro'

  useEffect(() => {
    let cancelled = false

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (cancelled) return
      console.log('Initial session', session)
      if (session) {
        setSession(session)
        setUser(session.user)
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
      setSession(session)
      setUser(session?.user ?? null)

      // Email confirmation redirect: Supabase fires SIGNED_IN and appends auth
      // tokens to the URL. Explicit password sign-ins don't touch the URL, so
      // this check avoids showing the toast on normal sign-ins from LoginPage.
      if (event === 'SIGNED_IN' && session?.user && !session.user.is_anonymous) {
        const isAuthRedirect =
          window.location.hash.includes('access_token') ||
          new URLSearchParams(window.location.search).has('code')
        if (isAuthRedirect) {
          toast.success('Email confirmed! You are now signed in.')
          navigate('/')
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

  const signUp = async (email: string, password: string) => {
    const { error } = await supabase.auth.signUp({ email, password })
    return { error: error?.message ?? null }
  }

  const signOut = async () => {
    await supabase.auth.signOut()
  }

  const requireAccount = (onSuccess: () => void) => {
    if (!user?.is_anonymous) {
      onSuccess()
      return
    }
    pendingCallback.current = onSuccess
    setUpgradeModalOpen(true)
  }

  const showLogin = () => setLoginModalOpen(true)

  const showProGate = (message?: string) => {
    setProGateMessage(message ?? null)
    setProGateOpen(true)
  }

  return (
    <AuthContext.Provider
      value={{ session, user, loading, plan, isPro, signIn, signUp, signOut, requireAccount, showLogin, showProGate }}
    >
      {children}
      <UpgradeModal
        open={upgradeModalOpen}
        onClose={() => setUpgradeModalOpen(false)}
        onShowLogin={() => { setUpgradeModalOpen(false); setLoginModalOpen(true) }}
      />
      <LoginModal
        open={loginModalOpen}
        onClose={() => setLoginModalOpen(false)}
        onShowSignUp={() => { setLoginModalOpen(false); setUpgradeModalOpen(true) }}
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
