// Tests unitaires des modules du premier lot (section 8), sur des séries
// synthétiques à 5 s : cas nominal, donnée manquante (« non évaluable »),
// fenêtre trop courte (« peut être non représentatif »).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { moduleTest, parametresParDefaut, type ContexteTest, type DonneesSeance } from './registre.js'
import { signalCommun, PARAMETRES_COMMUNS_DEFAUT, type Entree } from './signal.js'
import { PARAMETRES_DECROCHAGE_DEFAUT } from './derive.js'
import type { Intervalle } from './fenetre.js'
import type { Decoupage, RolePhase } from './phases.js'
import type { Bloc } from './blocs.js'

const PAS = 5

function entree(minutes: number, fc: (s: number) => number | null, vitesse = 2.5): Entree {
  const t = Array.from({ length: (minutes * 60) / PAS + 1 }, (_, i) => i * PAS)
  return { t, hr: t.map(fc), spd: t.map(() => vitesse), alt: t.map(() => 10), temp: t.map(() => 18), duree_s: minutes * 60 }
}

const ZONES_FC: ContexteTest['zonesFc'] = { Z1: [129, 146], Z2: [147, 163], Z3: [164, 181], Z4: [182, 198], Z5: [198, 215] }

const SEANCE_VIDE: DonneesSeance = { blocs_prescrits: null, duree_prescrite_min: null, nutrition_prevue_g_h: null, nutrition_respectee: null, nutrition_realisee_g_h: null }

function contexte(e: Entree, phase?: Intervalle, seance: Partial<DonneesSeance> = {}, fcEntreeZ2: number | null = 147): ContexteTest {
  return {
    signal: signalCommun(e, PARAMETRES_COMMUNS_DEFAUT),
    phase: phase ?? { debut_s: 0, fin_s: e.duree_s },
    fcEntreeZ2,
    communs: PARAMETRES_COMMUNS_DEFAUT,
    decrochage: PARAMETRES_DECROCHAGE_DEFAUT,
    seance: { ...SEANCE_VIDE, ...seance },
    decoupage: null,
    zonesFc: ZONES_FC,
    cibleAllure: null,
  }
}

function calculer(id: string, ctx: ContexteTest, params: Record<string, number | null> = {}) {
  const m = moduleTest(id)!
  return m.calculer(ctx, { ...parametresParDefaut(m), ...params })
}

// --- T1 Durée ----------------------------------------------------------------

test('T1 : durée réalisée ÷ prescrite, réussi dans le delta', () => {
  const r = calculer('T1', contexte(entree(62, () => 150), undefined, { duree_prescrite_min: 60 }))
  assert.equal(r.statut, 'evalue')
  assert.equal(r.mesures.principal.valeur, (62 / 60) * 100)
  assert.equal(r.mesures.principal.score, r.mesures.principal.valeur)
  assert.equal(r.mesures.principal.reussi, true)
  assert.equal(calculer('T1', contexte(entree(50, () => 150), undefined, { duree_prescrite_min: 60 })).mesures.principal.reussi, false)
})

test('T1 : la durée compte les arrêts et le temps sans FC', () => {
  const r = calculer('T1', contexte(entree(60, s => (s < 600 ? null : 150), 0.5), undefined, { duree_prescrite_min: 60 }))
  assert.equal(r.mesures.principal.valeur, 100)
})

test('T1 : sans durée prescrite → non évaluable', () => {
  const r = calculer('T1', contexte(entree(60, () => 150)))
  assert.equal(r.statut, 'non_evaluable')
  assert.match(r.raison!, /durée prescrite/)
})

// T1 bloc par bloc : 60 min à 2,5 m/s (0,15 km/min), distance cumulée de la montre.
// Phases : EF 0–40 min (6 km), bloc 40–50 min (1,5 km), retour au calme 50–60 min (1,5 km).
function avecDistance(e: Entree): Entree {
  return { ...e, dist: e.t.map(s => (s * 2.5) / 1000) }
}
function decoupe(roles: RolePhase[], bornes: number[]): Decoupage {
  return { conforme: true, phases: roles.map((role, i) => ({ role, debut_s: bornes[i] * 60, fin_s: bornes[i + 1] * 60 })) }
}
const TROIS_PHASES = decoupe(['ef', 'bloc', 'retour_calme'], [0, 40, 50, 60])
function t1Blocs(blocs: Bloc[], d: Decoupage = TROIS_PHASES, e: Entree = avecDistance(entree(60, () => 150)), duree_prescrite_min: number | null = null) {
  return calculer('T1', { ...contexte(e, { debut_s: 2400, fin_s: 3000 }, { blocs_prescrits: blocs, duree_prescrite_min }), decoupage: d })
}
type BlocJuge = { bloc: number; role: string | null; compte: boolean; reussi: boolean | null; mesures: { unite: string; realise: number; valeur: number; reussi: boolean }[] }
const blocsJuges = (r: ReturnType<typeof calculer>) => r.details.blocs as BlocJuge[]

test('T1 par bloc : chaque bloc dans son unité ; le retour au calme ne compte pas', () => {
  const r = t1Blocs([{ role: 'ef', distance_km: 6 }, { role: 'bloc', distance_km: 1.5 }, { role: 'retour_calme', distance_km: 3 }])
  assert.equal(r.statut, 'evalue')
  assert.equal(r.mesures.principal.reussi, true)
  const b = blocsJuges(r)
  assert.deepEqual(b.map(x => [x.bloc, x.compte, x.reussi]), [[0, true, true], [1, true, true], [2, false, null]])
  assert.deepEqual(b.map(x => x.role), ['ef', 'bloc', 'retour_calme'])
  assert.equal(b[1].mesures[0].unite, 'km')
  assert.ok(Math.abs(b[1].mesures[0].realise - 1.5) < 1e-9)
  assert.ok(Math.abs(r.mesures.principal.valeur! - 100) < 1e-9)
})

test('T1 par bloc : durée fixe dans le delta du coach, plage telle quelle', () => {
  assert.equal(t1Blocs([{ role: 'ef', duree_min: 39 }, { role: 'bloc', duree_min: 10 }, { role: 'retour_calme', duree_min: 10 }]).mesures.principal.reussi, true)
  assert.equal(t1Blocs([{ role: 'ef', duree_min: [35, 45] }, { role: 'bloc', duree_min: 10 }, { role: 'retour_calme', duree_min: 10 }]).mesures.principal.reussi, true)
  // 40 min réalisées : dans le delta de 42 (95 %), mais hors de la plage 42–50.
  const r = t1Blocs([{ role: 'ef', duree_min: [42, 50] }, { role: 'bloc', duree_min: 10 }, { role: 'retour_calme', duree_min: 10 }])
  assert.equal(r.mesures.principal.reussi, false)
  assert.deepEqual(blocsJuges(r).map(x => x.reussi), [false, true, null])
  // Valeur : bloc le plus éloigné de sa cible, réalisé ÷ milieu de la plage.
  assert.ok(Math.abs(r.mesures.principal.valeur! - (40 / 46) * 100) < 1e-9)
})

test('T1 par bloc : la distance fait foi quand une étape a aussi une durée', () => {
  const r = t1Blocs([{ role: 'ef', distance_km: 6, duree_min: 30 }, { role: 'bloc', distance_km: 1.5, duree_min: 15 }, { role: 'retour_calme', duree_min: 10 }])
  assert.equal(r.mesures.principal.reussi, true)
  assert.deepEqual(blocsJuges(r)[0].mesures.map(m => m.unite), ['km'])
})

test('T1 par bloc : fractionné, seules les répétitions « Bloc » comptent', () => {
  // Échauffement 20 min, puis 2 × (1,5 km bloc, 5 min récupération) ; phases de 10 min.
  const d = decoupe(['echauffement', 'bloc', 'recuperation', 'bloc', 'recuperation'], [0, 20, 30, 35, 45, 60])
  const r = t1Blocs([{ role: 'echauffement', duree_min: 20 }, { role: 'bloc', repetitions: 2, etapes: [{ distance_km: 1.5 }, { role: 'recuperation', duree_min: 5 }] }], d)
  const b = blocsJuges(r)
  assert.deepEqual(b.map(x => x.compte), [false, true])
  assert.deepEqual(b[1].mesures.map(m => m.unite), ['km'])
  assert.ok(Math.abs(b[1].mesures[0].realise - 3) < 1e-9)
  assert.equal(r.mesures.principal.reussi, true)
})

test('T1 par bloc : sans distance mesurée, un bloc en distance est non évaluable', () => {
  const r = t1Blocs([{ role: 'ef', distance_km: 6 }, { role: 'bloc', distance_km: 1.5 }, { role: 'retour_calme', distance_km: 3 }], TROIS_PHASES, entree(60, () => 150))
  assert.equal(r.statut, 'non_evaluable')
  assert.match(r.raison!, /distance/)
})

test('T1 : blocs sans correspondance avec les phases → durée prescrite sur la phase du rôle', () => {
  // Phases saisies à la main (deux phases pour trois blocs) : comportement d'origine.
  const d = decoupe(['ef', 'bloc'], [0, 40, 60])
  const r = t1Blocs([{ role: 'ef', duree_min: 40 }, { role: 'bloc', duree_min: 10 }, { role: 'retour_calme', duree_min: 10 }], d, avecDistance(entree(60, () => 150)), 10)
  assert.equal(r.details.blocs, undefined)
  assert.ok(Math.abs(r.mesures.principal.valeur! - 100) < 1e-9)
})

// --- T2 FC dans la plage, bloc par bloc ---------------------------------------

type BlocFc = { bloc: number; role: string | null; compte: boolean; statut: string | null; raison?: string; debut_s?: number; dans_pct?: number; au_dessus_pct?: number; en_dessous_pct?: number }
const blocsFc = (r: ReturnType<typeof calculer>) => r.details.blocs as BlocFc[]
// FC : 140 pendant 10 min (avant Z2), 150 jusqu'à 40 min, 190 dans le bloc, 120 au retour au calme.
const FC_TROIS_PHASES = (s: number) => (s < 600 ? 140 : s < 2400 ? 150 : s < 3000 ? 190 : 120)
function t2Blocs(blocs: Bloc[], fc: (s: number) => number | null = FC_TROIS_PHASES, d: Decoupage | null = TROIS_PHASES) {
  return calculer('T2', { ...contexte(entree(60, fc), undefined, { blocs_prescrits: blocs }), decoupage: d })
}

test('T2 : chaque bloc EF et Bloc jugé sur sa zone ; l\'EF commence à l\'entrée en Z2', () => {
  const r = t2Blocs([{ role: 'ef', duree_min: 40, zone_cible: 'Z2' }, { role: 'bloc', duree_min: 10, zone_cible: 'Z4' }, { role: 'retour_calme', duree_min: 10, zone_cible: 'Z1' }])
  assert.equal(r.statut, 'evalue')
  const b = blocsFc(r)
  assert.deepEqual(b.map(x => [x.bloc, x.role, x.compte, x.statut]), [[0, 'ef', true, 'evalue'], [1, 'bloc', true, 'evalue'], [2, 'retour_calme', false, null]])
  assert.ok(Math.abs(b[0].debut_s! - 600) <= 60, String(b[0].debut_s))
  assert.ok(b[0].dans_pct! > 99 && b[1].dans_pct! > 99, JSON.stringify(b))
  assert.ok(r.mesures.principal.valeur! > 99)
  assert.equal(r.mesures.principal.reussi, null)
})

test('T2 : une plage de bpm sur le bloc ; part au-dessus et en dessous', () => {
  const r = t2Blocs([{ role: 'ef', duree_min: 40, fc_cible: [145, 155] }, { role: 'bloc', duree_min: 10, fc_cible: [150, 170] }, { role: 'retour_calme', duree_min: 10 }])
  const b = blocsFc(r)
  assert.ok(b[0].dans_pct! > 99)
  assert.equal(b[1].dans_pct, 0)
  assert.ok(b[1].au_dessus_pct! > 99) // le point de fin (retour au calme) compte en dessous
  assert.ok(b[1].en_dessous_pct! < 1)
  // Valeur : part du temps dans la plage sur l'ensemble des blocs jugés.
  assert.ok(Math.abs(r.mesures.principal.valeur! - 75) < 2, String(r.mesures.principal.valeur))
})

test('T2 : un bloc sans cible FC est non évaluable, les autres sont jugés', () => {
  const r = t2Blocs([{ role: 'ef', duree_min: 40, zone_cible: 'Z2' }, { role: 'bloc', distance_km: 1.5 }, { role: 'retour_calme', duree_min: 10 }])
  assert.equal(r.statut, 'evalue')
  const b = blocsFc(r)
  assert.equal(b[1].statut, 'non_evaluable')
  assert.match(b[1].raison!, /aucune cible FC/)
  assert.ok(r.mesures.principal.valeur! > 99)
})

test('T2 : une étape à allure cible ne compte pas (jugée par T7)', () => {
  const r = t2Blocs([{ role: 'ef', duree_min: 40, zone_cible: 'Z2' }, { role: 'bloc', distance_km: 1.5, allure_min_s_km: 285, allure_max_s_km: 295 }, { role: 'retour_calme', duree_min: 10 }])
  assert.equal(r.statut, 'evalue')
  assert.deepEqual(blocsFc(r).map(x => [x.compte, x.statut]), [[true, 'evalue'], [false, null], [false, null]])
})

test('T2 : zone absente des zones de FC → bloc non évaluable', () => {
  const r = calculer('T2', {
    ...contexte(entree(60, FC_TROIS_PHASES), undefined, { blocs_prescrits: [{ role: 'ef', duree_min: 40, zone_cible: 'Z2' }, { role: 'bloc', duree_min: 10, zone_cible: 'Z5' }, { role: 'retour_calme', duree_min: 10 }] }),
    decoupage: TROIS_PHASES,
    zonesFc: { Z2: [147, 163] },
  })
  assert.match(blocsFc(r)[1].raison!, /Z5 absente/)
})

test('T2 : fractionné, chaque répétition sur sa cible, récupérations non comptées', () => {
  const d = decoupe(['echauffement', 'bloc', 'recuperation', 'bloc', 'recuperation'], [0, 20, 30, 35, 45, 60])
  const fc = (s: number) => (s < 1200 ? 130 : (s >= 1800 && s < 2100) || s >= 2700 ? 120 : 190)
  const r = t2Blocs([{ role: 'echauffement', duree_min: 20 }, { role: 'bloc', repetitions: 2, etapes: [{ duree_min: 10, zone_cible: 'Z4' }, { role: 'recuperation', duree_min: 5 }] }], fc, d)
  const b = blocsFc(r)
  assert.deepEqual(b.map(x => x.compte), [false, true])
  assert.ok(b[1].dans_pct! > 99, JSON.stringify(b))
})

test('T2 : aucun bloc jugé → non évaluable', () => {
  const r = t2Blocs([{ role: 'ef', duree_min: 40 }, { role: 'bloc', duree_min: 10 }, { role: 'retour_calme', duree_min: 10 }])
  assert.equal(r.statut, 'non_evaluable')
  assert.match(r.raison!, /aucune cible FC/)
})

test('T2 : phases différentes des blocs ou sans blocs → non évaluable', () => {
  const blocs: Bloc[] = [{ role: 'ef', duree_min: 40, zone_cible: 'Z2' }, { role: 'bloc', duree_min: 10, zone_cible: 'Z4' }, { role: 'retour_calme', duree_min: 10 }]
  assert.match(t2Blocs(blocs, FC_TROIS_PHASES, decoupe(['ef', 'bloc'], [0, 40, 60])).raison!, /blocs prescrits/)
  assert.match(t2Blocs([], FC_TROIS_PHASES).raison!, /blocs prescrits/)
})

test('T2 : sans FC → bloc non évaluable', () => {
  const r = t2Blocs([{ role: 'ef', duree_min: 40, zone_cible: 'Z2' }, { role: 'bloc', duree_min: 10, zone_cible: 'Z4' }, { role: 'retour_calme', duree_min: 10 }], () => null)
  assert.equal(r.statut, 'non_evaluable')
})

// --- T3 Dérive avant décrochage --------------------------------------------------

test('T3 : rendement stable → dérive nulle en brute et en ajustée, réussi sous la limite', () => {
  const r = calculer('T3', contexte(entree(60, () => 150)), { limite_derive_pct_h: 5 })
  assert.equal(r.statut, 'evalue')
  for (const v of ['brut', 'ajuste'] as const) {
    assert.equal(r.mesures[v].valeur, 0)
    assert.equal(r.mesures[v].reussi, true)
  }
  assert.equal(r.representatif, 'oui')
  assert.equal((r.details.derive_globale_pct_h as { brut: number }).brut, 0)
})

test('T3 : sans limite fixée par le coach, la valeur est fournie sans réussite', () => {
  const r = calculer('T3', contexte(entree(60, () => 150)))
  assert.equal(r.mesures.brut.reussi, null)
})

test('T3 : fenêtre de moins de 15 min → calculé, annoté « peut être non représentatif »', () => {
  const r = calculer('T3', contexte(entree(12, () => 150)))
  assert.equal(r.statut, 'evalue')
  assert.equal(r.representatif, 'peut_etre_non')
  assert.match(r.raison_representatif!, /15 min/)
})

test('T3 : sans FC → non évaluable', () => {
  assert.equal(calculer('T3', contexte(entree(60, () => null))).statut, 'non_evaluable')
})

// --- T4 Décrochage ---------------------------------------------------------------

test('T4 : décrochage détecté, score = durée en % de la durée totale de course', () => {
  // 150 bpm puis 170 bpm à partir de 40 min : rendement +13 % sur la fin.
  const r = calculer('T4', contexte(entree(60, s => (s < 2400 ? 150 : 170))))
  assert.equal(r.statut, 'evalue')
  const d = (r.details.decrochage as Record<'brut' | 'ajuste', { debut_s: number; duree_s: number } | null>).brut!
  assert.ok(d.debut_s > 37 * 60 && d.debut_s < 41 * 60, String(d.debut_s / 60))
  assert.equal(r.mesures.brut.valeur, d.duree_s / 60)
  assert.equal(r.mesures.brut.score, (d.duree_s / 3600) * 100)
})

test('T4 : sans décrochage → score 0 %', () => {
  const r = calculer('T4', contexte(entree(60, () => 150)))
  assert.equal(r.mesures.brut.score, 0)
  assert.equal(r.mesures.ajuste.score, 0)
})

test('T4 : sans FC → non évaluable', () => {
  assert.equal(calculer('T4', contexte(entree(60, () => null))).statut, 'non_evaluable')
})

// --- T6 Nutrition -----------------------------------------------------------------

test('T6 : case « respecté » → réalisé = prévu, écart nul, réussi', () => {
  const r = calculer('T6', contexte(entree(120, () => 150), undefined, { nutrition_prevue_g_h: 60, nutrition_respectee: true }), { tolerance_g_h: 5 })
  assert.equal(r.statut, 'evalue')
  assert.equal(r.mesures.principal.valeur, 0)
  assert.equal(r.mesures.principal.reussi, true)
})

test('T6 : réalisé saisi → réalisé moins prévu ; un manque au-delà de la tolérance échoue, un excès jamais', () => {
  const ctx = (realise: number) => contexte(entree(120, () => 150), undefined, { nutrition_prevue_g_h: 60, nutrition_respectee: false, nutrition_realisee_g_h: realise })
  const manque = calculer('T6', ctx(50), { tolerance_g_h: 5 })
  assert.equal(manque.mesures.principal.valeur, -10)
  assert.equal(manque.mesures.principal.reussi, false)
  assert.equal(calculer('T6', ctx(56), { tolerance_g_h: 5 }).mesures.principal.reussi, true)
  assert.equal(calculer('T6', ctx(90), { tolerance_g_h: 5 }).mesures.principal.reussi, true)
})

test('T6 : case non cochée sans valeur réalisée → réalisé = prévu', () => {
  const r = calculer('T6', contexte(entree(120, () => 150), undefined, { nutrition_prevue_g_h: 60, nutrition_respectee: false }))
  assert.equal(r.mesures.principal.valeur, 0)
})

test('T6 : séance plus courte que la durée minimale d\'application → sans test', () => {
  const r = calculer('T6', contexte(entree(50, () => 150), undefined, { nutrition_prevue_g_h: 60, nutrition_respectee: true }), { duree_min_application_min: 60 })
  assert.equal(r.statut, 'non_applicable')
})

test('T6 : sans nutrition prévue, ou sans saisie de Guillaume → non évaluable', () => {
  assert.equal(calculer('T6', contexte(entree(120, () => 150))).statut, 'non_evaluable')
  assert.equal(calculer('T6', contexte(entree(120, () => 150), undefined, { nutrition_prevue_g_h: 60 })).statut, 'non_evaluable')
})
