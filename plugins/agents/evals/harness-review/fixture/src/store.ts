export type Slot = { id: string; doctor: string; day: string; time: string }
export type Booking = { id: string; slotId: string; patientId: string; minutes: number }

export interface Store {
  doctors(): Promise<string[]>
  freeSlots(day: string, doctor?: string): Promise<Slot[]>
  insertBooking(booking: Omit<Booking, 'id'>): Promise<Booking>
}
