export interface Class {
  number: number
  numberLabel?: string  // set when class number has a letter suffix e.g. "57a"
  name: string
  format: 'G' | 'C' | 'Anysize' | 'ABC'
  type: string  // 'Agility' | 'Jumping' | 'Steeplechase' | special class names e.g. 'Pairs Steeplechase', 'Senior Jumping 60+'
  grades: number[]
  height: string  // 'Large' | 'Medium' | 'Small' | 'Intermediate' | 'Anysize' | combined e.g. 'Int/Lge'
  entries: number
  agilityPlazaId?: string
  heightsAnnotation?: string
}

export interface ClassSlot {
  class: Class
  startTime: string
  endTime: string
  gapMins: number
  lunchBreakAfter?: boolean

  // Authored: holds this class at a wall-clock time instead of letting it drift
  // with the sequence. Everything after it flows on from the pin.
  pinnedStart?: string

  // Derived: minutes by which a pin cuts into the preceding class and its walk
  // /change gap. Set only when the pin asks for something unrunnable — the pin
  // is still honoured, so the plan shows the conflict rather than hiding it.
  pinOverrunMins?: number
}

export interface Ring {
  number: number
  name: string
  judge: string
  startTime?: string
  note?: string
  slots: ClassSlot[]
  lunchBreakEnabled?: boolean   // undefined = inherit global setting
  lunchBreakPosition?: number   // index in slots after which lunch break sits; undefined = auto
}

export interface Clash {
  ringA: number
  classA: number
  nameA: string
  ringB: number
  classB: number
  nameB: string
}

export interface DayPlan {
  date: string
  cellA1?: string
  rings: Ring[]
  unassigned: Class[]
  clashes: Clash[]
}

export interface TimingConfig {
  secsPerDogAgility: number
  secsPerDogOther: number
  walkMins: number
  changeMins: number
  lunchBreakMins: number
}

export interface ShowPlan {
  identifier: string
  showName: string
  dayPlans: DayPlan[]
  timing: TimingConfig
  overviewCells: string[][]
}
