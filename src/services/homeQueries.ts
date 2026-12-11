import { fetchHomeStoreFeed } from './homeDiscovery'
import { fetchHomeRecommendations } from './homeRecommendations'

type HomeFeed = Awaited<ReturnType<typeof fetchHomeStoreFeed>>

export const homeDiscoveryQuery = (language: string) => ({
  queryKey: ['steam', 'home-discovery', 'v2', language],
  queryFn: ({ signal }: { signal: AbortSignal }) => fetchHomeStoreFeed(language, signal),
  staleTime: 15 * 60_000,
  gcTime: 60 * 60_000,
  retry: 1,
  refetchOnWindowFocus: false as const,
})

export const homeRecommendationsQuery = (language: string, feed?: HomeFeed) => ({
  queryKey: ['steam', 'home-recommendations', 'v2', language],
  queryFn: ({ signal }: { signal: AbortSignal }) => fetchHomeRecommendations(language, feed, signal),
  staleTime: 15 * 60_000,
  gcTime: 60 * 60_000,
  retry: false as const,
  refetchOnWindowFocus: false as const,
})
