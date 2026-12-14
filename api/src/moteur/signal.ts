// Signal commun des tests de séance (section 6 de la spec) : fonctions pures,
// sans appel réseau, portées du code de référence du labo
// (moteur_test/reference-lab/index.html : rollMean, minetti, fitLine, analyse).
import type { GarminActivity } from '../garmin/client.js'

// Paramètres communs du calcul (section 7), modifiables depuis la page
// « Paramètres des tests ».
export interface ParametresCommuns {
  allure_max_s_km: number        // allure la plus lente retenue (garde technique)
  lissage_signal_s: number       // lissage FC et allure
  lissage_altitude_s: number
  fenetre_pente_s: number
  plafond_z2_min: number         // attente maximale de l'entrée en Z2
  lissage_rendement_s: number
  methode_pente: 'theil_sen'
  echantillonnage_pente: number  // nombre maximal de points pour Theil-Sen
  echantillonnage_detail: number // nombre de points environ du détail stocké
}

export const PARAMETRES_COMMUNS_DEFAUT: ParametresCommuns = {
  allure_max_s_km: 900,
  lissage_signal_s: 30,
  lissage_altitude_s: 30,
  fenetre_pente_s: 60,
  plafond_z2_min: 20,
  lissage_rendement_s: 120,
  methode_pente: 'theil_sen',
  echantillonnage_pente: 1000,
  echantillonnage_detail: 500,
}

// Entrée normalisée : temps en secondes depuis le premier enregistrement,
// FC en bpm, vitesse en m/s, altitude en m, température en °C ; null si la
// valeur manque. duree_s : durée écoulée de l'activité.
export interface Entree {
  t: number[]
  hr: (number | null)[]
  spd: (number | null)[]
  alt: (number | null)[]
  temp: (number | null)[]
  dist?: (number | null)[] // distance cumulée de la montre (km)
  contact?: (number | null)[] // temps de contact au sol (ms), absent si le gateway ne le fournit pas
  duree_s: number
}

export function normaliser(activity: GarminActivity): Entree {
  const { series } = activity
  const t0 = Date.parse(series.timestamps[0])
  const n = series.timestamps.length
  const serie = (values: (number | null)[] | null, f: (v: number) => number = v => v) =>
    Array.from({ length: n }, (_, i) => {
      const v = values?.[i]
      return v == null ? null : f(v)
    })
  return {
    t: series.timestamps.map(ts => (Date.parse(ts) - t0) / 1000),
    hr: serie(series.hr_bpm),
    spd: serie(series.speed_kmh, v => v / 3.6),
    alt: serie(series.altitude_m),
    temp: serie(series.temperature_c),
    dist: serie(series.distance_km),
    ...(series.ground_contact_ms === undefined ? {} : { contact: serie(series.ground_contact_ms) }),
    duree_s: activity.summary.duration_seconds,
  }
}

const fin = Number.isFinite

// Moyenne glissante centrée sur [t - W/2, t + W/2] (temps réel), sur les seules
// valeurs finies ; NaN là où la valeur du point lui-même manque.
export function rollMean(t: number[], v: number[], W: number): number[] {
  const n = t.length
  const ps = new Float64Array(n + 1)
  const pc = new Int32Array(n + 1)
  for (let i = 0; i < n; i++) {
    const ok = fin(v[i])
    ps[i + 1] = ps[i] + (ok ? v[i] : 0)
    pc[i + 1] = pc[i] + (ok ? 1 : 0)
  }
  const out = new Array<number>(n)
  let lo = 0
  let hi = 0
  for (let i = 0; i < n; i++) {
    while (t[lo] < t[i] - W / 2) lo++
    while (hi < n && t[hi] <= t[i] + W / 2) hi++
    const c = pc[hi] - pc[lo]
    out[i] = c && fin(v[i]) ? (ps[hi] - ps[lo]) / c : NaN
  }
  return out
}

export function median(a: number[]): number {
  const s = a.slice().sort((x, y) => x - y)
  const m = s.length >> 1
  return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : NaN
}

// Coût de Minetti relatif au plat : C(g) / 3,6, pente bornée à ±0,3.
export function minetti(g: number): number {
  g = Math.max(-0.3, Math.min(0.3, g))
  return (155.4 * g ** 5 - 30.4 * g ** 4 - 43.3 * g ** 3 + 46.3 * g ** 2 + 19.5 * g + 3.6) / 3.6
}

export interface Droite {
  pente: number    // unité de la valeur par seconde
  ordonnee: number // valeur à t = 0
}

// Theil-Sen : médiane des pentes entre paires de points, sur au plus
// `maxPoints` points régulièrement échantillonnés ; ordonnée = médiane des
// résidus. null sous 3 points.
export function theilSen(ts: number[], es: number[], maxPoints: number): Droite | null {
  const n = ts.length
  if (n < 3) return null
  const stp = Math.max(1, Math.ceil(n / maxPoints))
  const idx: number[] = []
  for (let i = 0; i < n; i += stp) idx.push(i)
  const m = idx.length
  const sl = new Float64Array((m * (m - 1)) / 2)
  let k = 0
  for (let a = 0; a < m; a++) {
    for (let b = a + 1; b < m; b++) {
      const dt = ts[idx[b]] - ts[idx[a]]
      sl[k++] = dt > 0 ? (es[idx[b]] - es[idx[a]]) / dt : NaN
    }
  }
  const ok = sl.subarray(0, k).filter(v => !Number.isNaN(v))
  ok.sort()
  const pente = ok.length
    ? (ok.length % 2 ? ok[ok.length >> 1] : (ok[(ok.length >> 1) - 1] + ok[ok.length >> 1]) / 2)
    : NaN
  return { pente, ordonnee: median(es.map((e, i) => e - pente * ts[i])) }
}

export interface Signal {
  t: number[]
  duree_s: number
  fcBrute: number[]        // NaN si absente
  vitesseBrute: number[]   // m/s, NaN si absente
  temperature: number[]
  distance: number[]       // distance cumulée de la montre (km), NaN si absente
  contactBrut: number[]    // temps de contact au sol (ms), NaN si absent
  valide: boolean[]        // allure ≥ allure maximale retenue et FC présente
  fcLissee: number[]
  vitesseLissee: number[]
  altitude: number[]       // lissée
  pente: number[]          // sans unité (0,05 = 5 %)
  vitesseAjustee: number[] // vitesse équivalente sur le plat (Minetti)
  rendementBrut: number[]  // battements par km, lissé
  rendementAjuste: number[]
}

const nan = (v: number | null) => (v == null ? NaN : v)

export function signalCommun(e: Entree, p: ParametresCommuns): Signal {
  const { t } = e
  const n = t.length
  const vmin = 1000 / p.allure_max_s_km
  const hrRaw = e.hr.map(nan)
  const spdRaw = e.spd.map(nan)
  const valide = spdRaw.map((v, i) => fin(v) && v >= vmin && fin(hrRaw[i]))
  const hrM = hrRaw.map((v, i) => (valide[i] ? v : NaN))
  const spM = spdRaw.map((v, i) => (valide[i] ? v : NaN))
  const hrS = rollMean(t, hrM, p.lissage_signal_s)
  const spS = rollMean(t, spM, p.lissage_signal_s)
  const alt = rollMean(t, e.alt.map(nan), p.lissage_altitude_s)

  // Distance cumulée sur la vitesse brute, chaque point durant jusqu'au suivant.
  const dist = new Float64Array(n)
  for (let i = 1; i < n; i++) dist[i] = dist[i - 1] + (fin(spdRaw[i - 1]) ? spdRaw[i - 1] : 0) * (t[i] - t[i - 1])
  const grade = new Array<number>(n).fill(0)
  let lo = 0
  let hi = 0
  for (let i = 0; i < n; i++) {
    while (t[lo] < t[i] - p.fenetre_pente_s / 2) lo++
    while (hi < n - 1 && t[hi + 1] <= t[i] + p.fenetre_pente_s / 2) hi++
    const dd = dist[hi] - dist[lo]
    grade[i] = dd > 20 && fin(alt[hi]) && fin(alt[lo]) ? (alt[hi] - alt[lo]) / dd : 0
  }

  const spG = spS.map((v, i) => (fin(v) ? v * minetti(grade[i]) : NaN))
  const bpk = (h: number, v: number) => (fin(h) && fin(v) && v > 0 ? (h * (1000 / v)) / 60 : NaN)
  const effRawI = hrS.map((h, i) => bpk(h, spS[i]))
  const effGapI = hrS.map((h, i) => bpk(h, spG[i]))

  return {
    t,
    duree_s: e.duree_s,
    fcBrute: hrRaw,
    vitesseBrute: spdRaw,
    temperature: e.temp.map(nan),
    distance: t.map((_, i) => nan(e.dist?.[i] ?? null)),
    contactBrut: t.map((_, i) => nan(e.contact?.[i] ?? null)),
    valide,
    fcLissee: hrS,
    vitesseLissee: spS,
    altitude: alt,
    pente: grade,
    vitesseAjustee: spG,
    rendementBrut: rollMean(t, effRawI, p.lissage_rendement_s),
    rendementAjuste: rollMean(t, effGapI, p.lissage_rendement_s),
  }
}

// Contact au sol lissé sur lissage_rendement_s (T5). Point retenu si le
// contact est présent et l'allure au moins égale à l'allure maximale retenue ;
// la FC n'est pas requise. NaN là où le point n'est pas retenu.
export function contactLisse(s: Signal, p: ParametresCommuns): number[] {
  const vmin = 1000 / p.allure_max_s_km
  const v = s.contactBrut.map((c, i) => (fin(c) && fin(s.vitesseBrute[i]) && s.vitesseBrute[i] >= vmin ? c : NaN))
  return rollMean(s.t, v, p.lissage_rendement_s)
}

// Dénivelés positif et négatif (m) d'une série d'altitude, points absents ignorés.
export function denivele(alt: number[]): { plus: number; moins: number } {
  let plus = 0
  let moins = 0
  let prec = NaN
  for (const a of alt) {
    if (!Number.isFinite(a)) continue
    if (Number.isFinite(prec)) {
      if (a > prec) plus += a - prec
      else moins += prec - a
    }
    prec = a
  }
  return { plus, moins }
}
