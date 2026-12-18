// Séries renvoyées par garmin-gateway, une valeur par enregistrement FIT,
// alignées sur `timestamps`. Une valeur manquante vaut null ; une série absente
// de tout le fichier vaut null en entier. `ground_contact_ms` (temps de contact
// au sol, ms) peut manquer dans la réponse d'un gateway qui ne le fournit pas.
export const SERIES_NAMES = [
  'hr_bpm', 'speed_kmh', 'distance_km', 'altitude_m', 'cadence', 'power_w', 'temperature_c', 'ground_contact_ms',
] as const
export type SeriesName = typeof SERIES_NAMES[number]
type SerieFacultative = 'ground_contact_ms'
type Serie = (number | null)[] | null

// Tour Garmin (message `lap` du FIT), dans l'ordre du fichier.
export interface GarminLap {
  start_time: string | null
  duration_s: number | null
  trigger: string | null
  intensity: string | null
  wkt_step_index: number | null
}

// Activité Garmin telle que renvoyée par garmin-gateway
// (GET /api/v1/activities/{id}/series).
export interface GarminActivity {
  activity_id: string
  summary: {
    duration_seconds: number
    start_time: string
    end_time: string
    total_distance_km: number | null
  }
  series: { timestamps: string[] } & Record<Exclude<SeriesName, SerieFacultative>, Serie> & Partial<Record<SerieFacultative, Serie>>
  laps: GarminLap[]
}

// Appel HTTP public vers l'API REST en lecture seule de garmin-gateway
// (service séparé, voir README), authentifié par la clé `REST_API_KEY` du
// gateway. Pas d'accès réseau Docker interne : les deux services sont
// déployés indépendamment. Erreurs typiques : activité inconnue ou pas encore
// synchronisée (404), clé invalide (401), erreur côté Garmin (502).
// GARMIN_BASE_URL et GARMIN_API_KEY sont lues à chaque appel.
export async function fetchGarminActivity(activityId: string): Promise<GarminActivity> {
  const baseUrl = process.env.GARMIN_BASE_URL
  const apiKey = process.env.GARMIN_API_KEY
  if (!baseUrl) {
    throw new Error('GARMIN_BASE_URL environment variable is required to fetch Garmin activities')
  }
  if (!apiKey) {
    throw new Error('GARMIN_API_KEY environment variable is required to fetch Garmin activities')
  }
  const res = await fetch(`${baseUrl}/api/v1/activities/${encodeURIComponent(activityId)}/series`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  })
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new Error(`Échec de récupération de l'activité Garmin ${activityId} : HTTP ${res.status} ${body}`.trim())
  }
  const activity = (await res.json()) as GarminActivity
  // Un gateway antérieur aux tours ne renvoie pas `laps` : aucune phase.
  return { ...activity, laps: activity.laps ?? [] }
}

// Forme du jour (GET /api/v1/wellness?date=YYYY-MM-DD) : VFC et sommeil de la
// nuit qui finit ce jour-là, FC au repos, Body Battery et stress du jour.
// Section sans donnée chez Garmin : null.
export interface GarminWellness {
  date: string
  hrv: { last_night_avg_ms: number; weekly_avg_ms: number | null; status: string | null; balanced_low_ms: number | null; balanced_upper_ms: number | null } | null
  resting_hr: { bpm: number; last_7_days_avg_bpm: number | null } | null
  body_battery: { at_wake: number | null; highest: number | null; lowest: number | null; activities: { activity_id: string; impact: number | null }[] } | null
  stress: { average: number } | null
  sleep: { score: number | null; duration_s: number; deep_s: number | null; light_s: number | null; rem_s: number | null; awake_s: number | null } | null
}

export async function fetchGarminWellness(date: string): Promise<GarminWellness> {
  const baseUrl = process.env.GARMIN_BASE_URL
  const apiKey = process.env.GARMIN_API_KEY
  if (!baseUrl || !apiKey) {
    throw new Error('GARMIN_BASE_URL and GARMIN_API_KEY environment variables are required to fetch Garmin wellness')
  }
  const res = await fetch(`${baseUrl}/api/v1/wellness?date=${encodeURIComponent(date)}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  })
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new Error(`Échec de récupération de la forme du ${date} : HTTP ${res.status} ${body}`.trim())
  }
  return (await res.json()) as GarminWellness
}

// Résumé d'une activité Garmin (GET /api/v1/activities?date=YYYY-MM-DD).
export interface GarminActivitySummary {
  activity_id: string
  name: string | null
  start_time_local: string | null
  duration_s: number | null
  distance_km: number | null
  type: string | null
}

// Activités Garmin commencées à la date donnée (date locale de Garmin).
export async function listGarminActivities(date: string): Promise<GarminActivitySummary[]> {
  const baseUrl = process.env.GARMIN_BASE_URL
  const apiKey = process.env.GARMIN_API_KEY
  if (!baseUrl || !apiKey) {
    throw new Error('GARMIN_BASE_URL and GARMIN_API_KEY environment variables are required to list Garmin activities')
  }
  const res = await fetch(`${baseUrl}/api/v1/activities?date=${encodeURIComponent(date)}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  })
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new Error(`Échec de récupération des activités Garmin du ${date} : HTTP ${res.status} ${body}`.trim())
  }
  return ((await res.json()) as { activities: GarminActivitySummary[] }).activities
}
