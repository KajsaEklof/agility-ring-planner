/**
 * Cross-language check that the Go timing engine and clash rule still agree
 * with timing.ts.
 *
 * schedule/scheduler.go is a hand port of src/lib/timing.ts, so the two can
 * drift apart the moment either is edited — and they already had, twice: pins
 * were dropped when a plan decoded through Go, and run times were not rounded up
 * to whole minutes. Neither language could catch that alone.
 *
 * Regenerate the fixture whenever the Go timing changes:
 *   go test ./schedule/ -run TestWriteParityFixture
 *   cd frontend && npm run check:timing-parity
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { classesConflict, recalculateRing } from '../src/lib/timing.ts'
import type { Class, Ring, ClassSlot, TimingConfig } from '../src/types.ts'

interface ParityCase {
  name: string
  timing: TimingConfig
  ring: Ring
  expected: ClassSlot[]
}

interface ClashCase {
  name: string
  a: Class
  b: Class
  expected: boolean
}

const here = dirname(fileURLToPath(import.meta.url))
const fixturePath = join(here, '../../testdata/timing_parity.json')

let fixture: { cases: ParityCase[]; clashes?: ClashCase[] }
try {
  fixture = JSON.parse(readFileSync(fixturePath, 'utf8'))
} catch {
  console.error(`Could not read ${fixturePath}`)
  console.error('Generate it first:  go test ./schedule/ -run TestWriteParityFixture')
  process.exit(2)
}

/** The fields both engines are expected to agree on, with optionals normalised. */
function compare(slot: ClassSlot) {
  return {
    class: slot.class.number,
    startTime: slot.startTime,
    endTime: slot.endTime,
    gapMins: slot.gapMins,
    lunchBreakAfter: slot.lunchBreakAfter ?? false,
    pinOverrunMins: slot.pinOverrunMins ?? 0,
    walksWithPrevious: slot.walksWithPrevious ?? false,
  }
}

let failed = 0

for (const testCase of fixture.cases) {
  const got = recalculateRing(testCase.ring, testCase.timing).slots ?? []
  const want = testCase.expected ?? []
  const mismatches: string[] = []

  if (got.length !== want.length) {
    mismatches.push(`slot count: go=${want.length} ts=${got.length}`)
  } else {
    for (let i = 0; i < want.length; i++) {
      const g = compare(got[i])
      const w = compare(want[i])
      for (const key of Object.keys(w) as (keyof typeof w)[]) {
        if (g[key] !== w[key]) {
          mismatches.push(`slot ${i} (class ${w.class}) ${key}: go=${w[key]} ts=${g[key]}`)
        }
      }
    }
  }

  if (mismatches.length === 0) {
    console.log(`  ok    ${testCase.name}`)
  } else {
    failed++
    console.log(`  FAIL  ${testCase.name}`)
    for (const m of mismatches) console.log(`          ${m}`)
  }
}

// The clash rule, both ways round: a clash is symmetric in both languages.
const clashes = fixture.clashes ?? []
if (clashes.length === 0) {
  console.error('Fixture has no clash cases — regenerate it:  go test ./schedule/ -run TestWriteParityFixture')
  process.exit(2)
}
for (const c of clashes) {
  const got = [classesConflict(c.a, c.b), classesConflict(c.b, c.a)]
  if (got.every((g) => g === c.expected)) {
    console.log(`  ok    clash: ${c.name}`)
  } else {
    failed++
    console.log(`  FAIL  clash: ${c.name}: go=${c.expected} ts=${got.join('/')}`)
  }
}

const total = fixture.cases.length + clashes.length
console.log()
if (failed > 0) {
  console.error(`${failed} of ${total} cases diverge between Go and timing.ts`)
  process.exit(1)
}
console.log(`Go and timing.ts agree on all ${total} cases`)
