import { useQuery } from '@tanstack/react-query'
import { homeDiscoveryQuery } from '../services/homeQueries'

export function useHomeStoreFeed(language: string, enabled = true) {
  return useQuery({ ...homeDiscoveryQuery(language), enabled })
}
