// T7 Allure tenue : tests unitaires du module sur des séries synthétiques à
// 1 s. Allure en s/km ; vitesse de la série = 1000 / allure (m/s).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { moduleTest, type ContexteTest } from './registre.js'
import { signalCommun, PARAMETRES_COMMUNS_DEFAUT, type Entree, type ParametresCommuns } from './signal.js'
import { PARAMETRES_DECROCHAGE_DEFAUT } from './derive.js'
import type { Intervalle } from './fenetre.js'

function entree(secondes: number, allure: (s: number) => number | null, opts: { fc?: number | null; alt?: number | null } = {}): Entree {
  const t = Array.from({ length: secondes + 1 }, (_, i) => i)
  return {
    t,
    hr: t.map(() => (opts.fc === undefined ? 150 : opts.fc)),
    spd: t.map(s => { const a = allure(s); return a == null ? null : 1000 / a }),
    alt: t.map(() => (opts.alt === undefined ? 10 : opts.alt)),
    temp: t.map(() => 18),
    duree_s: secondes,
  }
}

function t7(e: Entree, phase: Intervalle, cible: [number, number] | null, communs: ParametresCommuns = PARAMETRES_COMMUNS_DEFAUT) {
  const ctx: ContexteTest = {
    signal: signalCommun(e, communs),
    phase,
    fcEntreeZ2: 147,
    communs,
    decrochage: PARAMETRES_DECROCHAGE_DEFAUT,
    seance: { blocs_prescrits: null, duree_prescrite_min: null, nutrition_prevue_g_h: null, nutrition_respectee: null, nutrition_realisee_g_h: null },
    decoupage: null,
    zonesFc: {},
    etape: cible ? { bloc: 0, role: 'bloc', allure_s_km: cible } : null,
  }
  return moduleTest('T7')!.calculer(ctx, {})
}
type Details = {
  mode: string; seuil_s: number; duree_s: number
  allure_moyenne_s_km: { brut: number | null; ajuste: number | null }
  ecart_s_km: { brut: number | null; ajuste: number | null }
  part_dans_cible_pct: { brut: number | null; ajuste: number | null } | null
  trop_lent_pct: { brut: number | null; ajuste: number | null } | null
  trop_rapide_pct: { brut: number | null; ajuste: number | null } | null
  raison_ajuste?: string
}
const det = (r: ReturnType<typeof t7>) => r.details as unknown as Details

test('T7 : registre, nom « Allure tenue », version 1, mode cible_delta, sans paramètre', () => {
  const m = moduleTest('T7')!
  assert.equal(m.nom, 'Allure tenue')
  assert.equal(m.version, 1)
  assert.equal(m.mode, 'cible_delta')
  assert.deepEqual(m.parametres, [])
})

test('T7 phase longue : allure constante dans la fourchette → 100 % en brute et en ajustée', () => {
  const r = t7(entree(600, () => 300), { debut_s: 0, fin_s: 600 }, [295, 305])
  assert.equal(r.statut, 'evalue')
  for (const v of ['brut', 'ajuste'] as const) {
    assert.ok(Math.abs(r.mesures[v].valeur! - 100) < 1e-9, v)
    assert.equal(r.mesures[v].score, r.mesures[v].valeur)
    assert.equal(r.mesures[v].reussi, null)
  }
  const d = det(r)
  assert.equal(d.mode, 'part_du_temps')
  assert.equal(d.seuil_s, 180)
  assert.equal(d.duree_s, 600)
  assert.ok(Math.abs(d.allure_moyenne_s_km.brut! - 300) < 1e-6)
  assert.equal(d.ecart_s_km.brut, 0)
  assert.equal(r.representatif, 'oui')
})

test('T7 phase longue : moitié trop rapide, moitié trop lente → part faible alors que la moyenne est dans la fourchette', () => {
  const r = t7(entree(600, s => (s < 300 ? 280 : 320)), { debut_s: 0, fin_s: 600 }, [290, 310])
  const d = det(r)
  assert.equal(d.mode, 'part_du_temps')
  // Seule la transition lissée (30 s) traverse la fourchette.
  assert.ok(r.mesures.brut.valeur! < 6, String(r.mesures.brut.valeur))
  assert.ok(Math.abs(d.trop_rapide_pct!.brut! - 50) < 4, String(d.trop_rapide_pct!.brut))
  assert.ok(Math.abs(d.trop_lent_pct!.brut! - 50) < 4, String(d.trop_lent_pct!.brut))
  // Allure moyenne = durée ÷ distance : 600 / (300/280 + 300/320) km ≈ 298,7 s/km, dans la fourchette.
  assert.ok(Math.abs(d.allure_moyenne_s_km.brut! - 600 / (300 / 280 + 300 / 320)) < 0.5, String(d.allure_moyenne_s_km.brut))
  assert.equal(d.ecart_s_km.brut, 0)
})

test('T7 phase courte (30 s) : allure moyenne dans la fourchette → réussi, écart 0', () => {
  const r = t7(entree(600, () => 300), { debut_s: 300, fin_s: 330 }, [295, 305])
  const d = det(r)
  assert.equal(d.mode, 'allure_moyenne')
  assert.equal(d.part_dans_cible_pct, null)
  assert.ok(Math.abs(r.mesures.brut.valeur! - 300) < 1e-6)
  assert.equal(r.mesures.brut.score, 0)
  assert.equal(r.mesures.brut.reussi, true)
  assert.equal(r.mesures.ajuste.reussi, true)
  assert.equal(r.representatif, 'oui')
})

test('T7 phase courte hors fourchette : écart signé à la borne la plus proche, réussi faux', () => {
  const rapide = t7(entree(600, () => 300), { debut_s: 300, fin_s: 330 }, [310, 320])
  assert.ok(Math.abs(rapide.mesures.brut.score! - -10) < 1e-6, String(rapide.mesures.brut.score))
  assert.equal(rapide.mesures.brut.reussi, false)
  const lent = t7(entree(600, () => 300), { debut_s: 300, fin_s: 330 }, [280, 294])
  assert.ok(Math.abs(lent.mesures.brut.score! - 6) < 1e-6, String(lent.mesures.brut.score))
  assert.equal(lent.mesures.brut.reussi, false)
  assert.ok(Math.abs(det(lent).ecart_s_km.brut! - 6) < 1e-6)
})

test('T7 frontière : 179 s en allure moyenne, 180 s en part du temps ; le seuil suit le lissage commun', () => {
  const e = entree(600, () => 300)
  assert.equal(det(t7(e, { debut_s: 100, fin_s: 279 }, [295, 305])).mode, 'allure_moyenne')
  assert.equal(det(t7(e, { debut_s: 100, fin_s: 280 }, [295, 305])).mode, 'part_du_temps')
  const communs = { ...PARAMETRES_COMMUNS_DEFAUT, lissage_signal_s: 20 }
  const r = t7(e, { debut_s: 100, fin_s: 250 }, [295, 305], communs)
  assert.equal(det(r).seuil_s, 120)
  assert.equal(det(r).mode, 'part_du_temps')
})

test('T7 sans fourchette sur la phase → non applicable', () => {
  const r = t7(entree(600, () => 300), { debut_s: 0, fin_s: 600 }, null)
  assert.equal(r.statut, 'non_applicable')
  assert.match(r.raison!, /allure/)
})

test('T7 points valides sur moins de 50 % de la phase → non évaluable', () => {
  const r = t7(entree(600, s => (s < 400 ? null : 300)), { debut_s: 0, fin_s: 600 }, [295, 305])
  assert.equal(r.statut, 'non_evaluable')
  assert.match(r.raison!, /50 %/)
})

test('T7 sans FC : l\'allure est jugée quand même', () => {
  const r = t7(entree(600, () => 300, { fc: null }), { debut_s: 0, fin_s: 600 }, [295, 305])
  assert.equal(r.statut, 'evalue')
  assert.ok(Math.abs(r.mesures.brut.valeur! - 100) < 1e-9)
})

test('T7 sans altitude : brute calculée, ajustée vide avec la raison', () => {
  for (const phase of [{ debut_s: 0, fin_s: 600 }, { debut_s: 300, fin_s: 330 }]) {
    const r = t7(entree(600, () => 300, { alt: null }), phase, [295, 305])
    assert.equal(r.statut, 'evalue')
    assert.ok(r.mesures.brut.valeur != null)
    assert.deepEqual(r.mesures.ajuste, { valeur: null, score: null, reussi: null })
    assert.match(det(r).raison_ajuste!, /altitude/)
  }
})
