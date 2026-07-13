import { supabase } from './supabase'

export async function authFetch(path: string, init?: RequestInit): Promise<Response> {
  const { data: { session } } = await supabase.auth.getSession()
  const token = session?.access_token ?? ''

  console.log(`authFetch: path=${path} token=${token ? 'present' : 'missing'}`) 
  return fetch(path, {
    ...init,
    headers: {
      ...init?.headers,
      Authorization: `Bearer ${token}`,
    },
  })
}
