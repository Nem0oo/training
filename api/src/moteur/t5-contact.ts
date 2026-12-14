import { analysePartieEF } from './rendement.js'
import { derive } from './derive.js'
import { contactLisse } from './signal.js'
import { nonEvaluable, type ContexteTest, type ModuleTest } from './types.js'
import type { Intervalle } from './fenetre.js'

const MESURES = ['contact']

// Tendance d'une série lissée sur la fenêtre, avec la fonction de pente de T3 :
// pente en % par heure et variation totale en %, de la valeur de la droite au
// début de la fenêtre. Nulles si la pente n'est pas calculable.
function tendance(ctx: ContexteTest, serie: number[], f: Intervalle) {
  const d = derive(ctx.signal.t, serie, f, { ...ctx.decrochage, echantillonnage: ctx.communs.echantillonnage_pente })
  return {
    pente_pct_h: d?.penteParHeurePct ?? null,
    debut: d?.valeurDebut ?? null,
    variation_pct: d?.variationPct ?? null,
  }
}

// T5 Dérive du temps de contact au sol sur la partie EF. Fenêtre de T3 en
// allure brute : dès l'entrée en Z2, jusqu'au début du décrochage s'il y en a
// un. Le contact n'est pas normalisé par l'allure : la dérive d'allure et de FC
// sur la même fenêtre est fournie à côté pour la lecture du coach.
export const T5: ModuleTest = {
  id: 'T5',
  nom: 'Dérive du temps de contact au sol',
  version: 1,
  mode: 'borne_haute',
  // La pente demande une fenêtre de plus de 2 min (derive.ts).
  duree_min_calcul_s: 120,
  parametres: [
    // Propriété du calcul (points indépendants après lissage), pas un réglage du coach.
    { cle: 'duree_min_utile_min', libelle: 'Durée minimale utile de la fenêtre', unite: 'min', defaut: 15, min: 1, max: 120, coach: false },
    { cle: 'limite_derive_contact_pct_h', libelle: 'Limite de dérive du contact au sol', unite: '%/h', defaut: null, min: -100, max: 100, coach: true },
  ],
  calculer(ctx, params) {
    if (ctx.fcEntreeZ2 == null) return nonEvaluable(ctx.phase, 'zone Z2 absente des zones de FC', MESURES)
    const a = analysePartieEF(ctx)
    const decrochage = a.brut?.decrochage?.debut_s ?? null
    const f: Intervalle = { debut_s: a.fenetre.debut_s, fin_s: decrochage ?? a.fenetre.fin_s }
    const duree = f.fin_s - f.debut_s
    if (!(duree > 120)) return nonEvaluable(f, 'fenêtre de 2 min ou moins', MESURES)

    const s = ctx.signal
    const contact = contactLisse(s, ctx.communs)
    let points = 0
    let somme = 0
    for (let i = 0; i < s.t.length; i++) {
      if (s.t[i] < f.debut_s || s.t[i] > f.fin_s || !Number.isFinite(contact[i])) continue
      points++
      somme += s.contactBrut[i]
    }
    if (points === 0) return nonEvaluable(f, 'aucune donnée de contact au sol sur la fenêtre (séance sans capteur)', MESURES)
    const tContact = tendance(ctx, contact, f)
    if (tContact.pente_pct_h == null) return nonEvaluable(f, `contact au sol sur ${points} points de la fenêtre, 10 au moins sont nécessaires`, MESURES)

    const allure = s.vitesseLissee.map(v => (Number.isFinite(v) && v > 0 ? 1000 / v : NaN))
    const valeur = tContact.pente_pct_h
    const limite = params.limite_derive_contact_pct_h
    const dureeMin = params.duree_min_utile_min ?? 15
    const courte = duree < dureeMin * 60
    return {
      statut: 'evalue',
      phase: f,
      mesures: { contact: { valeur, score: valeur, reussi: limite == null ? null : valeur <= limite } },
      representatif: courte ? 'peut_etre_non' : 'oui',
      raison_representatif: courte ? `partie de fenêtre utilisée sous ${dureeMin} min (${(duree / 60).toFixed(1)} min)` : undefined,
      details: {
        fenetre: f,
        fin_fenetre_t3_s: a.fenetre.fin_s,
        decrochage_debut_s: decrochage,
        duree_utilisee_s: duree,
        points_valides: points,
        contact_moyen_ms: somme / points,
        contact: tContact,               // ms
        allure: tendance(ctx, allure, f), // s/km, pente positive = ralentissement
        fc: tendance(ctx, s.fcLissee, f), // bpm
      },
    }
  },
}
