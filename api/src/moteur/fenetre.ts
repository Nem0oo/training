import type { Signal } from './signal.js'

export interface Intervalle {
  debut_s: number
  fin_s: number
}

// Durée d'un intervalle arrondie à la milliseconde : les bornes de phase sont
// des cumuls de durées de tour (au millième), dont la différence porte du
// bruit de virgule flottante (1079,6 − 899,6 = 179,9999999999999).
export function dureeIntervalle(i: Intervalle): number {
  return Math.round((i.fin_s - i.debut_s) * 1000) / 1000
}

export interface Fenetre extends Intervalle {
  z2Atteinte: boolean
}

export interface OptionsFenetre {
  fcEntreeZ2: number  // borne basse de la zone Z2 (table fc_zones)
  plafondZ2S: number  // attente maximale de l'entrée en Z2 depuis le début de la phase
  finIgnoreeS: number // secondes retirées à la fin de la phase
}

// Fenêtre analysée dans une phase (section 6.6) : début dès que la FC lissée
// atteint l'entrée en Z2, au plus tard au plafond ; fin = fin de la phase
// moins la fin ignorée. Ce qui précède le début ne sert pas au calcul.
export function fenetreAnalysee(s: Signal, phase: Intervalle, o: OptionsFenetre): Fenetre {
  const plafond = Math.min(phase.debut_s + o.plafondZ2S, phase.fin_s)
  let debut = plafond
  let z2Atteinte = false
  for (let i = 0; i < s.t.length; i++) {
    if (s.t[i] < phase.debut_s) continue
    const fc = s.fcLissee[i]
    if (Number.isFinite(fc) && fc >= o.fcEntreeZ2) {
      debut = Math.min(s.t[i], plafond)
      z2Atteinte = s.t[i] <= phase.debut_s + o.plafondZ2S
      break
    }
  }
  return { debut_s: debut, fin_s: phase.fin_s - o.finIgnoreeS, z2Atteinte }
}
