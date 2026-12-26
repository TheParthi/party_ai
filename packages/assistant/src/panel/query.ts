import { QueryClient, useQuery } from '@tanstack/react-query'
import type { Schema } from '@quickassist/shared-types'
import { api, ApiError } from '@/api/client'
import { getBackendUrl } from '@/api/session'
import { readyTasks, rememberReady, type AssistantConfig } from '@/shared/ready'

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
/** Shown beside each other in a wide window, so they are read once. */
export const MODELS = ['assistant-models']
export const USAGE = ['own-usage']
export const ALLOWANCE = ['own-allowance']

/** Characters of attached text that the server accepts. */
export const maxContext = () => queryClient.getQueryData<AssistantConfig>(CONFIG)?.max_context_chars ?? 20_000

export const codingLanguages = () => queryClient.getQueryData<AssistantConfig>(CONFIG)?.coding_languages ?? []

/** Limits for pictures, with the server's defaults until it has answered. */
export function imageLimits() {
  const config = queryClient.getQueryData<AssistantConfig>(CONFIG)
  return { megabytes: config?.max_image_megabytes ?? 5, count: config?.max_images_per_message ?? 4 }
}

/** What the server can do right now. Read again whenever the panel comes back into view. */
export const useConfig = () =>
  useQuery({
    queryKey: CONFIG,
    queryFn: async () => {
      const config = await api.get<AssistantConfig>('/assistant/config')
      rememberReady(readyTasks(config))
      return config
    },
  })

/** What the server tells everybody: its website, its prices, and how people can sign in. Another server has others. */
export const usePublicSite = () =>
  useQuery({
    queryKey: ['public-site', getBackendUrl()],
    queryFn: () => api.get<Schema<'PublicSite'>>('/public/site'),
    // Whoever only has Google finds no way in without it, so it is asked for until it is known.
    refetchInterval: ({ state }) => (state.data ? false : 5_000),
  })
