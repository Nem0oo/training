// Évaluation complète d'une séance : signal commun, découpage en phases,
// tests du gabarit sur la phase de leur rôle, détail compact pour l'affichage
// et valeurs de contexte. Fonction pure et déterministe.
import type { GarminActivity } from '../garmin/client.js'
import { normaliser, signalCommun, type ParametresCommuns, type Signal } from './signal.js'
import { decouper, phasePourRole, type Decoupage, type RolePhase, type RoleTest } from './phases.js'
import { gabarit, type TypeSeance } from './gabarits.js'
import { moduleTest } from './registre.js'
import { MESURE_VIDE, type ContexteTest, type Mesure, type Parametres, type Representatif, type ResultatCalcul } from './types.js'
import type { Intervalle } from './fenetre.js'
import type { ParametresDecrochage } from './derive.js'
import { ciblesAllureParPhase, type Bloc } from './blocs.js'
import { apparierBlocs } from './appariement.js'

export interface SeanceAEvaluer {
  type: TypeSeance
  tags: string[]
  phases_prescrites: RolePhase[] | null
  blocs_prescrits: Bloc[] | null
  duree_prescrite_min: number | null
  nutrition_prevue_g_h: number | null
  nutrition_respectee: boolean | null
  nutrition_realisee_g_h: number | null
  parametres_coach: Record<string, Parametres> | null // valeurs du coach, par test
}

export interface ParametresEvaluation {
  communs: ParametresCommuns
  tests: Record<string, Parametres> // paramètres courants de chaque test
  fcEntreeZ2: number | null
  zonesFc: Record<string, [number, number]> // « Z1 » à « Z5 » → [fc_min, fc_max]
}

export interface ResultatTest {
  test_id: string
  version: number
  role: RoleTest
  phase_index: number | null // rang de la phase (T7 : 1 à N), null pour un résultat unique
  statut: 'evalue' | 'non_evaluable' | 'non_applicable'
  raison?: string
  phase: Intervalle
  mesures: Record<string, Mesure>
  representatif: Representatif
  raison_representatif?: string
  parametres: { communs: ParametresCommuns; test: Parametres; decrochage: ParametresDecrochage; fc_entree_z2: number | null }
  details: Record<string, unknown>
}

export interface DetailSeance {
  t: number[]
  fc: (number | null)[]
  allure_s_km: (number | null)[]
  rendement_brut: (number | null)[]
  rendement_ajuste: (number | null)[]
  altitude: (number | null)[]
}

export interface ContexteSeance {
  duree_s: number
  distance_km: number | null
  fc_moyenne: number | null
  allure_moyenne_s_km: number | null
  denivele_positif_m: number
  denivele_negatif_m: number
  temperature_moyenne_c: number | null
  derive_globale_pct_h: { brut: number | null; ajuste: number | null } | null // T3, sur la partie EF
}

export interface Evaluation {
  decoupage: Decoupage
  resultats: ResultatTest[]
  detail: DetailSeance
  contexte: ContexteSeance
}

const arrondi = (v: number, d = 1) => (Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : null)
const moyenne = (a: number[]) => {
  const ok = a.filter(Number.isFinite)
  return ok.length ? ok.reduce((s, v) => s + v, 0) / ok.length : null
}

function detailCompact(s: Signal, cible: number): DetailSeance {
  const pas = Math.max(1, Math.ceil(s.t.length / cible))
  const idx: number[] = []
  for (let i = 0; i < s.t.length; i += pas) idx.push(i)
  return {
    t: idx.map(i => s.t[i]),
    fc: idx.map(i => arrondi(s.fcLissee[i])),
    allure_s_km: idx.map(i => (s.vitesseLissee[i] > 0 ? arrondi(1000 / s.vitesseLissee[i]) : null)),
    rendement_brut: idx.map(i => arrondi(s.rendementBrut[i], 2)),
    rendement_ajuste: idx.map(i => arrondi(s.rendementAjuste[i], 2)),
    altitude: idx.map(i => arrondi(s.altitude[i])),
  }
}

function denivele(alt: number[]): { plus: number; moins: number } {
  let plus = 0
  let moins = 0
  let prec = NaN
  for (const a of alt) {
    if (!Number.isFinite(a)) continue
    if (Number.isFinite(prec)) {
      if (a > prec) plus += a - prec
      else moins += prec - a
    }
    prec = a
  }
  return { plus, moins }
}

// Un résultat par phase qui a une fourchette d'allure, rang 1 à N dans
// l'ordre des phases. Un seul résultat sans rang si aucune phase n'en a
// (non applicable) ou si les phases de l'activité ne correspondent pas aux
// blocs prescrits (non évaluable).
function parPhaseAllure(
  blocs: Bloc[] | null, decoupage: Decoupage, duree: number,
  commun: Omit<ResultatTest, 'statut' | 'raison' | 'phase' | 'mesures' | 'representatif' | 'raison_representatif' | 'details'>,
  calculer: (phase: Intervalle, cible: [number, number]) => ResultatCalcul,
): ResultatTest[] {
  const cibles = ciblesAllureParPhase(blocs)
  const seul = (statut: 'non_applicable' | 'non_evaluable', raison: string): ResultatTest[] => [{
    ...commun, statut, raison, phase: { debut_s: 0, fin_s: duree },
    mesures: { brut: MESURE_VIDE, ajuste: MESURE_VIDE }, representatif: 'oui', details: {},
  }]
  if (!cibles.some(c => c)) return seul('non_applicable', 'pas de fourchette d\'allure dans la séance')
  if (!apparierBlocs(blocs, decoupage)) {
    return seul('non_evaluable', decoupage.raison ?? 'phases de l\'activité différentes des blocs prescrits')
  }
  const res: ResultatTest[] = []
  decoupage.phases.forEach((p, i) => {
    const cible = cibles[i]
    if (!cible) return
    const phase = { debut_s: p.debut_s, fin_s: p.fin_s }
    res.push({ ...commun, phase_index: res.length + 1, ...calculer(phase, cible) })
  })
  return res
}

export function evaluerSeance(activite: GarminActivity, seance: SeanceAEvaluer, p: ParametresEvaluation): Evaluation {
  const signal = signalCommun(normaliser(activite), p.communs)
  const duree = signal.duree_s
  const decoupage = decouper(activite.laps, activite.series.timestamps[0] ?? activite.summary.start_time, duree, seance.phases_prescrites)
  const t4 = p.tests.T4 ?? {}
  const decrochage: ParametresDecrochage = {
    marge_pct: t4.marge_pct ?? 3,
    duree_min_s: (t4.duree_min_depassement_min ?? 5) * 60,
  }

  const resultats: ResultatTest[] = []
  for (const ligne of gabarit(seance.type, seance.tags)) {
    const m = moduleTest(ligne.test)
    if (!m) continue
    const params: Parametres = { ...p.tests[m.id], ...(seance.parametres_coach?.[m.id] ?? {}) }
    const copie = { communs: p.communs, test: params, decrochage, fc_entree_z2: p.fcEntreeZ2 }
    const commun = { test_id: m.id, version: m.version, role: ligne.role, parametres: copie, phase_index: null }
    const contexte = (phase: Intervalle, cibleAllure: [number, number] | null = null): ContexteTest => ({
      signal,
      phase,
      fcEntreeZ2: p.fcEntreeZ2,
      communs: p.communs,
      decrochage,
      decoupage,
      zonesFc: p.zonesFc,
      cibleAllure,
      seance: {
        blocs_prescrits: seance.blocs_prescrits,
        duree_prescrite_min: seance.duree_prescrite_min,
        nutrition_prevue_g_h: seance.nutrition_prevue_g_h,
        nutrition_respectee: seance.nutrition_respectee,
        nutrition_realisee_g_h: seance.nutrition_realisee_g_h,
      },
    })
    if (ligne.role === 'phases_allure') {
      resultats.push(...parPhaseAllure(seance.blocs_prescrits, decoupage, duree, commun,
        (phase, cible) => m.calculer(contexte(phase, cible), params)))
      continue
    }
    const ph = phasePourRole(decoupage, ligne.role, duree)
    if (!ph.intervalle) {
      resultats.push({
        ...commun,
        statut: ph.absente ? 'non_applicable' : 'non_evaluable',
        raison: ph.absente ? 'pas de bloc dans la séance' : ph.raison,
        phase: { debut_s: 0, fin_s: duree },
        mesures: { principal: MESURE_VIDE },
        representatif: 'oui',
        details: {},
      })
      continue
    }
    resultats.push({ ...commun, ...m.calculer(contexte(ph.intervalle), params) })
  }

  const t3 = resultats.find(r => r.test_id === 'T3' && r.statut === 'evalue')
  const dist = activite.summary.total_distance_km
  const { plus, moins } = denivele(signal.altitude)
  const contexte: ContexteSeance = {
    duree_s: duree,
    distance_km: dist,
    fc_moyenne: moyenne(signal.fcBrute),
    allure_moyenne_s_km: dist ? duree / dist : null,
    denivele_positif_m: plus,
    denivele_negatif_m: moins,
    temperature_moyenne_c: moyenne(signal.temperature),
    derive_globale_pct_h: t3 ? (t3.details.derive_globale_pct_h as ContexteSeance['derive_globale_pct_h']) : null,
  }

  return { decoupage, resultats, detail: detailCompact(signal, p.communs.echantillonnage_detail), contexte }
}

