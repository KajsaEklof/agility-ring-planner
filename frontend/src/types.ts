export interface Class {
  number: number
  name: string
  format: 'G' | 'C' | 'Anysize' | 'ABC'
  type: 'Agility' | 'Jumping' | 'Steeplechase'
  grades: number[]
  height: 'Large' | 'Medium' | 'Small' | 'Intermediate' | 'Anysize'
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
}

export interface Ring {
  number: number
  name: string
  judge: string
  startTime?: string
  note?: string
  slots: ClassSlot[]
  lunchBreakEnabled?: boolean  // undefined = inherit global setting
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
