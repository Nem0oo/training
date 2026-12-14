// Évaluation complète d'une séance : signal commun, découpage en phases,
// tests du gabarit sur la phase de leur rôle, détail compact pour l'affichage
// et valeurs de contexte. Fonction pure et déterministe.
import type { GarminActivity } from '../garmin/client.js'
import { denivele, normaliser, signalCommun, type ParametresCommuns, type Signal } from './signal.js'
import { decouper, phasePourRole, type Decoupage, type RolePhase, type RoleTest } from './phases.js'
import { gabarit, type CiblePhase, type LigneGabarit, type TypeSeance } from './gabarits.js'
import { moduleGroupe, moduleTest } from './registre.js'
import { MESURE_VIDE, type ContexteGroupe, type ContexteTest, type Mesure, type Parametres, type Representatif, type ResultatCalcul } from './types.js'
import { dureeIntervalle, type Intervalle } from './fenetre.js'
import type { ParametresDecrochage } from './derive.js'
import { deroulerEtapes, groupesRepetitions, type Bloc, type EtapeDeroulee } from './blocs.js'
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
  phase_index: number | null // tests par phase : rang de la phase dans l'activité (1 à N) ; null pour un résultat unique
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
  // Points du signal écartés des calculs (allure plus lente que l'allure
  // maximale retenue, vitesse ou FC absente) sur le total : pour information,
  // sans effet sur les tests.
  points: { total: number; exclus: number }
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

const nb = (v: number) => String(Math.round(v * 10) / 10).replace('.', ',')

// Mesures d'un résultat vide : brute et ajustée pour les tests qui ont les deux,
// « contact » pour T5.
const mesuresVides = (id: string) =>
  ['T3', 'T4', 'T7', 'T10'].includes(id) ? ['brut', 'ajuste'] : id === 'T5' ? ['contact'] : ['principal']

const ciblePhase = (e: EtapeDeroulee): CiblePhase | null =>
  e.allure_s_km ? 'allure' : e.zone_cible || e.fc_cible ? 'fc' : null

// Raison d'un test par phase sans phase retenue.
function aucunePhase(l: LigneGabarit): string {
  if (l.cible === 'allure') return 'pas de fourchette d\'allure dans la séance'
  if (l.cible === 'fc') return 'aucune phase à cible FC'
  return 'pas de bloc dans la séance'
}

// Un résultat par phase retenue par la ligne du gabarit (rôle de la phase
// dans roles_phase, cible de son étape prescrite égale à cible, ou sans cible
// pour un rôle de roles_sans_cible), repéré par
// le rang de la phase dans l'activité (1 à N). Une phase de durée inférieure
// ou égale au minimum calculable du test (duree_min_calcul_s) n'a pas de
// ligne. Un seul résultat sans rang si aucune phase n'est retenue ou si toutes
// sont trop courtes (non applicable), ou si les phases de l'activité ne
// correspondent pas aux blocs prescrits (non évaluable).
function parPhase(
  ligne: LigneGabarit, blocs: Bloc[] | null, decoupage: Decoupage, duree: number, mesures: string[], dureeMinCalcul: number | undefined,
  commun: Omit<ResultatTest, 'statut' | 'raison' | 'phase' | 'mesures' | 'representatif' | 'raison_representatif' | 'details'>,
  calculer: (phase: Intervalle, etape: EtapeDeroulee) => ResultatCalcul,
): ResultatTest[] {
  const retenue = (e: EtapeDeroulee) => (!ligne.roles_phase || (e.role !== undefined && ligne.roles_phase.includes(e.role)))
    && (!ligne.cible || ciblePhase(e) === ligne.cible
      || (ciblePhase(e) === null && e.role !== undefined && !!ligne.roles_sans_cible?.includes(e.role)))
  const etapes = deroulerEtapes(blocs)
  const seul = (statut: 'non_applicable' | 'non_evaluable', raison: string): ResultatTest[] => [{
    ...commun, statut, raison, phase: { debut_s: 0, fin_s: duree },
    mesures: Object.fromEntries(mesures.map(m => [m, MESURE_VIDE])), representatif: 'oui', details: {},
  }]
  if (!etapes.length) return seul('non_applicable', 'pas de blocs prescrits dans la séance')
  if (!etapes.some(retenue)) return seul('non_applicable', aucunePhase(ligne))
  if (!apparierBlocs(blocs, decoupage)) {
    return seul('non_evaluable', decoupage.raison ?? 'phases de l\'activité différentes des blocs prescrits')
  }
  const res: ResultatTest[] = []
  let tropCourtes = 0
  decoupage.phases.forEach((p, i) => {
    if (!retenue(etapes[i])) return
    if (dureeMinCalcul != null && dureeIntervalle(p) <= dureeMinCalcul) { tropCourtes++; return }
    res.push({ ...commun, phase_index: i + 1, ...calculer({ debut_s: p.debut_s, fin_s: p.fin_s }, etapes[i]) })
  })
  if (!res.length && tropCourtes) {
    return seul('non_applicable', `phases trop courtes pour le calcul (${nb(dureeMinCalcul! / 60)} min ou moins)`)
  }
  return res
}

// Un résultat par groupe de répétitions (phases d'un même nœud des blocs
// prescrits, rôle dans roles_phase, 2 au moins), repéré par le rang de sa
// première phase ; intervalle de la première à la dernière phase, numéro de
// série dans les détails. Un seul résultat sans rang s'il n'y a pas de blocs
// prescrits ou pas de groupe (non applicable), ou si les phases de l'activité
// ne correspondent pas aux blocs prescrits (non évaluable).
// Nom du rôle de phase dans la raison « pas de répétitions de … ».
const LIBELLE_GROUPE: Partial<Record<RolePhase, string>> = { bloc: 'bloc', recuperation: 'récupération' }

function parGroupe(
  ligne: LigneGabarit, blocs: Bloc[] | null, decoupage: Decoupage, duree: number, mesures: string[],
  commun: Omit<ResultatTest, 'statut' | 'raison' | 'phase' | 'mesures' | 'representatif' | 'raison_representatif' | 'details'>,
  calculer: (phases: ContexteGroupe['phases']) => ResultatCalcul,
): ResultatTest[] {
  const seul = (statut: 'non_applicable' | 'non_evaluable', raison: string): ResultatTest[] => [{
    ...commun, statut, raison, phase: { debut_s: 0, fin_s: duree },
    mesures: Object.fromEntries(mesures.map(m => [m, MESURE_VIDE])), representatif: 'oui', details: {},
  }]
  const etapes = deroulerEtapes(blocs)
  if (!etapes.length) return seul('non_applicable', 'pas de blocs prescrits dans la séance')
  const roles = ligne.roles_phase ?? ['bloc']
  const groupes = groupesRepetitions(blocs, roles)
  if (!groupes.length) {
    return seul('non_applicable', `pas de répétitions de ${roles.map(r => LIBELLE_GROUPE[r] ?? r).join(' ou ')} dans la séance`)
  }
  if (!apparierBlocs(blocs, decoupage)) {
    return seul('non_evaluable', decoupage.raison ?? 'phases de l\'activité différentes des blocs prescrits')
  }
  return groupes.map((g, n) => {
    const r = calculer(g.map(i => ({
      intervalle: { debut_s: decoupage.phases[i].debut_s, fin_s: decoupage.phases[i].fin_s },
      phase_index: i + 1,
      etape: etapes[i],
    })))
    return { ...commun, phase_index: g[0] + 1, ...r, details: { serie: n + 1, ...r.details } }
  })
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
    const g = moduleGroupe(ligne.test)
    const def = m ?? g
    if (!def) continue
    const params: Parametres = { ...p.tests[def.id], ...(seance.parametres_coach?.[def.id] ?? {}) }
    const copie = { communs: p.communs, test: params, decrochage, fc_entree_z2: p.fcEntreeZ2 }
    const commun = { test_id: def.id, version: def.version, role: ligne.role, parametres: copie, phase_index: null }
    if (g) {
      if (ligne.role === 'chaque_groupe') {
        resultats.push(...parGroupe(ligne, seance.blocs_prescrits, decoupage, duree, mesuresVides(g.id), commun,
          phases => g.calculerGroupe({ signal, communs: p.communs, phases }, params)))
      }
      continue
    }
    if (!m) continue
    const contexte = (phase: Intervalle, etape: EtapeDeroulee | null = null): ContexteTest => ({
      signal,
      phase,
      fcEntreeZ2: p.fcEntreeZ2,
      communs: p.communs,
      decrochage,
      decoupage,
      zonesFc: p.zonesFc,
      etape,
      seance: {
        blocs_prescrits: seance.blocs_prescrits,
        duree_prescrite_min: seance.duree_prescrite_min,
        nutrition_prevue_g_h: seance.nutrition_prevue_g_h,
        nutrition_respectee: seance.nutrition_respectee,
        nutrition_realisee_g_h: seance.nutrition_realisee_g_h,
      },
    })
    if (ligne.role === 'chaque_phase') {
      resultats.push(...parPhase(ligne, seance.blocs_prescrits, decoupage, duree, mesuresVides(m.id), m.duree_min_calcul_s, commun,
        (phase, etape) => m.calculer(contexte(phase, etape), params)))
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

  const t3 = resultats.find(r => r.test_id === 'T3' && r.role === 'partie_ef' && r.statut === 'evalue')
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
    points: { total: signal.valide.length, exclus: signal.valide.filter(v => !v).length },
  }

  return { decoupage, resultats, detail: detailCompact(signal, p.communs.echantillonnage_detail), contexte }
}

