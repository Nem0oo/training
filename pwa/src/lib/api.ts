import type { DonneesSeance, Seance, Stats, VMA, FCZone, VolumePoint, ParametresTests, ResultatsSeance, ActiviteGarmin, FormeDuJour } from '../types'

const BASE = '/api'

async function req<T>(path: string, options?: RequestInit): Promise<T> {
  const token = localStorage.getItem('auth_token')
  const res = await fetch(`${BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...options,
  })
  if (res.status === 401) {
    localStorage.removeItem('auth_token')
    window.dispatchEvent(new Event('auth-expired'))
    throw new Error('Session expirée')
  }
  if (res.status === 204) return undefined as T
  const json = await res.json()
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`)
  return json.data as T
}

export const api = {
  auth: {
    login: (password: string) =>
      req<{ token: string }>('/auth/login', { method: 'POST', body: JSON.stringify({ password }) }),
  },
  seances: {
    list: (params: Record<string, string | number> = {}) => {
      const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString()
      return req<Seance[]>(`/seances${qs ? '?' + qs : ''}`)
    },
    get:    (id: string)                       => req<Seance>(`/seances/${id}`),
    create: (data: DonneesSeance) =>
      req<Seance>('/seances', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: Partial<Seance>) =>
      req<Seance>(`/seances/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: (id: string) =>
      req<void>(`/seances/${id}`, { method: 'DELETE' }),
    tags: () => req<string[]>('/seances/tags'),
    resultats: (id: string) => req<ResultatsSeance>(`/seances/${id}/resultats`),
    recalculer: (id: string) => req<ResultatsSeance>(`/seances/${id}/recalcul`, { method: 'POST' }),
    activitesGarmin: (id: string) => req<ActiviteGarmin[]>(`/seances/${id}/activites-garmin`),
    forme: (id: string) => req<FormeDuJour>(`/seances/${id}/forme`),
    validerCalcul: (calculId: string) => req<ResultatsSeance>(`/calculs/${calculId}/valider`, { method: 'POST' }),
  },
  stats: {
    get: (weeks = 4) => req<Stats>(`/stats?weeks=${weeks}`),
    volume: (tag?: string) => req<VolumePoint[]>(`/stats/volume${tag ? `?tag=${encodeURIComponent(tag)}` : ''}`),
  },
  vma: {
    list:   ()                                              => req<VMA[]>('/vma'),
    create: (data: Pick<VMA, 'valeur' | 'date_test' | 'note'>) =>
      req<VMA>('/vma', { method: 'POST', body: JSON.stringify(data) }),
    delete: (id: string) => req<void>(`/vma/${id}`, { method: 'DELETE' }),
  },
  fcZones: {
    list:   ()                                                       => req<FCZone[]>('/fc-zones'),
    create: (data: Pick<FCZone, 'nom' | 'fc_min' | 'fc_max' | 'ordre'>) =>
      req<FCZone>('/fc-zones', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: Partial<FCZone>) =>
      req<FCZone>(`/fc-zones/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: (id: string) => req<void>(`/fc-zones/${id}`, { method: 'DELETE' }),
  },
  parametresTests: {
    get: () => req<ParametresTests>('/parametres-tests'),
    set: (groupe: string, cle: string, valeur: number | null) =>
      req<ParametresTests>(`/parametres-tests/${groupe}/${cle}`, { method: 'PUT', body: JSON.stringify({ valeur }) }),
    defaut: (groupe: string, cle: string) =>
      req<ParametresTests>(`/parametres-tests/${groupe}/${cle}/defaut`, { method: 'POST' }),
  },
}
