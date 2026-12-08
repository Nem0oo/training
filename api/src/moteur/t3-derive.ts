import { analyseRendement, VERSIONS } from './rendement.js'
import { nonEvaluable, type Mesure, type ModuleTest } from './types.js'
import { denivele, type Signal } from './signal.js'
import type { Intervalle } from './fenetre.js'

// Relief de la fenêtre, pour lire la dérive ajustée : dénivelés (m) et pentes
// extrêmes (%, pente lissée du signal).
function relief(s: Signal, f: Intervalle) {
  const alt: number[] = []
  const pentes: number[] = []
  for (let i = 0; i < s.t.length; i++) {
    if (s.t[i] < f.debut_s || s.t[i] > f.fin_s) continue
    alt.push(s.altitude[i])
    if (Number.isFinite(s.pente[i])) pentes.push(s.pente[i] * 100)
  }
  const { plus, moins } = denivele(alt)
  return {
    denivele_positif_m: plus,
    denivele_negatif_m: moins,
    pente_min_pct: pentes.length ? Math.min(...pentes) : null,
    pente_max_pct: pentes.length ? Math.max(...pentes) : null,
  }
}

// T3 Dérive du rendement (section 8), en allure brute et en allure ajustée,
// chacune avec son score. Selon le rôle de la phase :
// - partie EF (ou phase EF) : fenêtre dès l'entrée en Z2, pente sur la partie
//   qui précède le décrochage (toute la fenêtre sans décrochage) ;
// - phase de bloc : toute la phase est la fenêtre, sans détection de
//   décrochage, pente sur toute la phase.
export const T3: ModuleTest = {
  id: 'T3',
  nom: 'Dérive du rendement',
  version: 2,
  mode: 'borne_haute',
  // La pente demande une fenêtre de plus de 2 min (derive.ts).
  duree_min_calcul_s: 120,
  parametres: [
    // Propriété du calcul (points indépendants après lissage), pas un réglage du coach.
    { cle: 'duree_min_utile_min', libelle: 'Durée minimale utile de la fenêtre', unite: 'min', defaut: 15, min: 1, max: 120, coach: false },
    { cle: 'limite_derive_pct_h', libelle: 'Limite de dérive', unite: '%/h', defaut: null, min: -100, max: 100, coach: true },
  ],
  calculer(ctx, params) {
    const bloc = ctx.etape?.role === 'bloc'
    if (!bloc && ctx.fcEntreeZ2 == null) return nonEvaluable(ctx.phase, 'zone Z2 absente des zones de FC', [...VERSIONS])
    const a = analyseRendement(ctx, bloc
      ? { debut: 'phase', fcEntreeZ2: null, decrochage: false }
      : { debut: 'entree_z2', fcEntreeZ2: ctx.fcEntreeZ2, decrochage: true })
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
        role_phase: ctx.etape?.role ?? 'partie_ef',
        detection_decrochage: !bloc,
        fenetre: a.fenetre,
        relief: relief(ctx.signal, a.fenetre),
        duree_utilisee_s: dureesUtilisees,
        derive_globale_pct_h: { brut: a.brut?.penteParHeurePct ?? null, ajuste: a.ajuste?.penteParHeurePct ?? null },
        variation_globale_pct: { brut: a.brut?.variationPct ?? null, ajuste: a.ajuste?.variationPct ?? null },
        rendement_debut_bpk: { brut: a.brut?.valeurDebut ?? null, ajuste: a.ajuste?.valeurDebut ?? null },
      },
    }
  },
}
