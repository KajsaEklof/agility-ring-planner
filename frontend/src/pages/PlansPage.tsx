import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { Trash2, FolderOpen, Sparkles, CircleAlert } from 'lucide-react'
import { authFetch } from '@/lib/api'
import { useAuth } from '@/lib/AuthContext'
import { useCurrentPlan } from '@/lib/PlanContext'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardTitle } from '@/components/ui/card'
import ConfirmDialog from '../components/ConfirmDialog'
import type { ShowPlan } from '../types'
import { displayShowName } from '../lib/showName'

/**
 * One row of the saved-plans list, as GET /api/plans returns it (planMeta in
 * plans.go). Only what the list shows; the plan itself is fetched on Open.
 *
 * - `id`: the plan's id in the account, e.g. "3f2c9a1e-…".
 * - `show_name`: e.g. "Kelluki September Show".
 * - `agility_plaza_id` (may be missing): the show's Agility Plaza ID.
 * - `created_at`: when it was first saved, as an ISO date-time string, e.g.
 *   "2026-09-01T18:22:05Z".
 */
interface PlanMeta {
  id: string
  show_name: string
  agility_plaza_id?: string
  created_at: string
}

interface Props {
  /** Puts an opened plan on the board, with the id it is saved under. */
  onPlanLoaded: (plan: ShowPlan, savedId: string) => void
}

/**
 * Why a saved plan could not be opened, worded for the organiser. Thrown by
 * `openPlan`'s fetch and shown in a toast.
 */
class OpenPlanError extends Error {}

/**
 * The Saved Plans page (`/plans`): the organiser's saved shows, each with Open
 * and Delete. A visitor without an account sees an invitation to create one.
 *
 * Both actions here can throw work away, so both ask first:
 * - Delete always asks, because a deleted plan is gone for good.
 * - Open asks only when the plan on the board has unsaved changes, because
 *   opening another plan replaces it.
 */
export default function PlansPage({ onPlanLoaded }: Props) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { user, requireAccount } = useAuth()
  const isAnon = user?.is_anonymous ?? true
  // The plan on the board, so this page can warn before replacing unsaved
  // work and can let the board know when its saved copy is deleted.
  const { plan: boardPlan, savedPlanId, hasUnsavedChanges, forgetSavedPlan } = useCurrentPlan()

  // Which confirm dialog is showing ('delete', 'open' or null for none), and
  // the row it is about, so the dialog can name the show. The row is kept
  // after the dialog closes so its title doesn't go blank while it fades out.
  const [confirming, setConfirming] = useState<'delete' | 'open' | null>(null)
  const [target, setTarget] = useState<PlanMeta | null>(null)
  const ask = (kind: 'delete' | 'open', row: PlanMeta) => {
    setTarget(row)
    setConfirming(kind)
  }

  // useQuery fetches the list and caches it under the key ['plans'];
  // `refetch` runs the fetch again (the Try again button below).
  const { data: plans = [], isLoading, error, refetch, isFetching } = useQuery<PlanMeta[]>({
    queryKey: ['plans'],
    queryFn: async () => {
      const res = await authFetch('/api/plans')
      const json = await res.json()
      if (!json.success) throw new Error(json.error)
      return json.plans
    },
  })

  // useMutation wraps a change on the server. `mutate(row)` starts it;
  // `variables` is the row it was last started with, so the list can show
  // "Deleting…" on that one row only.
  const deleteMutation = useMutation({
    mutationFn: async (row: PlanMeta) => {
      const res = await authFetch(`/api/plans/${row.id}`, { method: 'DELETE' })
      if (!res.ok) throw new Error(`Delete failed (${res.status})`)
    },
    onSuccess: (_data, row) => {
      // If this was the plan on the board, the board keeps it as an unsaved
      // plan; its next Save creates a new saved plan.
      forgetSavedPlan(row.id)
      queryClient.invalidateQueries({ queryKey: ['plans'] })
      toast.success(`“${displayShowName(row.show_name)}” deleted`)
    },
    onError: (_error, row) =>
      toast.error(`Couldn't delete “${displayShowName(row.show_name)}”. Check your internet connection and try again.`),
  })

  // Fetches a saved plan and puts it on the board.
  const openPlan = async (row: PlanMeta) => {
    const name = displayShowName(row.show_name)
    try {
      let res: Response
      try {
        res = await authFetch(`/api/plans/${row.id}`)
      } catch {
        // fetch() throws only when no answer arrived at all, e.g. offline.
        throw new OpenPlanError(`Couldn't open “${name}”. Check your internet connection and try again.`)
      }
      if (res.status === 404) {
        // Deleted since the list was loaded, e.g. in another tab.
        queryClient.invalidateQueries({ queryKey: ['plans'] })
        throw new OpenPlanError(`“${name}” is no longer in your account.`)
      }
      // .catch(() => null): a body that isn't JSON (an error page) becomes null.
      const json = await res.json().catch(() => null)
      if (!json?.success) {
        throw new OpenPlanError(`Couldn't open “${name}” just now. Please try again in a minute.`)
      }
      onPlanLoaded(json.plan, row.id)
      navigate('/plan')
    } catch (e) {
      toast.error(e instanceof OpenPlanError ? e.message : `Couldn't open “${name}”. Please try again.`)
    }
  }

  // Open goes straight ahead unless that would replace unsaved changes.
  const requestOpen = (row: PlanMeta) => {
    if (hasUnsavedChanges) ask('open', row)
    else openPlan(row)
  }

  // The name of the show on the board, for the "replace it?" question.
  const boardName = boardPlan ? displayShowName(boardPlan.showName) : ''
  // The name of the show a confirm dialog is about.
  const targetName = target ? displayShowName(target.show_name) : ''

  return (
    <div className="max-w-2xl mx-auto p-8 flex flex-col gap-6">
      {/* <div className="flex items-center justify-between">
        <h1 className="text-3xl font-extrabold tracking-[-0.02em]">Saved plans</h1>
      </div> */}

      {/* Upsell card for anonymous users */}
      {isAnon && (
        <Card className="border-dashed">
          {/* Side by side from 640px (`sm:`); on a phone the button goes
              under the words, so the title isn't squeezed onto three lines. */}
          <CardContent className="flex flex-col items-start gap-4 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <Sparkles className="h-5 w-5 text-muted-foreground mt-0.5 shrink-0" />
              <div>
                <CardTitle>Save multiple ring plans</CardTitle>
                <CardDescription className="mt-0.5">
                  Create an account to keep all your shows in one place and unlock exports.
                </CardDescription>
              </div>
            </div>
            <Button
              onClick={() => requireAccount(() => queryClient.invalidateQueries({ queryKey: ['plans'] }))}
              className="shrink-0"
            >
              Create account
            </Button>
          </CardContent>
        </Card>
      )}

      {isLoading && <p className="text-muted-foreground">Loading your saved plans…</p>}

      {/* An error in ink with an icon and a way to recover: red is kept for
          clashes (DESIGN.md, the Red Pen Rule). role="alert" reads it out as
          soon as it appears. */}
      {error && (
        <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <p className="flex items-center gap-2 font-bold">
            <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
            Couldn't load your saved plans.
          </p>
          <Button size="sm" variant="outline" onClick={() => refetch()} disabled={isFetching}>
            {isFetching ? 'Trying again…' : 'Try again'}
          </Button>
        </div>
      )}

      {!isLoading && !error && plans.length === 0 && !isAnon && (
        <p className="text-muted-foreground">No saved plans yet. Import a show file to get started.</p>
      )}

      {!isLoading && !error && plans.length > 0 && (
        <div className="flex flex-col gap-3">
          {plans.map((p) => {
            const name = displayShowName(p.show_name)
            const deleting = deleteMutation.isPending && deleteMutation.variables?.id === p.id
            return (
              <Card key={p.id}>
                <CardContent className="flex items-center justify-between gap-4 py-4">
                  {/* min-w-0 lets a long show name wrap inside the row
                      instead of pushing the buttons out of the card. */}
                  <div className="min-w-0">
                    <CardTitle className="text-base break-words">{name}</CardTitle>
                    {p.agility_plaza_id && <CardDescription>{p.agility_plaza_id}</CardDescription>}
                    <CardDescription className="text-xs mt-0.5">
                      {new Date(p.created_at).toLocaleDateString()}
                    </CardDescription>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    {/* Each label carries the show's name for screen readers,
                        which otherwise hear a column of identical "Open" and
                        "Delete" buttons. */}
                    <Button size="sm" variant="outline" onClick={() => requestOpen(p)} aria-label={`Open ${name}`}>
                      <FolderOpen aria-hidden="true" />
                      Open
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => ask('delete', p)}
                      disabled={deleting}
                      aria-label={`Delete ${name}`}
                    >
                      <Trash2 aria-hidden="true" />
                      {deleting ? 'Deleting…' : 'Delete'}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      <ConfirmDialog
        open={confirming === 'delete'}
        title={`Delete “${targetName}”?`}
        confirmLabel="Delete plan"
        onCancel={() => setConfirming(null)}
        onConfirm={() => {
          if (target) deleteMutation.mutate(target)
          setConfirming(null)
        }}
      >
        It will be removed from your account, and this can't be undone.
        {target?.id === savedPlanId &&
          ' It is open on the board now: it stays there, but as a plan that isn’t saved.'}
      </ConfirmDialog>

      <ConfirmDialog
        open={confirming === 'open'}
        title={`Open “${targetName}”?`}
        confirmLabel="Discard changes and open"
        onCancel={() => setConfirming(null)}
        onConfirm={() => {
          if (target) openPlan(target)
          setConfirming(null)
        }}
      >
        {target?.id === savedPlanId
          ? `Your changes to “${boardName}” aren't saved. Opening it again goes back to the last saved version.`
          : `Your changes to “${boardName}” aren't saved. Opening another plan replaces it on the board.`}
      </ConfirmDialog>
    </div>
  )
}
