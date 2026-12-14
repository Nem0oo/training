// Analyse du rendement commune à T3 et T4 : fenêtre analysée de la phase,
// puis dérive et décrochage en allure brute et en allure ajustée.
// Début de la fenêtre : à l'entrée en Z2 (au plus tard au plafond) ou au début
// de la phase. Sans détection de décrochage, la dérive porte sur toute la
// fenêtre et aucun décrochage n'est rendu.
import { fenetreAnalysee, type Fenetre } from './fenetre.js'
import { derive, type Derive } from './derive.js'
import type { ContexteTest } from './types.js'

export interface AnalyseRendement {
  fenetre: Fenetre
  brut: Derive | null
  ajuste: Derive | null
}

export interface OptionsRendement {
  debut: 'entree_z2' | 'phase'
  fcEntreeZ2: number | null // requis pour un début à l'entrée en Z2
  decrochage: boolean
}

export function analyseRendement(ctx: ContexteTest, o: OptionsRendement): AnalyseRendement {
  const fenetre: Fenetre = o.debut === 'entree_z2'
    ? fenetreAnalysee(ctx.signal, ctx.phase, { fcEntreeZ2: o.fcEntreeZ2!, plafondZ2S: ctx.communs.plafond_z2_min * 60, finIgnoreeS: 0 })
    : { ...ctx.phase, z2Atteinte: true }
  const opts = { ...ctx.decrochage, echantillonnage: ctx.communs.echantillonnage_pente }
  const calcul = (rendement: number[]): Derive | null => {
    const d = derive(ctx.signal.t, rendement, fenetre, opts)
    return d && !o.decrochage ? { ...d, decrochage: null, avantDecrochage: null } : d
  }
  return { fenetre, brut: calcul(ctx.signal.rendementBrut), ajuste: calcul(ctx.signal.rendementAjuste) }
}

// Analyse de la partie EF (T3, et fenêtre de T5) : fenêtre dès l'entrée en Z2,
// avec détection du décrochage. Requiert ctx.fcEntreeZ2.
export function analysePartieEF(ctx: ContexteTest): AnalyseRendement {
  return analyseRendement(ctx, { debut: 'entree_z2', fcEntreeZ2: ctx.fcEntreeZ2, decrochage: true })
}

export const VERSIONS = ['brut', 'ajuste'] as const
