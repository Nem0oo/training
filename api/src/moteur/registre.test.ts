import { test } from 'node:test'
import assert from 'node:assert/strict'
import { REGISTRE, moduleTest, estImplemente, nomTest } from './registre.js'

test('le registre liste T1 à T11 dans l\'ordre, sans doublon', () => {
  assert.deepEqual(REGISTRE.map(t => t.id), ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T10', 'T11'])
})

test('tous les tests du registre sont implémentés', () => {
  const implementes = REGISTRE.filter(estImplemente).map(t => t.id)
  assert.deepEqual(implementes, ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T10', 'T11'])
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
  assert.deepEqual(defauts('T2'), {})
  assert.deepEqual(defauts('T3'), { duree_min_utile_min: 15, limite_derive_pct_h: null })
  assert.deepEqual(defauts('T4'), { marge_pct: 3, duree_min_depassement_min: 5 })
  assert.deepEqual(defauts('T6'), { duree_min_application_min: 0, tolerance_g_h: null })
  assert.deepEqual(defauts('T7'), {})
})

test('moduleTest renvoie undefined pour un identifiant inconnu', () => {
  assert.equal(moduleTest('T99'), undefined)
})

test('tests retirés : T8, T12 et T13 gardent un nom pour relire leurs anciens résultats, sans module ni place au registre', () => {
  assert.equal(nomTest('T8'), 'FC dans la plage du bloc (retiré, fusionné dans T2)')
  assert.equal(moduleTest('T8'), undefined)
  assert.equal(nomTest('T12'), 'Échauffement et retour au calme (retiré, couvert par T1 et T2)')
  assert.equal(moduleTest('T12'), undefined)
  assert.equal(nomTest('T13'), 'Trail et compétition (retiré, couvert par le gabarit de compétition)')
  assert.equal(moduleTest('T13'), undefined)
  assert.ok(!REGISTRE.some(t => t.id === 'T13'))
  assert.equal(nomTest('T2'), 'FC dans la plage')
  assert.equal(nomTest('T3'), 'Dérive du rendement')
  assert.equal(moduleTest('T3')!.version, 2)
  assert.equal(nomTest('T9'), undefined)
})
