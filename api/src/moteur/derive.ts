// Dérive du rendement et décrochage (sections 6.7 et 6.8), portés de la
// fonction drift() du code de référence du labo.
import { theilSen, type Droite } from './signal.js'
import type { Intervalle } from './fenetre.js'

export interface ParametresDecrochage {
  marge_pct: number   // marge au-dessus de la tendance (T4)
  duree_min_s: number // durée minimale du dépassement jusqu'à la fin (T4)
}

export const PARAMETRES_DECROCHAGE_DEFAUT: ParametresDecrochage = { marge_pct: 3, duree_min_s: 300 }

export interface Decrochage {
  debut_s: number
  duree_s: number      // jusqu'à la fin de la fenêtre
  ecartMoyenPct: number // écart au-dessus de la tendance, en % de sa valeur au début
  ecartMaxPct: number
}

export interface DeriveAvantDecrochage {
  fin_s: number
  duree_s: number
  droite: Droite
  penteParHeurePct: number
  variationPct: number
}

export interface Derive {
  valeurDebut: number      // valeur de la droite de tendance au début de la fenêtre
  droite: Droite
  penteParHeurePct: number // pente en % par heure de valeurDebut
  variationPct: number     // variation sur toute la fenêtre
  decrochage: Decrochage | null
  avantDecrochage: DeriveAvantDecrochage | null // null s'il n'y a pas de décrochage
}

// Fenêtre de plus de 2 min et au moins 10 points finis, sinon null.
export function derive(
  t: number[],
  rendement: number[],
  f: Intervalle,
  o: ParametresDecrochage & { echantillonnage: number },
): Derive | null {
  if (!(f.fin_s - f.debut_s > 120)) return null
  const ts: number[] = []
  const es: number[] = []
  for (let i = 0; i < t.length; i++) {
    if (t[i] >= f.debut_s && t[i] <= f.fin_s && Number.isFinite(rendement[i])) {
      ts.push(t[i])
      es.push(rendement[i])
    }
  }
  if (ts.length < 10) return null
  const droite = theilSen(ts, es, o.echantillonnage)
  if (!droite) return null
  const ref = droite.ordonnee + droite.pente * f.debut_s
  const base = (x: number) => droite.ordonnee + droite.pente * x
  const seuil = (x: number) => base(x) + (ref * o.marge_pct) / 100

  // Début du décrochage : premier point après le dernier point sous le seuil,
  // retenu s'il reste au moins duree_min_s jusqu'à la fin de la fenêtre.
  let k = -1
  for (let i = ts.length - 1; i >= 0; i--) {
    if (es[i] <= seuil(ts[i])) { k = i; break }
  }
  let debut: number | null = null
  if (k < ts.length - 1) {
    const t0 = k < 0 ? ts[0] : ts[k + 1]
    if (f.fin_s - t0 >= o.duree_min_s) debut = t0
  }

  let decrochage: Decrochage | null = null
  let avantDecrochage: DeriveAvantDecrochage | null = null
  if (debut != null) {
    const ecarts: number[] = []
    for (let i = 0; i < ts.length; i++) if (ts[i] >= debut) ecarts.push(((es[i] - base(ts[i])) / ref) * 100)
    decrochage = {
      debut_s: debut,
      duree_s: f.fin_s - debut,
      ecartMoyenPct: ecarts.reduce((a, b) => a + b, 0) / ecarts.length,
      ecartMaxPct: Math.max(...ecarts),
    }
    const ts2: number[] = []
    const es2: number[] = []
    for (let i = 0; i < ts.length; i++) if (ts[i] < debut) { ts2.push(ts[i]); es2.push(es[i]) }
    const d2 = theilSen(ts2, es2, o.echantillonnage)
    if (d2) {
      const r2 = d2.ordonnee + d2.pente * f.debut_s
      avantDecrochage = {
        fin_s: debut,
        duree_s: debut - f.debut_s,
        droite: d2,
        penteParHeurePct: (d2.pente * 3600 / r2) * 100,
        variationPct: (d2.pente * (debut - f.debut_s) / r2) * 100,
      }
    }
  }

  return {
    valeurDebut: ref,
    droite,
    penteParHeurePct: (droite.pente * 3600 / ref) * 100,
    variationPct: (droite.pente * (f.fin_s - f.debut_s) / ref) * 100,
    decrochage,
    avantDecrochage,
  }
}
