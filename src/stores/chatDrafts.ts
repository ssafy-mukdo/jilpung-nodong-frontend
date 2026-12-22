// Session-only drafts: never persist consultation text in browser storage.
const drafts = new Map<number, string>()
export const readDraft = (roomId: number) => drafts.get(roomId) ?? ''
export function writeDraft(roomId: number, value: string) {
  if (value) drafts.set(roomId, value.slice(0, 2000))
  else drafts.delete(roomId)
}
export function clearDrafts() {
  drafts.clear()
  submissions.clear()
}

// Keep an uncertain submission separate from an editable draft across room navigation.
const submissions = new Map<number, string>()
export const readSubmission = (roomId: number) => submissions.get(roomId) ?? ''
export function writeSubmission(roomId: number, value: string) {
  if (value) submissions.set(roomId, value)
  else submissions.delete(roomId)
}
