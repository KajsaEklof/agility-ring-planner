import { useState } from 'react'
import { toast } from 'sonner'
import { Download, Settings, Save } from 'lucide-react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { authFetch } from '@/lib/api'
import { useAuth } from '@/lib/AuthContext'
import type { ShowPlan, DayPlan, TimingConfig } from '../types'
import { recalculateDayPlan } from '../lib/timing'
import DayPlanView from '../components/DayPlanView'
import SettingsDrawer from '../components/SettingsDrawer'

interface Props {
  plan: ShowPlan
  onPlanChange: (plan: ShowPlan) => void
  savedPlanId: string | null
  onSaved: (id: string) => void
}

export default function PlanPage({ plan, onPlanChange, savedPlanId, onSaved }: Props) {
  const { requireAccount, showProGate } = useAuth()
  const [exporting, setExporting] = useState(false)
  const [saving, setSaving] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)

  const updateDay = (index: number, day: DayPlan) => {
    const dayPlans = [...plan.dayPlans]
    dayPlans[index] = day
    onPlanChange({ ...plan, dayPlans })
  }

  const updateTiming = (timing: TimingConfig) => {
    onPlanChange({
      ...plan,
      timing,
      dayPlans: plan.dayPlans.map(d => recalculateDayPlan(d, timing)),
    })
  }

  const totalClashes = plan.dayPlans.reduce((n, d) => n + (d.clashes?.length ?? 0), 0)

  // Saves the plan (POST first time, PATCH thereafter) and returns the saved
  // plan id, or null when the save was rejected — a free-tier quota rejection
  // opens the pro-gate dialog instead of a toast.
  const persistPlan = async (type: 'save' | 'export'): Promise<string | null> => {
    const body = JSON.stringify({
      showName: plan.showName || 'Untitled plan',
      agilityPlazaId: plan.identifier,
      plan,
    })

    const res = savedPlanId
      ? await authFetch(`/api/plans/${savedPlanId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body,
        })
      : await authFetch('/api/plans', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
        })

    const json = await res.json()
    if (json.code === 'upgrade_required') {
      if (type === 'export') {
        showProGate("Free accounts can't export plans. Join the beta to unlock exports.")
        return null
      }
      showProGate(json.error)
      return null
    }
    if (!json.success) throw new Error(json.error)
    if (!savedPlanId) onSaved(json.id)
    return savedPlanId ?? json.id
  }

  // Export goes through the saved plan: save first, then download the XLSX
  // from /api/plans/{id}/export.
  const doExport = async () => {
    setExporting(true)
    try {
      const id = await persistPlan('export')
      if (!id) return
      const res = await authFetch(`/api/plans/${id}/export`, { method: 'POST' })
      if (!res.ok) {
        const json = await res.json().catch(() => null)
        console.error('Export failed', res.status, json)
        if (json?.code === 'upgrade_required') {
          showProGate(json.error)
          return
        }
        throw new Error(json?.error ?? 'Export failed')
      }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'ring-plan.xlsx'
      a.click()
      URL.revokeObjectURL(url)
      toast.success('ring-plan.xlsx downloaded')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Export failed')
    } finally {
      setTimeout(() => setExporting(false), 500) // keep button disabled briefly to prevent double-clicks
    }
  }

  const doSave = async () => {
    setSaving(true)
    try {
      const id = await persistPlan('save')
      if (id) toast.success('Plan saved')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  // Both save and export require a real (non-anonymous) account.
  // requireAccount opens the upgrade modal for anonymous users and fires the
  // action automatically once the identity is linked.
  const exportPlan = () => requireAccount(doExport)
  const savePlan = () => requireAccount(doSave)

  return (
    // h-screen rather than min-h-screen: the board below scrolls internally, so
    // the page itself must not. That bounded height is what gives the ring
    // headers and time gutter something to stick to.
    <div className="h-screen bg-background flex flex-col overflow-hidden">
      {/* Header */}
      <header className="border-b bg-background/95 backdrop-blur z-10 shrink-0">
        <div className="max-w-screen-2xl mx-auto px-6 py-3 flex items-center gap-4">
          <div>
            <h1 className="text-lg font-semibold tracking-tight">
              {plan.showName}
            </h1>
            {plan.identifier && (
              <p className="text-xs text-muted-foreground">Agility Plaza Show ID: {plan.identifier}</p>
            )}
          </div>
          <div className="ml-auto flex items-center gap-3">
            {totalClashes > 0 && (
              <Badge variant="destructive">{totalClashes} clash{totalClashes !== 1 ? 'es' : ''}</Badge>
            )}
            {totalClashes === 0 && plan.dayPlans.length > 0 && (
              <Badge variant="outline" className="text-green-600 border-green-200">Clash-free</Badge>
            )}
            <Separator orientation="vertical" className="h-6" />
            <Button
              variant="ghost"
              onClick={() => setSettingsOpen(true)}
              className="gap-1.5"
            >
              <Settings size={14} />
              Show settings
            </Button>
<Button variant="ghost" onClick={savePlan} disabled={saving} className="gap-1.5 min-w-[90px]">
              <Save size={14} />
              {saving ? 'Saving…' : savedPlanId ? 'Save' : 'Save plan'}
            </Button>
            <Button  variant="outline" onClick={exportPlan} disabled={exporting} className="min-w-[110px]">
              <Download size={14} />
              {exporting ? 'Exporting…' : 'Export'}
            </Button>
          </div>
        </div>
      </header>

      {/* Day tabs. No overflow-x-hidden here: CSS promotes the other axis from
          visible to auto, which would silently make this the vertical scroller
          and strand every sticky element inside the board. */}
      <main className="flex-1 min-h-0 mx-auto w-full px-6 py-6 flex flex-col">
        {plan.dayPlans.length === 0 ? (
          <div className="text-center text-muted-foreground py-24">No day plans found in this file.</div>
        ) : (
          <Tabs defaultValue={plan.dayPlans[0].date} className="flex-1 min-h-0">
            <TabsList className="mb-6 shrink-0">
              {plan.dayPlans.map((day) => (
                <TabsTrigger key={day.date} value={day.date} className="relative">
                  {day.date}
                  {(day.clashes?.length ?? 0) > 0 && (
                    <span className="ml-1.5 inline-flex items-center justify-center w-4 h-4 text-[10px] rounded-full bg-destructive text-destructive-foreground">
                      {day.clashes.length}
                    </span>
                  )}
                </TabsTrigger>
              ))}
            </TabsList>

            {plan.dayPlans.map((day, i) => (
              <TabsContent key={day.date} value={day.date} className="min-w-0 min-h-0 flex flex-col">
                <DayPlanView
                  day={day}
                  timing={plan.timing}
                  onDayChange={(updated) => updateDay(i, updated)}
                />
              </TabsContent>
            ))}
          </Tabs>
        )}
      </main>

      <SettingsDrawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        timing={plan.timing}
        onChange={updateTiming}
      />
    </div>
  )
}
