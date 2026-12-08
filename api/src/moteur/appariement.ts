import { deroulerEtapes, phasesDepuisBlocs, type Bloc, type EtapeDeroulee } from './blocs.js'
import type { Decoupage } from './phases.js'
import type { Intervalle } from './fenetre.js'

export interface EtapePhase {
  etape: EtapeDeroulee
  phase: Intervalle
}

// Étapes prescrites et phases de l'activité, une à une, groupées par bloc de
// premier niveau. null si le découpage n'est pas conforme ou si ses rôles ne
// sont pas ceux des blocs (phases saisies à la main, blocs sans rôle).
export function apparierBlocs(blocs: Bloc[] | null, decoupage: Decoupage | null): EtapePhase[][] | null {
  const roles = phasesDepuisBlocs(blocs)
  if (!blocs || !decoupage?.conforme || !roles || roles.length !== decoupage.phases.length) return null
  if (roles.some((r, i) => decoupage.phases[i].role !== r)) return null
  const etapes = deroulerEtapes(blocs)
  return blocs.map((_, b) => etapes
    .map((etape, i) => ({ etape, phase: { debut_s: decoupage.phases[i].debut_s, fin_s: decoupage.phases[i].fin_s } }))
    .filter(e => e.etape.bloc === b))
}
