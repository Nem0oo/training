import { nonEvaluable, type ModuleTest } from './types.js'

// T6 Nutrition (section 8), sur l'activité entière : g/h réalisé moins g/h
// prévu. Réalisé = prévu si la case « respecté » est cochée ou si aucune valeur
// n'est saisie. Réussi si le manque ne dépasse pas la tolérance du coach ; un
// excès ne fait pas échouer.
export const T6: ModuleTest = {
  id: 'T6',
  nom: 'Nutrition',
  version: 1,
  mode: 'borne_basse',
  parametres: [
    { cle: 'duree_min_application_min', libelle: "Durée minimale d'application (0 = toujours)", unite: 'min', defaut: 0, min: 0, max: 600, coach: true },
    { cle: 'tolerance_g_h', libelle: 'Tolérance', unite: 'g/h', defaut: null, min: 0, max: 200, coach: true },
  ],
  calculer(ctx, params) {
    const duree = ctx.phase.fin_s - ctx.phase.debut_s
    const minimum = (params.duree_min_application_min ?? 0) * 60
    if (duree < minimum) {
      return { ...nonEvaluable(ctx.phase, `séance de ${Math.round(duree / 60)} min, sous la durée minimale d'application`), statut: 'non_applicable' }
    }
    const { nutrition_prevue_g_h: prevue, nutrition_respectee: respectee, nutrition_realisee_g_h: saisie } = ctx.seance
    if (prevue == null) return nonEvaluable(ctx.phase, 'nutrition prévue absente')
    if (respectee == null) return nonEvaluable(ctx.phase, 'nutrition pas encore saisie après la séance')
    const realisee = respectee ? prevue : saisie ?? prevue
    const valeur = realisee - prevue
    const tolerance = params.tolerance_g_h
    return {
      statut: 'evalue',
      phase: ctx.phase,
      mesures: { principal: { valeur, score: valeur, reussi: tolerance == null ? null : valeur >= -tolerance } },
      representatif: 'oui',
      details: { prevue_g_h: prevue, realisee_g_h: realisee, respectee },
    }
  },
}
