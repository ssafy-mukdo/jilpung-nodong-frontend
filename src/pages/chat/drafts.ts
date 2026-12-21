// Session-only drafts: never persist consultation text in browser storage.
const drafts = new Map<number, string>()
export const readDraft = (roomId: number) => drafts.get(roomId) ?? ''
export function writeDraft(roomId: number, value: string) {
  if (value) drafts.set(roomId, value.slice(0, 2000))
  else drafts.delete(roomId)
}
export function clearDrafts() {
  drafts.clear()
}
