import { createRoot } from 'react-dom/client'
import { TooltipProvider } from '@/components/ui/tooltip'
import DayPlanView from './components/DayPlanView'
import { recalculateDayPlan } from './lib/timing'
import type { DayPlan, TimingConfig } from './types'
import raw from './__preview_day.json'
import './index.css'

const timing: TimingConfig = {
  secsPerDogAgility: 90, secsPerDogOther: 60, walkMins: 5, changeMins: 10, lunchBreakMins: 45,
}
const day = recalculateDayPlan(raw as unknown as DayPlan, timing)
// unassigned + an empty ring, to exercise both affordances
day.unassigned = day.rings[3].slots.slice(-3).map(s => s.class)
day.rings[3] = { ...day.rings[3], slots: day.rings[3].slots.slice(0, -3) }
day.rings.push({ number: 9, name: 'Ring 5', judge: 'A. Judge', startTime: '10:00', slots: [] })

createRoot(document.getElementById('root')!).render(
  <TooltipProvider>
    <div className="p-6"><DayPlanView day={day} timing={timing} onDayChange={() => {}} /></div>
  </TooltipProvider>,
)

// Layout assertions, surfaced in the DOM for the headless run.
setTimeout(() => {
  const out: string[] = []
  const bodies = [...document.querySelectorAll('[data-ring-body]')] as HTMLElement[]
  const gutter = document.querySelector('[data-axis-tick="540"]') as HTMLElement | null
  const tops = bodies.map(b => Math.round(b.getBoundingClientRect().top))
  out.push(`ring body tops: ${tops.join(',')} -> ${new Set(tops).size === 1 ? 'ALIGNED' : 'MISALIGNED'}`)
  if (gutter) {
    const g = Math.round(gutter.getBoundingClientRect().top + gutter.getBoundingClientRect().height / 2)
    out.push(`gutter 09:00 centre ${g} vs ring body top ${tops[0]} -> delta ${g - tops[0]}`)
  }
  let overlaps = 0
  for (const b of bodies) {
    const cards = [...b.querySelectorAll('[data-card]')].map(c => c.getBoundingClientRect())
      .sort((x, y) => x.top - y.top)
    for (let i = 0; i < cards.length - 1; i++) if (cards[i].bottom > cards[i + 1].top + 0.5) overlaps++
  }
  out.push(`card overlaps: ${overlaps}`)
  const el = document.createElement('pre')
  el.id = 'assertions'
  el.textContent = out.join('\n')
  document.body.prepend(el)
}, 1500)
