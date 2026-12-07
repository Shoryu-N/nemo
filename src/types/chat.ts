export type DisplayUserId = 'alice' | 'bob'

export type ContextSelectionStrategy =
  | 'baseline'
  | 'bm25'
  | 'bm25_recency'
  | 'bm25_recency_mmr'
  | 'bm25_mmr'
  | 'bm25_prf'

export type DisplayUser = {
  id: DisplayUserId
  name: 'Alice' | 'Bob'
}

export const maxMessageLength = 1000

export type ChatMessage = {
  id: string
  senderId: DisplayUserId
  senderName: DisplayUser['name']
  text: string
  createdAtLabel: string
}

export type AiAnalysisResult = {
  summary: string
  importantInformation: string[]
  suggestedReply: string
}

export function normalizeMessageText(text: string) {
  return text.trim()
}

export function isValidMessageText(text: string) {
  const normalizedText = normalizeMessageText(text)

  return /\S/u.test(normalizedText) && normalizedText.length <= maxMessageLength
}
