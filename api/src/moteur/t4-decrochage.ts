import { analyseRendement, VERSIONS } from './rendement.js'
import { nonEvaluable, type Mesure, type ModuleTest } from './types.js'

// T4 Décrochage (section 8), en allure brute et en allure ajustée. Valeur :
// durée du décrochage (min) ; score : cette durée en % de la durée écoulée de
// l'activité ; 0 sans décrochage. Marge et durée minimale servent aussi à T3
// (le contexte les reçoit de ces paramètres).
export const T4: ModuleTest = {
  id: 'T4',
  nom: 'Décrochage',
  version: 1,
  mode: 'borne_haute',
  parametres: [
    { cle: 'marge_pct', libelle: 'Marge au-dessus de la tendance', unite: '%', defaut: 3, min: 0, max: 50, coach: false },
    { cle: 'duree_min_depassement_min', libelle: 'Durée minimale du dépassement', unite: 'min', defaut: 5, min: 0, max: 60, coach: false },
  ],
  calculer(ctx, params) {
    if (ctx.fcEntreeZ2 == null) return nonEvaluable(ctx.phase, 'zone Z2 absente des zones de FC', [...VERSIONS])
    const c = {
      ...ctx,
      decrochage: {
        marge_pct: params.marge_pct ?? ctx.decrochage.marge_pct,
        duree_min_s: params.duree_min_depassement_min != null ? params.duree_min_depassement_min * 60 : ctx.decrochage.duree_min_s,
      },
    }
    const a = analyseRendement(c, { debut: 'entree_z2', fcEntreeZ2: ctx.fcEntreeZ2, decrochage: true })
    if (!a.brut && !a.ajuste) return nonEvaluable(a.fenetre, 'fenêtre de 2 min ou moins, ou rendement indisponible (FC ou allure manquantes)', [...VERSIONS])

    const mesures: Record<string, Mesure> = {}
    for (const v of VERSIONS) {
      const d = a[v]
      if (!d) { mesures[v] = { valeur: null, score: null, reussi: null }; continue }
      const duree = d.decrochage?.duree_s ?? 0
      mesures[v] = { valeur: duree / 60, score: (duree / ctx.signal.duree_s) * 100, reussi: null }
    }
    const zone = (v: typeof VERSIONS[number]) => {
      const d = a[v]?.decrochage
      return d ? { debut_s: d.debut_s, duree_s: d.duree_s, ecart_moyen_pct: d.ecartMoyenPct, ecart_max_pct: d.ecartMaxPct } : null
    }
    return {
      statut: 'evalue',
      phase: { debut_s: a.fenetre.debut_s, fin_s: a.fenetre.fin_s },
      mesures,
      representatif: 'oui',
      details: {
        fenetre: a.fenetre,
        decrochage: { brut: zone('brut'), ajuste: zone('ajuste') },
        // Droites de tendance sur la fenêtre (valeur = ordonnee + pente × t).
        tendance: { brut: a.brut?.droite ?? null, ajuste: a.ajuste?.droite ?? null },
        duree_totale_course_s: ctx.signal.duree_s,
      },
    }
  },
}
