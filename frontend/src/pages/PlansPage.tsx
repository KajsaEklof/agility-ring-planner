import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { Trash2, FolderOpen, Sparkles } from 'lucide-react'
import { authFetch } from '@/lib/api'
import { useAuth } from '@/lib/AuthContext'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardTitle } from '@/components/ui/card'
import type { ShowPlan } from '../types'
import { displayShowName } from '../lib/showName'

interface PlanMeta {
  id: string
  show_name: string
  agility_plaza_id?: string
  created_at: string
}

interface Props {
  onPlanLoaded: (plan: ShowPlan, savedId: string) => void
}

export default function PlansPage({ onPlanLoaded }: Props) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { user, requireAccount } = useAuth()
  const isAnon = user?.is_anonymous ?? true

  const { data: plans = [], isLoading, error } = useQuery<PlanMeta[]>({
    queryKey: ['plans'],
    queryFn: async () => {
      const res = await authFetch('/api/plans')
      const json = await res.json()
      if (!json.success) throw new Error(json.error)
      return json.plans
    },
  })

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await authFetch(`/api/plans/${id}`, { method: 'DELETE' })
      if (!res.ok) throw new Error('Delete failed')
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['plans'] })
      toast.success('Plan deleted')
    },
    onError: () => toast.error('Failed to delete plan'),
  })

  const openPlan = async (id: string) => {
    try {
      const res = await authFetch(`/api/plans/${id}`)
      const json = await res.json()
      if (!json.success) throw new Error(json.error)
      onPlanLoaded(json.plan, id)
      navigate('/plan')
    } catch {
      toast.error('Failed to load plan')
    }
  }

  return (
    <div className="max-w-2xl mx-auto p-8 flex flex-col gap-6">
      {/* <div className="flex items-center justify-between">
        <h1 className="text-3xl font-extrabold tracking-[-0.02em]">Saved plans</h1>
      </div> */}

      {/* Upsell card for anonymous users */}
      {isAnon && (
        <Card className="border-dashed">
          <CardContent className="flex items-center justify-between py-4 gap-4">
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

      {isLoading && <p className="text-muted-foreground">Loading plans…</p>}
      {error && <p className="text-destructive">Failed to load plans.</p>}

      {!isLoading && !error && plans.length === 0 && !isAnon && (
        <p className="text-muted-foreground">No saved plans yet. Import a show file to get started.</p>
      )}

      {!isLoading && !error && plans.length > 0 && (
        <div className="flex flex-col gap-3">
          {plans.map((p) => (
            <Card key={p.id}>
              <CardContent className="flex items-center justify-between py-4">
                <div>
                  <CardTitle className="text-base">{displayShowName(p.show_name)}</CardTitle>
                  {p.agility_plaza_id && <CardDescription>{p.agility_plaza_id}</CardDescription>}
                  <CardDescription className="text-xs mt-0.5">
                    {new Date(p.created_at).toLocaleDateString()}
                  </CardDescription>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => openPlan(p.id)}>
                    <FolderOpen className="h-4 w-4 mr-1" />
                    Open
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => deleteMutation.mutate(p.id)}
                    disabled={deleteMutation.isPending}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
