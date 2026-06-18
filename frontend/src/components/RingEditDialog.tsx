import { useEffect, useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import type { Ring } from '../types'

interface Props {
  ring: Ring | null   // null = dialog closed
  onSave: (updated: Ring) => void
  onClose: () => void
}

export default function RingEditDialog({ ring, onSave, onClose }: Props) {
  const [judge, setJudge] = useState('')
  const [startTime, setStartTime] = useState('')
  const [name, setName] = useState('')

  useEffect(() => {
    if (ring) {
      setJudge(ring.judge ?? '')
      setStartTime(ring.startTime ?? '09:00')
      setName(ring.name ?? '')
    }
  }, [ring])

  function handleSave() {
    if (!ring) return
    onSave({ ...ring, name, judge, startTime })
    onClose()
  }

  return (
    <Dialog open={ring !== null} onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit ring</DialogTitle>
        </DialogHeader>

        <FieldGroup>
          <Field>
            <FieldLabel>Ring name</FieldLabel>
            <Input value={name} onChange={e => setName(e.target.value)} placeholder="Ring 1" />
          </Field>
          <Field>
            <FieldLabel>Judge</FieldLabel>
            <Input value={judge} onChange={e => setJudge(e.target.value)} placeholder="Judge name" />
          </Field>
          <Field>
            <FieldLabel>Start time</FieldLabel>
            <Input type="time" value={startTime} onChange={e => setStartTime(e.target.value)} />
          </Field>
        </FieldGroup>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={handleSave}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
