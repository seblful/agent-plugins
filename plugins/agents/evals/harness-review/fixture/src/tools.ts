import type { Store } from './store.js'

const MAX_MINUTES = 60

export type ToolArgs = Record<string, unknown>
export type Tool = (args: ToolArgs) => Promise<string>

export function createTools(store: Store, patientId: string): Record<string, Tool> {
  return {
    async find_slots(args) {
      const day = String(args.day)
      const wanted = String(args.doctor ?? '')
      const known = await store.doctors()
      const doctor = known.includes(wanted) ? wanted : undefined
      const slots = await store.freeSlots(day, doctor)
      return JSON.stringify(slots.slice(0, 3))
    },

    async book_visit(args) {
      const minutes = Number(args.minutes)
      if (!(minutes > 0 && minutes <= MAX_MINUTES)) {
        return `Refused: a visit takes between 1 and ${MAX_MINUTES} minutes. Ask for a shorter one.`
      }
      const booking = await store.insertBooking({ slotId: String(args.slotId), patientId, minutes })
      return `Booked. Reference ${booking.id}.`
    },
  }
}
