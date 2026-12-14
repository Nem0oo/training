// Allure moyenne d'une phase, commune à T7 et T10. Intervalle entier de la
// phase [début, fin[ (le point de la fin ouvre la phase suivante). Un point
// compte jusqu'au suivant, 10 s au plus (le dernier comme l'écart précédent).
// Points valides : vitesse présente et allure sous l'allure maximale retenue ;
// la FC n'est pas nécessaire. Phase exploitable si les points valides couvrent
// au moins 50 % de sa durée.
// Allure moyenne = temps valide ÷ distance (intégrale de la vitesse brute, ou
// ajustée à la pente) ; l'ajustée est absente sans altitude sur la phase.
import { minetti, type ParametresCommuns, type Signal } from './signal.js'
import { dureeIntervalle, type Intervalle } from './fenetre.js'

export const PART_VALIDE_MIN = 0.5

export type Version = 'brut' | 'ajuste'
export type ParVersion<T> = Record<Version, T>

export interface AllurePhase {
  duree: number
  idx: number[]                 // indices des points de la phase
  dt: (i: number) => number     // durée comptée pour le point i
  valide: boolean[]             // sur tout le signal
  tempsValide: number
  exploitable: boolean
  raison?: string               // pourquoi la phase n'est pas exploitable
  altitude: boolean
  moyenne: ParVersion<number | null> // s/km ; null si non exploitable (ajustée : ou sans altitude)
}

export function allurePhase(s: Signal, phase: Intervalle, communs: ParametresCommuns): AllurePhase {
  const duree = dureeIntervalle(phase)
  const vmin = 1000 / communs.allure_max_s_km
  const n = s.t.length
  const valide = s.vitesseBrute.map(v => Number.isFinite(v) && v >= vmin)
  const idx: number[] = []
  for (let i = 0; i < n; i++) if (s.t[i] >= phase.debut_s && s.t[i] < phase.fin_s) idx.push(i)
  const dt = (i: number) => (i < n - 1 ? Math.min(s.t[i + 1] - s.t[i], 10) : n > 1 ? Math.min(s.t[i] - s.t[i - 1], 10) : 0)
  const tempsValide = idx.reduce((a, i) => a + (valide[i] ? dt(i) : 0), 0)
  const altitude = idx.some(i => Number.isFinite(s.altitude[i]))
  const base = { duree, idx, dt, valide, tempsValide, altitude }
  if (duree <= 0 || tempsValide < PART_VALIDE_MIN * duree) {
    return {
      ...base,
      exploitable: false,
      raison: `points valides sur moins de 50 % de la phase (${Math.round((tempsValide / Math.max(duree, 1)) * 100)} %)`,
      moyenne: { brut: null, ajuste: null },
    }
  }
  const distance: ParVersion<number> = { brut: 0, ajuste: 0 }
  for (const i of idx) {
    if (!valide[i]) continue
    distance.brut += s.vitesseBrute[i] * dt(i)
    distance.ajuste += s.vitesseBrute[i] * minetti(s.pente[i]) * dt(i)
  }
  return {
    ...base,
    exploitable: true,
    moyenne: {
      brut: (tempsValide / distance.brut) * 1000,
      ajuste: altitude ? (tempsValide / distance.ajuste) * 1000 : null,
    },
  }
}
