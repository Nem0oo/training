// T5 Dérive du temps de contact au sol, sur des séries synthétiques à 5 s.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { moduleTest, parametresParDefaut, REGISTRE, type ContexteTest, type DonneesSeance } from './registre.js'
import { signalCommun, PARAMETRES_COMMUNS_DEFAUT, type Entree } from './signal.js'
import { PARAMETRES_DECROCHAGE_DEFAUT } from './derive.js'
import type { Intervalle } from './fenetre.js'

const PAS = 5

interface Series {
  fc?: (s: number) => number | null
  vitesse?: (s: number) => number | null
  contact?: ((s: number) => number | null) | null // null : aucune donnée de contact au sol
}

function entree(minutes: number, o: Series = {}): Entree {
  const t = Array.from({ length: (minutes * 60) / PAS + 1 }, (_, i) => i * PAS)
  const fc = o.fc ?? (() => 150)
  const vitesse = o.vitesse ?? (() => 2.5)
  const e: Entree = { t, hr: t.map(fc), spd: t.map(vitesse), alt: t.map(() => 10), temp: t.map(() => 18), duree_s: minutes * 60 }
  if (o.contact !== null) e.contact = t.map(o.contact ?? (() => 260))
  return e
}

const SEANCE_VIDE: DonneesSeance = { blocs_prescrits: null, duree_prescrite_min: null, nutrition_prevue_g_h: null, nutrition_respectee: null, nutrition_realisee_g_h: null }

function contexte(e: Entree, phase?: Intervalle, fcEntreeZ2: number | null = 147): ContexteTest {
  return {
    signal: signalCommun(e, PARAMETRES_COMMUNS_DEFAUT),
    phase: phase ?? { debut_s: 0, fin_s: e.duree_s },
    fcEntreeZ2,
    communs: PARAMETRES_COMMUNS_DEFAUT,
    decrochage: PARAMETRES_DECROCHAGE_DEFAUT,
    seance: SEANCE_VIDE,
    decoupage: null,
    zonesFc: {},
    etape: null,
  }
}

function calculer(id: string, ctx: ContexteTest, params: Record<string, number | null> = {}) {
  const m = moduleTest(id)!
  return m.calculer(ctx, { ...parametresParDefaut(m), ...params })
}

interface Tendance { pente_pct_h: number | null; debut: number | null; variation_pct: number | null }
const tendance = (r: ReturnType<typeof calculer>, k: 'contact' | 'allure' | 'fc') => r.details[k] as Tendance

// 250 → 275 ms sur une heure : +25 ms/h, soit +10 %/h de la valeur au début.
const LINEAIRE = (s: number) => 250 + (25 * s) / 3600

test('T5 : déclaré dans le registre, mode borne haute, paramètres par défaut', () => {
  const m = moduleTest('T5')!
  assert.equal(m.nom, 'Dérive du temps de contact au sol')
  assert.equal(m.version, 1)
  assert.equal(m.mode, 'borne_haute')
  assert.equal(m.duree_min_calcul_s, 120)
  assert.deepEqual(m.parametres.map(p => [p.cle, p.defaut, p.coach]), [
    ['duree_min_utile_min', 15, false],
    ['limite_derive_contact_pct_h', null, true],
  ])
  assert.ok(!REGISTRE.some(t => t.id === 'T5' && 'nonImplemente' in t))
})

test('T5 : contact linéaire de 250 à 275 ms en une heure à allure constante → +10 %/h, allure et FC sans dérive', () => {
  const r = calculer('T5', contexte(entree(60, { contact: LINEAIRE })))
  assert.equal(r.statut, 'evalue')
  assert.deepEqual(Object.keys(r.mesures), ['contact'])
  const m = r.mesures.contact
  assert.ok(Math.abs(m.valeur! - 10) <= 0.3, String(m.valeur))
  assert.equal(m.score, m.valeur)
  assert.equal(tendance(r, 'contact').pente_pct_h, m.valeur)
  assert.ok(Math.abs(tendance(r, 'contact').debut! - 250) <= 1, JSON.stringify(r.details))
  assert.equal(tendance(r, 'allure').pente_pct_h, 0)
  assert.equal(tendance(r, 'allure').debut, 400) // 2,5 m/s
  assert.equal(tendance(r, 'fc').pente_pct_h, 0)
  assert.equal(tendance(r, 'fc').debut, 150)
  assert.ok(Math.abs((r.details.contact_moyen_ms as number) - 262.5) <= 0.5, String(r.details.contact_moyen_ms))
  assert.equal(r.details.duree_utilisee_s, 3600)
  assert.equal(r.details.points_valides, 721)
  assert.deepEqual(r.details.fenetre, { debut_s: 0, fin_s: 3600 })
  assert.equal(r.representatif, 'oui')
})

test('T5 : contact constant → pente nulle, réussi avec une limite positive', () => {
  const r = calculer('T5', contexte(entree(60)), { limite_derive_contact_pct_h: 1 })
  assert.equal(r.mesures.contact.valeur, 0)
  assert.equal(r.mesures.contact.reussi, true)
})

test('T5 : limite du coach → réussi nul sans limite, vrai ou faux avec', () => {
  const e = entree(60, { contact: LINEAIRE })
  assert.equal(calculer('T5', contexte(e)).mesures.contact.reussi, null)
  assert.equal(calculer('T5', contexte(e), { limite_derive_contact_pct_h: 11 }).mesures.contact.reussi, true)
  assert.equal(calculer('T5', contexte(e), { limite_derive_contact_pct_h: 9 }).mesures.contact.reussi, false)
})

test('T5 : contact qui monte et allure qui ralentit → les deux dérives en détail, score non normalisé', () => {
  const ralentit = (s: number) => 2.75 - (0.25 * s) / 3600
  const r = calculer('T5', contexte(entree(60, { contact: LINEAIRE, vitesse: ralentit })))
  const seul = calculer('T5', contexte(entree(60, { contact: LINEAIRE })))
  assert.equal(r.statut, 'evalue')
  assert.ok(tendance(r, 'allure').pente_pct_h! > 5, JSON.stringify(r.details.allure))
  assert.equal(r.mesures.contact.valeur, tendance(r, 'contact').pente_pct_h)
  assert.equal(r.mesures.contact.valeur, seul.mesures.contact.valeur)
})

test('T5 : fenêtre = celle de T3 ; arrêtée au décrochage de T3 en allure brute', () => {
  // Sous la Z2 pendant 5 min, 150 bpm jusqu'à 40 min, 170 ensuite : décrochage sur la fin.
  const fc = (s: number) => (s < 300 ? 140 : s < 2400 ? 150 : 170)
  const ctx = contexte(entree(60, { fc, contact: LINEAIRE }))
  const t3 = calculer('T3', ctx)
  const r = calculer('T5', ctx)
  const f3 = t3.details.fenetre as Intervalle
  const finT3 = f3.debut_s + (t3.details.duree_utilisee_s as { brut: number }).brut
  assert.ok(finT3 < 3600)
  assert.deepEqual(r.phase, { debut_s: f3.debut_s, fin_s: finT3 })
  assert.deepEqual(r.details.fenetre, r.phase)
  assert.equal(r.details.duree_utilisee_s, finT3 - f3.debut_s)
  assert.equal(r.details.decrochage_debut_s, finT3)
  assert.equal(r.details.fin_fenetre_t3_s, 3600)
})

test('T5 : sans décrochage, toute la fenêtre de T3', () => {
  const fc = (s: number) => (s < 300 ? 140 : 150)
  const ctx = contexte(entree(60, { fc, contact: LINEAIRE }))
  const t3 = calculer('T3', ctx)
  const r = calculer('T5', ctx)
  assert.deepEqual(r.phase, { debut_s: (t3.details.fenetre as Intervalle).debut_s, fin_s: 3600 })
  assert.equal(r.details.decrochage_debut_s, null)
})

test('T5 : fenêtre utilisée de moins de 15 min → calculé, annoté « peut être non représentatif »', () => {
  const r = calculer('T5', contexte(entree(12, { contact: LINEAIRE })))
  assert.equal(r.statut, 'evalue')
  assert.equal(r.representatif, 'peut_etre_non')
  assert.equal(r.raison_representatif, 'partie de fenêtre utilisée sous 15 min (12.0 min)')
})

test('T5 : fenêtre de 2 min ou moins → non évaluable', () => {
  const r = calculer('T5', contexte(entree(2)))
  assert.equal(r.statut, 'non_evaluable')
  assert.equal(r.raison, 'fenêtre de 2 min ou moins')
})

test('T5 : zone Z2 absente → non évaluable, comme T3', () => {
  const r = calculer('T5', contexte(entree(60), undefined, null))
  assert.equal(r.statut, 'non_evaluable')
  assert.equal(r.raison, 'zone Z2 absente des zones de FC')
})

test('T5 : aucune donnée de contact au sol (clé nulle ou absente) → non évaluable avec la raison', () => {
  const raison = 'aucune donnée de contact au sol sur la fenêtre (séance sans capteur)'
  const absente = calculer('T5', contexte(entree(60, { contact: null })))
  assert.equal(absente.statut, 'non_evaluable')
  assert.equal(absente.raison, raison)
  const nulle = calculer('T5', contexte(entree(60, { contact: () => null })))
  assert.equal(nulle.raison, raison)
  assert.deepEqual(Object.keys(nulle.mesures), ['contact'])
})

test('T5 : contact présent sur une partie de la fenêtre seulement → calcul sur les points valides', () => {
  const r = calculer('T5', contexte(entree(60, { contact: s => (s < 1800 ? LINEAIRE(s) : null) })))
  assert.equal(r.statut, 'evalue')
  assert.ok(Math.abs(r.mesures.contact.valeur! - 10) <= 0.5, String(r.mesures.contact.valeur))
  assert.equal(r.details.points_valides, 360)
})

test('T5 : point de contact non retenu quand l\'allure est sous la garde technique', () => {
  // 5 min à 0,5 m/s (plus lent que 15:00/km) au milieu : 60 points de contact écartés.
  const r = calculer('T5', contexte(entree(60, { contact: LINEAIRE, vitesse: s => (s >= 1800 && s < 2100 ? 0.5 : 2.5) })))
  assert.equal(r.details.points_valides, 721 - 60)
})
