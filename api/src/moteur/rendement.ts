// Analyse du rendement commune à T3 et T4 : fenêtre analysée de la phase,
// puis dérive et décrochage en allure brute et en allure ajustée.
import { fenetreAnalysee, type Fenetre } from './fenetre.js'
import { derive, type Derive } from './derive.js'
import type { ContexteTest } from './types.js'

export interface AnalyseRendement {
  fenetre: Fenetre
  brut: Derive | null
  ajuste: Derive | null
}

export function analyseRendement(ctx: ContexteTest, fcEntreeZ2: number): AnalyseRendement {
  const fenetre = fenetreAnalysee(ctx.signal, ctx.phase, { fcEntreeZ2, plafondZ2S: ctx.communs.plafond_z2_min * 60, finIgnoreeS: 0 })
  const o = { ...ctx.decrochage, echantillonnage: ctx.communs.echantillonnage_pente }
  return {
    fenetre,
    brut: derive(ctx.signal.t, ctx.signal.rendementBrut, fenetre, o),
    ajuste: derive(ctx.signal.t, ctx.signal.rendementAjuste, fenetre, o),
  }
}

export const VERSIONS = ['brut', 'ajuste'] as const
