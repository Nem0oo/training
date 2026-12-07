// Tests unitaires des modules du premier lot (section 8), sur des séries
// synthétiques à 5 s : cas nominal, donnée manquante (« non évaluable »),
// fenêtre trop courte (« peut être non représentatif »).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { moduleTest, parametresParDefaut, type ContexteTest, type DonneesSeance } from './registre.js'
import { signalCommun, PARAMETRES_COMMUNS_DEFAUT, type Entree } from './signal.js'
import { PARAMETRES_DECROCHAGE_DEFAUT } from './derive.js'
import type { Intervalle } from './fenetre.js'

const PAS = 5

function entree(minutes: number, fc: (s: number) => number | null, vitesse = 2.5): Entree {
  const t = Array.from({ length: (minutes * 60) / PAS + 1 }, (_, i) => i * PAS)
  return { t, hr: t.map(fc), spd: t.map(() => vitesse), alt: t.map(() => 10), temp: t.map(() => 18), duree_s: minutes * 60 }
}

const SEANCE_VIDE: DonneesSeance = { duree_prescrite_min: null, nutrition_prevue_g_h: null, nutrition_respectee: null, nutrition_realisee_g_h: null }

function contexte(e: Entree, phase?: Intervalle, seance: Partial<DonneesSeance> = {}, fcEntreeZ2: number | null = 147): ContexteTest {
  return {
    signal: signalCommun(e, PARAMETRES_COMMUNS_DEFAUT),
    phase: phase ?? { debut_s: 0, fin_s: e.duree_s },
    fcEntreeZ2,
    communs: PARAMETRES_COMMUNS_DEFAUT,
    decrochage: PARAMETRES_DECROCHAGE_DEFAUT,
    seance: { ...SEANCE_VIDE, ...seance },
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

// --- T2 et T8 FC dans la plage -------------------------------------------------

test('T2 : part du temps de la fenêtre (dès l\'entrée en Z2) avec la FC brute dans la plage', () => {
  // 10 min à 140 (avant Z2), puis 30 min à 150, puis 20 min à 170.
  const fc = (s: number) => (s < 600 ? 140 : s < 2400 ? 150 : 170)
  const r = calculer('T2', contexte(entree(60, fc)), { fc_min: 145, fc_max: 163 })
  assert.equal(r.statut, 'evalue')
  const { principal } = r.mesures
  // Fenêtre : entrée en Z2 vers 10 min (FC lissée) jusqu'à 60 min ; 170 bpm au-delà de 40 min.
  assert.ok(Math.abs(principal.valeur! - 60) < 1.5, String(principal.valeur))
  assert.equal(principal.score, principal.valeur)
  assert.ok(Math.abs((r.details.au_dessus_pct as number) + principal.valeur! - 100) < 1e-9)
  assert.equal(r.details.en_dessous_pct, 0)
  assert.equal(r.representatif, 'oui')
})

test('T2 : sans FC → non évaluable', () => {
  const r = calculer('T2', contexte(entree(60, () => null)))
  assert.equal(r.statut, 'non_evaluable')
})

test('T2 : sans zone Z2 dans fc_zones → non évaluable', () => {
  const r = calculer('T2', contexte(entree(60, () => 150), undefined, {}, null))
  assert.equal(r.statut, 'non_evaluable')
  assert.match(r.raison!, /Z2/)
})

test('T8 : même calcul sur tout le bloc, sans attendre la Z2', () => {
  const fc = (s: number) => (s < 1800 ? 130 : 175)
  const r = calculer('T8', contexte(entree(60, fc), { debut_s: 1800, fin_s: 3600 }), { fc_min: 170, fc_max: 180 })
  assert.equal(r.statut, 'evalue')
  assert.ok(r.mesures.principal.valeur! > 99, String(r.mesures.principal.valeur))
  assert.deepEqual(r.phase, { debut_s: 1800, fin_s: 3600 })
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
