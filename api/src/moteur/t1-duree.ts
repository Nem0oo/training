import { nonEvaluable, type ModuleTest } from './types.js'

// T1 Durée (section 8) : durée réalisée de la phase (arrêts et temps ignoré
// compris, par différence d'horodatages) ÷ durée prescrite par le coach.
export const T1: ModuleTest = {
  id: 'T1',
  nom: 'Durée',
  version: 1,
  mode: 'cible_delta',
  parametres: [
    { cle: 'delta_min_pct', libelle: 'Delta bas autour de la durée prescrite', unite: '%', defaut: 95, min: 0, max: 200, coach: true },
    { cle: 'delta_max_pct', libelle: 'Delta haut autour de la durée prescrite', unite: '%', defaut: 105, min: 0, max: 300, coach: true },
  ],
  calculer(ctx, params) {
    const prescrite = ctx.seance.duree_prescrite_min
    if (prescrite == null || prescrite <= 0) return nonEvaluable(ctx.phase, 'durée prescrite absente')
    const realisee = ctx.phase.fin_s - ctx.phase.debut_s
    const valeur = (realisee / (prescrite * 60)) * 100
    const { delta_min_pct: bas, delta_max_pct: haut } = params
    return {
      statut: 'evalue',
      phase: ctx.phase,
      mesures: { principal: { valeur, score: valeur, reussi: bas == null || haut == null ? null : valeur >= bas && valeur <= haut } },
      representatif: 'oui',
      details: { duree_realisee_s: realisee, duree_prescrite_min: prescrite },
    }
  },
}
