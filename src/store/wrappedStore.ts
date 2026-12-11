import { create } from 'zustand'
import type { WrappedOverview } from '../services/wrappedStats'

export type WrappedPresentation = 'demo' | 'latest' | 'automatic'
export const useWrappedStore = create<{
  overview?: WrappedOverview
  presentation?: WrappedPresentation
  previewEnabled: boolean
}>(() => ({ previewEnabled: import.meta.env.DEV }))

export function openWrapped(presentation: WrappedPresentation) {
  useWrappedStore.setState({ presentation })
}
