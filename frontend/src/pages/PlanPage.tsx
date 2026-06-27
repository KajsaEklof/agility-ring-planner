import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { Settings } from 'lucide-react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import type { ShowPlan, DayPlan, TimingConfig } from '../types'
import { recalculateDayPlan } from '../lib/timing'
import DayPlanView from '../components/DayPlanView'
import SettingsDrawer from '../components/SettingsDrawer'

interface Props {
  plan: ShowPlan
  onPlanChange: (plan: ShowPlan) => void
}

export default function PlanPage({ plan, onPlanChange }: Props) {
  const navigate = useNavigate()
  const [exporting, setExporting] = useState(false)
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

  const exportPlan = async () => {
    setExporting(true)
    try {
      const res = await fetch('/api/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(plan),
      })
      if (!res.ok) throw new Error('Export failed')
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
      setTimeout(() => setExporting(false), 500) // keep button disabled for a short while to avoid double-clicks
    }
  }

  return (
    <div className="min-h-screen bg-background flex flex-col">
      {/* Header */}
      <header className="border-b bg-background/95 backdrop-blur sticky top-0 z-10">
        <div className="max-w-screen-2xl mx-auto px-6 py-3 flex items-center gap-4">
          <div>
            <h1 className="text-lg font-semibold tracking-tight">
              {plan.showName || 'Ring Planner'}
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
              size="sm"
              onClick={() => setSettingsOpen(true)}
              className="gap-1.5"
            >
              <Settings size={14} />
              Show settings
            </Button>
            <Button variant="outline" size="sm" onClick={() => navigate('/')}>
              Import new
            </Button>
            <Button size="sm" onClick={exportPlan} disabled={exporting} className="min-w-[110px]">
              {exporting ? 'Exporting…' : 'Export XLSX'}
            </Button>
          </div>
        </div>
      </header>

      {/* Day tabs */}
      <main className="flex-1 mx-auto w-full px-6 py-6 overflow-x-hidden">
        {plan.dayPlans.length === 0 ? (
          <div className="text-center text-muted-foreground py-24">No day plans found in this file.</div>
        ) : (
          <Tabs defaultValue={plan.dayPlans[0].date}>
            <TabsList className="mb-6">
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
              <TabsContent key={day.date} value={day.date} className="min-w-0">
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
