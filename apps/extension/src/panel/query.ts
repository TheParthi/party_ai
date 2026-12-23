import { QueryClient, useQuery } from '@tanstack/react-query'
import { api, ApiError } from '@/api/client'
import { rememberReady, type AssistantConfig } from '@/shared/ready'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      retry: (failures, error) => failures < 1 && error instanceof ApiError && error.isTemporary,
      retryDelay: 800,
    },
  },
})

export const CONFIG = ['assistant-config']
export const CONVERSATIONS = ['conversations']

/** What the server can do right now. Read again whenever the panel comes back into view. */
export const useConfig = () =>
  useQuery({
    queryKey: CONFIG,
    queryFn: async () => {
      const config = await api.get<AssistantConfig>('/assistant/config')
      rememberReady(config.ready)
      return config
    },
  })
