import type { PetLanguage } from '../src/types/desktopPet'

const LOCAL_AI = 'http://127.0.0.1:11434'

async function getJson(url: string, init: RequestInit, limit: number): Promise<unknown> {
  const response = await fetch(`${LOCAL_AI}${url}`, { ...init, redirect: 'error' })
  if (!response.ok || !response.body) throw new Error('Ollama unavailable')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let text = '', size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > limit) throw new Error('Ollama response too large')
      text += decoder.decode(value, { stream: true })
    }
    return JSON.parse(text + decoder.decode()) as unknown
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

export async function askLocalPetModel(question: string, language: PetLanguage, signal: AbortSignal): Promise<string | undefined> {
  try {
    const tags = await getJson('/api/tags', { signal: AbortSignal.any([signal, AbortSignal.timeout(2000)]) }, 96 * 1024) as {
      models?: Array<{ name?: string; size?: number; remote_host?: string; remote_model?: string; details?: { family?: string } }>
    }
    const model = Array.isArray(tags?.models) ? tags.models.filter(entry => entry && typeof entry.name === 'string'
      && /^[a-z\d._:/-]{1,128}$/i.test(entry.name) && !/(?:cloud|embed|rerank)/i.test(`${entry.name} ${entry.details?.family || ''}`)
      && !entry.remote_host && !entry.remote_model && typeof entry.size === 'number' && entry.size > 0)
      .sort((a, b) => a.size! - b.size!)[0]?.name : undefined
    if (!model) return
    const result = await getJson('/api/generate', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.any([signal, AbortSignal.timeout(35000)]),
      body: JSON.stringify({ model, prompt: question, system: language === 'de'
        ? 'Du bist Orbit, ein kleines Eclipse-Desktop-Pet. Antworte auf Deutsch, klar und kurz. Sag es, wenn du etwas nicht weißt. Du kannst keine Befehle ausführen und hast keinen Zugriff auf das Gerät.'
        : 'You are Orbit, the Eclipse desktop pet. Answer in English, clearly and briefly. Say when you do not know. You cannot execute commands or access the device.',
      stream: false, keep_alive: 0, options: { num_predict: 256, num_ctx: 1536 } }),
    }, 48 * 1024) as { response?: unknown }
    if (typeof result?.response === 'string') return result.response.trim().slice(0, 1800) || undefined
  } catch { /* Launcher commands and built-in answers work without Ollama. */ }
}
