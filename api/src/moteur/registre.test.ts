import { test } from 'node:test'
import assert from 'node:assert/strict'
import { REGISTRE, moduleTest, estImplemente } from './registre.js'

test('le registre liste T1 à T13 dans l\'ordre, sans doublon', () => {
  assert.deepEqual(REGISTRE.map(t => t.id), ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9', 'T10', 'T11', 'T12', 'T13'])
})

test('premier lot implémenté, les autres déclarés « non implémenté »', () => {
  const implementes = REGISTRE.filter(estImplemente).map(t => t.id)
  assert.deepEqual(implementes, ['T1', 'T2', 'T3', 'T4', 'T6', 'T8'])
  for (const t of REGISTRE) assert.ok(t.nom.length > 0, t.id)
})

test('chaque test implémenté a une version, un mode de score et des paramètres par défaut cohérents', () => {
  for (const t of REGISTRE.filter(estImplemente)) {
    assert.ok(Number.isInteger(t.version) && t.version >= 1, t.id)
    assert.ok(['plage', 'borne_haute', 'borne_basse', 'cible_delta', 'booleen'].includes(t.mode), t.id)
    const cles = t.parametres.map(p => p.cle)
    assert.equal(new Set(cles).size, cles.length, `${t.id} : clés uniques`)
    for (const p of t.parametres) {
      if (p.defaut !== null && p.min !== undefined) assert.ok(p.defaut >= p.min, `${t.id}.${p.cle}`)
      if (p.defaut !== null && p.max !== undefined) assert.ok(p.defaut <= p.max, `${t.id}.${p.cle}`)
    }
  }
})

test('valeurs par défaut de la section 7', () => {
  const defauts = (id: string) => Object.fromEntries(moduleTest(id)!.parametres.map(p => [p.cle, p.defaut]))
  assert.deepEqual(defauts('T1'), { delta_min_pct: 95, delta_max_pct: 105 })
  assert.deepEqual(defauts('T2'), { fc_min: 0, fc_max: 163 })
  assert.deepEqual(defauts('T8'), { fc_min: 0, fc_max: 163 })
  assert.deepEqual(defauts('T3'), { duree_min_utile_min: 15, limite_derive_pct_h: null })
  assert.deepEqual(defauts('T4'), { marge_pct: 3, duree_min_depassement_min: 5 })
  assert.deepEqual(defauts('T6'), { duree_min_application_min: 0, tolerance_g_h: null })
})

test('moduleTest renvoie undefined pour un identifiant inconnu ou non implémenté', () => {
  assert.equal(moduleTest('T99'), undefined)
  assert.equal(moduleTest('T5'), undefined)
})
