import { analyseRendement, VERSIONS } from './rendement.js'
import { nonEvaluable, type Mesure, type ModuleTest } from './types.js'

// T3 Dérive du rendement avant décrochage (section 8) : pente en %/h sur la
// partie de la fenêtre qui précède le décrochage (toute la fenêtre sans
// décrochage), en allure brute et en allure ajustée, chacune avec son score.
export const T3: ModuleTest = {
  id: 'T3',
  nom: 'Dérive du rendement avant décrochage',
  version: 1,
  mode: 'borne_haute',
  parametres: [
    // Propriété du calcul (points indépendants après lissage), pas un réglage du coach.
    { cle: 'duree_min_utile_min', libelle: 'Durée minimale utile de la fenêtre', unite: 'min', defaut: 15, min: 1, max: 120, coach: false },
    { cle: 'limite_derive_pct_h', libelle: 'Limite de dérive', unite: '%/h', defaut: null, min: -100, max: 100, coach: true },
  ],
  calculer(ctx, params) {
    if (ctx.fcEntreeZ2 == null) return nonEvaluable(ctx.phase, 'zone Z2 absente des zones de FC', [...VERSIONS])
    const a = analyseRendement(ctx, ctx.fcEntreeZ2)
    if (!a.brut && !a.ajuste) return nonEvaluable(a.fenetre, 'fenêtre de 2 min ou moins, ou rendement indisponible (FC ou allure manquantes)', [...VERSIONS])

    const limite = params.limite_derive_pct_h
    const dureeMinS = (params.duree_min_utile_min ?? 15) * 60
    const mesures: Record<string, Mesure> = {}
    const courtes: string[] = []
    const dureesUtilisees: Record<string, number | null> = {}
    for (const v of VERSIONS) {
      const d = a[v]
      const valeur = d ? (d.decrochage ? d.avantDecrochage?.penteParHeurePct ?? null : d.penteParHeurePct) : null
      const duree = d ? (d.decrochage ? d.avantDecrochage?.duree_s ?? null : a.fenetre.fin_s - a.fenetre.debut_s) : null
      dureesUtilisees[v] = duree
      if (duree != null && duree < dureeMinS) courtes.push(`${v === 'brut' ? 'brute' : 'ajustée'} ${(duree / 60).toFixed(1)} min`)
      mesures[v] = { valeur, score: valeur, reussi: valeur == null || limite == null ? null : valeur <= limite }
    }
    return {
      statut: 'evalue',
      phase: { debut_s: a.fenetre.debut_s, fin_s: a.fenetre.fin_s },
      mesures,
      representatif: courtes.length ? 'peut_etre_non' : 'oui',
      raison_representatif: courtes.length
        ? `partie de fenêtre utilisée sous ${params.duree_min_utile_min ?? 15} min (${courtes.join(', ')})`
        : undefined,
      details: {
        fenetre: a.fenetre,
        duree_utilisee_s: dureesUtilisees,
        derive_globale_pct_h: { brut: a.brut?.penteParHeurePct ?? null, ajuste: a.ajuste?.penteParHeurePct ?? null },
        variation_globale_pct: { brut: a.brut?.variationPct ?? null, ajuste: a.ajuste?.variationPct ?? null },
        rendement_debut_bpk: { brut: a.brut?.valeurDebut ?? null, ajuste: a.ajuste?.valeurDebut ?? null },
      },
    }
  },
}
