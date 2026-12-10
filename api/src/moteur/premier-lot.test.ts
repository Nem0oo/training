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
import type { Bloc, EtapeDeroulee } from './blocs.js'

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
    etape: null,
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
type BlocJuge = { bloc: number; role: string | null; compte: boolean; reussi: boolean | null; mesures: { roles: string[]; unite: string; realise: number; valeur: number; reussi: boolean }[] }
const blocsJuges = (r: ReturnType<typeof calculer>) => r.details.blocs as BlocJuge[]

test('T1 par bloc : chaque bloc dans son unité, retour au calme compris', () => {
  const r = t1Blocs([{ role: 'ef', distance_km: 6 }, { role: 'bloc', distance_km: 1.5 }, { role: 'retour_calme', distance_km: 1.5 }])
  assert.equal(r.statut, 'evalue')
  assert.equal(r.mesures.principal.reussi, true)
  const b = blocsJuges(r)
  assert.deepEqual(b.map(x => [x.bloc, x.compte, x.reussi]), [[0, true, true], [1, true, true], [2, true, true]])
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
  assert.deepEqual(blocsJuges(r).map(x => x.reussi), [false, true, true])
  // Valeur : bloc le plus éloigné de sa cible, réalisé ÷ milieu de la plage.
  assert.ok(Math.abs(r.mesures.principal.valeur! - (40 / 46) * 100) < 1e-9)
})

test('T1 par bloc : la distance fait foi quand une étape a aussi une durée', () => {
  const r = t1Blocs([{ role: 'ef', distance_km: 6, duree_min: 30 }, { role: 'bloc', distance_km: 1.5, duree_min: 15 }, { role: 'retour_calme', duree_min: 10 }])
  assert.equal(r.mesures.principal.reussi, true)
  assert.deepEqual(blocsJuges(r)[0].mesures.map(m => m.unite), ['km'])
})

test('T1 par bloc : fractionné, échauffement compté, récupérations mesurées à part des répétitions « Bloc »', () => {
  // Échauffement 20 min, puis 2 × (1,5 km bloc en 10 min, 5 min récupération).
  const d = decoupe(['echauffement', 'bloc', 'recuperation', 'bloc', 'recuperation'], [0, 20, 30, 35, 45, 50])
  const r = t1Blocs([{ role: 'echauffement', duree_min: 20 }, { role: 'bloc', repetitions: 2, etapes: [{ distance_km: 1.5 }, { role: 'recuperation', duree_min: 5 }] }], d)
  const b = blocsJuges(r)
  assert.deepEqual(b.map(x => x.compte), [true, true])
  assert.deepEqual(b[0].mesures.map(m => [m.roles, m.unite, m.realise]), [[['echauffement'], 'min', 20]])
  assert.deepEqual(b[1].mesures.map(m => [m.roles, m.unite]), [[['bloc'], 'km'], [['recuperation'], 'min']])
  assert.ok(Math.abs(b[1].mesures[0].realise - 3) < 1e-9)
  assert.ok(Math.abs(b[1].mesures[1].realise - 10) < 1e-9)
  assert.equal(r.mesures.principal.reussi, true)
  // Même unité : une récupération trop longue ne compense pas des répétitions trop courtes.
  const memeUnite = t1Blocs([{ role: 'echauffement', duree_min: 20 }, { role: 'bloc', repetitions: 2, etapes: [{ duree_min: 12 }, { role: 'recuperation', duree_min: 3 }] }], d)
  assert.deepEqual(blocsJuges(memeUnite)[1].mesures.map(m => [m.roles, m.realise, m.reussi]), [[['bloc'], 20, false], [['recuperation'], 10, false]])
})

test('T1 par bloc : retour au calme écourté → échec ; étape sans durée ni distance non comptée hors EF et bloc', () => {
  const court = t1Blocs([{ role: 'ef', distance_km: 6 }, { role: 'bloc', distance_km: 1.5 }, { role: 'retour_calme', duree_min: 20 }])
  assert.equal(court.mesures.principal.reussi, false)
  assert.ok(Math.abs(court.mesures.principal.valeur! - 50) < 1e-9)
  const libre = t1Blocs([{ role: 'ef', distance_km: 6 }, { role: 'bloc', distance_km: 1.5 }, { role: 'retour_calme' }])
  assert.equal(libre.statut, 'evalue')
  assert.deepEqual(blocsJuges(libre).map(x => x.compte), [true, true, false])
  const efLibre = t1Blocs([{ role: 'ef' }, { role: 'bloc', distance_km: 1.5 }, { role: 'retour_calme', duree_min: 10 }])
  assert.equal(efLibre.statut, 'non_evaluable')
  assert.match(efLibre.raison!, /sans durée ni distance/)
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

// --- T2 FC dans la plage, phase par phase ----------------------------------------

// FC : 140 pendant 10 min (avant Z2), 150 jusqu'à 40 min, 190 dans le bloc, 120 au retour au calme.
const FC_TROIS_PHASES = (s: number) => (s < 600 ? 140 : s < 2400 ? 150 : s < 3000 ? 190 : 120)
const PHASE_EF = { debut_s: 0, fin_s: 2400 }
const PHASE_BLOC = { debut_s: 2400, fin_s: 3000 }
function t2Phase(etape: EtapeDeroulee | null, phase: Intervalle, fc: (s: number) => number | null = FC_TROIS_PHASES, fcEntreeZ2: number | null = 147) {
  return calculer('T2', { ...contexte(entree(60, fc), phase, {}, fcEntreeZ2), etape })
}
const det2 = (r: ReturnType<typeof calculer>) => r.details as { role_phase: string; cible: { zone?: string; fc: [number, number] }; au_dessus_pct: number; en_dessous_pct: number; temps_compte_s: number }
const proche = (a: number, b: number, quoi: string) => assert.ok(Math.abs(a - b) < 1e-9, `${quoi} : ${a} au lieu de ${b}`)

// Valeurs attendues relevées sur T2 version 2 (jugement bloc par bloc), mêmes séries.
test('T2 phase EF : jugée dès l\'entrée en Z2, valeurs identiques à la version 2', () => {
  const r = t2Phase({ bloc: 0, role: 'ef', zone_cible: 'Z2' }, PHASE_EF)
  assert.equal(r.statut, 'evalue')
  assert.equal(r.phase.debut_s, 605)
  assert.equal(r.phase.fin_s, 2400)
  proche(r.mesures.principal.valeur!, 99.72222222222223, 'dans')
  assert.equal(r.mesures.principal.score, r.mesures.principal.valeur)
  assert.equal(r.mesures.principal.reussi, null)
  proche(det2(r).au_dessus_pct, 0.2777777777777778, 'au-dessus')
  assert.equal(det2(r).en_dessous_pct, 0)
  assert.deepEqual(det2(r).cible, { zone: 'Z2', fc: [147, 163] })
  assert.equal(det2(r).role_phase, 'ef')
})

test('T2 phase bloc : toute la phase, sans attente de la Z2, valeurs identiques à la version 2', () => {
  const z4 = t2Phase({ bloc: 1, role: 'bloc', zone_cible: 'Z4' }, PHASE_BLOC)
  assert.deepEqual(z4.phase, PHASE_BLOC)
  proche(z4.mesures.principal.valeur!, 99.17355371900827, 'dans Z4')
  proche(det2(z4).en_dessous_pct, 0.8264462809917356, 'en dessous') // le point de fin (retour au calme)
  const bpm = t2Phase({ bloc: 1, role: 'bloc', fc_cible: [150, 170] }, PHASE_BLOC)
  assert.equal(bpm.mesures.principal.valeur, 0)
  proche(det2(bpm).au_dessus_pct, 99.17355371900827, 'au-dessus')
  assert.deepEqual(det2(bpm).cible, { fc: [150, 170] })
})

test('T2 : phase sans cible FC → non évaluable', () => {
  const r = t2Phase({ bloc: 1, role: 'bloc', distance_km: [1.5, 1.5] }, PHASE_BLOC)
  assert.equal(r.statut, 'non_evaluable')
  assert.match(r.raison!, /aucune cible FC/)
})

test('T2 : zone absente des zones de FC → non évaluable', () => {
  const r = calculer('T2', { ...contexte(entree(60, FC_TROIS_PHASES), PHASE_BLOC), etape: { bloc: 1, role: 'bloc', zone_cible: 'Z5' }, zonesFc: { Z2: [147, 163] } })
  assert.match(r.raison!, /Z5 absente/)
})

test('T2 : sans FC, sans Z2 pour une EF, ou sans étape prescrite → non évaluable', () => {
  assert.equal(t2Phase({ bloc: 1, role: 'bloc', zone_cible: 'Z4' }, PHASE_BLOC, () => null).statut, 'non_evaluable')
  assert.match(t2Phase({ bloc: 0, role: 'ef', zone_cible: 'Z2' }, PHASE_EF, FC_TROIS_PHASES, null).raison!, /Z2/)
  assert.match(t2Phase(null, PHASE_BLOC).raison!, /étape prescrite/)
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

test('T3 : version 2, « Dérive du rendement »', () => {
  assert.equal(moduleTest('T3')!.version, 2)
  assert.equal(moduleTest('T3')!.nom, 'Dérive du rendement')
})

test('T3 sur l\'EF : fenêtre dès l\'entrée en Z2, pente avant le décrochage, rôle indiqué', () => {
  // Sous la Z2 pendant 5 min, 150 bpm jusqu'à 40 min, 170 ensuite (série du test T4) : décrochage sur la fin.
  const r = calculer('T3', { ...contexte(entree(60, s => (s < 300 ? 140 : s < 2400 ? 150 : 170))), etape: { bloc: 0, role: 'ef' } })
  assert.ok(Math.abs(r.phase.debut_s - 300) <= 60, String(r.phase.debut_s))
  assert.equal(r.details.role_phase, 'ef')
  assert.equal(r.details.detection_decrochage, true)
  assert.ok((r.details.duree_utilisee_s as { brut: number }).brut < 2400, JSON.stringify(r.details))
})

test('T3 sur un bloc : toute la phase est la fenêtre, sans détection de décrochage', () => {
  // Même FC que l'EF : sous l'entrée en Z2 au début, montée sur la fin.
  const fc = (s: number) => (s < 600 ? 140 : s < 2400 ? 150 : 170)
  const r = calculer('T3', { ...contexte(entree(60, fc)), etape: { bloc: 1, role: 'bloc' } })
  assert.equal(r.statut, 'evalue')
  assert.deepEqual(r.phase, { debut_s: 0, fin_s: 3600 })
  assert.equal(r.details.role_phase, 'bloc')
  assert.equal(r.details.detection_decrochage, false)
  assert.deepEqual(r.details.duree_utilisee_s, { brut: 3600, ajuste: 3600 })
  const globale = r.details.derive_globale_pct_h as { brut: number }
  assert.equal(r.mesures.brut.valeur, globale.brut)
  assert.ok(r.mesures.brut.valeur! > 0)
})

test('T3 sur un bloc : la zone Z2 n\'est pas nécessaire ; bloc de moins de 15 min annoté', () => {
  const r = calculer('T3', { ...contexte(entree(60, () => 170), { debut_s: 1200, fin_s: 1800 }, {}, null), etape: { bloc: 1, role: 'bloc' } })
  assert.equal(r.statut, 'evalue')
  assert.equal(r.representatif, 'peut_etre_non')
  assert.match(r.raison_representatif!, /15 min/)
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

test('T3 : relief de la fenêtre dans les détails (D+, D−, pente min et max)', () => {
  // 2,5 m/s et +0,05 m/s d'altitude : pente constante de 2 % ; phase de 10 à 50 min (loin des bords de la série), 120 m de D+.
  const e = entree(60, () => 150)
  const montee = { ...e, alt: e.t.map(s => 10 + 0.05 * s) }
  const r = calculer('T3', { ...contexte(montee, { debut_s: 600, fin_s: 3000 }), etape: { bloc: 1, role: 'bloc' } })
  const relief = r.details.relief as { denivele_positif_m: number; denivele_negatif_m: number; pente_min_pct: number; pente_max_pct: number }
  assert.ok(Math.abs(relief.denivele_positif_m - 120) < 2, JSON.stringify(relief))
  assert.ok(relief.denivele_negatif_m < 0.5, JSON.stringify(relief))
  assert.ok(Math.abs(relief.pente_min_pct - 2) < 0.2 && Math.abs(relief.pente_max_pct - 2) < 0.2, JSON.stringify(relief))
  const plat = calculer('T3', contexte(e)).details.relief as typeof relief
  assert.deepEqual(plat, { denivele_positif_m: 0, denivele_negatif_m: 0, pente_min_pct: 0, pente_max_pct: 0 })
})
