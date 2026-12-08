// Tests HTTP des paramètres des tests de séance, sur une base SQLite temporaire.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { Server } from 'http'
import type { AddressInfo } from 'net'

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'training-params-test-'))
const KEY = 'test-internal-key'

const { createApp } = await import('../app.js')
const { default: db } = await import('../db.js')
const { initialiserParametres, lireParametres } = await import('../lib/parametres.js')

let server: Server
let base: string

before(async () => {
  server = createApp({ apiPassword: 'pw', jwtSecret: 'secret', internalApiKey: KEY }).listen(0)
  await new Promise(r => server.once('listening', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
after(() => { server.close() })

async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Internal-Key': KEY },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  })
  return { status: res.status, json: await res.json().catch(() => null) }
}

type Param = { cle: string; defaut: number | null; valeur: number | null; unite: string; libelle: string }
const commun = (data: { communs: Param[] }, cle: string) => data.communs.find(p => p.cle === cle)!
const duTest = (data: { tests: { id: string; parametres: Param[] }[] }, id: string, cle: string) =>
  data.tests.find(t => t.id === id)!.parametres.find(p => p.cle === cle)!

test('au démarrage, les valeurs par défaut de la section 7 sont copiées en base', () => {
  const n = (db.prepare('SELECT COUNT(*) AS n FROM parametres_tests').get() as { n: number }).n
  assert.ok(n >= 8 + 7, String(n))
  const p = lireParametres()
  assert.equal(p.communs.lissage_rendement_s, 120)
  assert.equal(p.communs.allure_max_s_km, 600)
  assert.deepEqual(p.tests.T4, { marge_pct: 3, duree_min_depassement_min: 5 })
})

test('GET liste les paramètres communs puis ceux de chaque test, avec unité, valeur et défaut', async () => {
  const { status, json } = await call('GET', '/api/parametres-tests')
  assert.equal(status, 200)
  assert.deepEqual(json.data.communs.map((p: Param) => p.cle), [
    'allure_max_s_km', 'lissage_signal_s', 'lissage_altitude_s', 'fenetre_pente_s', 'plafond_z2_min',
    'lissage_rendement_s', 'echantillonnage_pente', 'echantillonnage_detail',
  ])
  assert.equal(json.data.methode_pente, 'theil_sen')
  const smooth = commun(json.data, 'lissage_signal_s')
  assert.equal(smooth.valeur, 30)
  assert.equal(smooth.defaut, 30)
  assert.equal(smooth.unite, 's')
  assert.deepEqual(json.data.tests.map((t: { id: string }) => t.id), ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9', 'T10', 'T11', 'T12', 'T13'])
  const t5 = json.data.tests.find((t: { id: string }) => t.id === 'T5')
  assert.equal(t5.implemente, false)
  assert.deepEqual(t5.parametres, [])
})

test('PUT modifie une valeur ; le défaut reste visible', async () => {
  assert.equal((await call('PUT', '/api/parametres-tests/commun/lissage_rendement_s', { valeur: 300 })).status, 200)
  const { json } = await call('GET', '/api/parametres-tests')
  assert.equal(commun(json.data, 'lissage_rendement_s').valeur, 300)
  assert.equal(commun(json.data, 'lissage_rendement_s').defaut, 120)
  assert.equal(lireParametres().communs.lissage_rendement_s, 300)
})

test('POST …/defaut remet la valeur par défaut', async () => {
  await call('PUT', '/api/parametres-tests/T4/marge_pct', { valeur: 5 })
  const { status } = await call('POST', '/api/parametres-tests/T4/marge_pct/defaut')
  assert.equal(status, 200)
  assert.equal(duTest((await call('GET', '/api/parametres-tests')).json.data, 'T4', 'marge_pct').valeur, 3)
})

test('validation : nombre, bornes, entier, null seulement pour une valeur « à fixer par séance »', async () => {
  for (const [path, valeur] of [
    ['commun/lissage_signal_s', 'trente'],
    ['commun/lissage_signal_s', -5],
    ['commun/echantillonnage_pente', 999.5],
    ['commun/lissage_signal_s', null],
    ['T1/delta_max_pct', 400],
  ] as const) {
    assert.equal((await call('PUT', `/api/parametres-tests/${path}`, { valeur })).status, 400, `${path} = ${valeur}`)
  }
  assert.equal((await call('PUT', '/api/parametres-tests/T3/limite_derive_pct_h', { valeur: null })).status, 200)
  assert.equal((await call('PUT', '/api/parametres-tests/T3/limite_derive_pct_h', { valeur: 4 })).status, 200)
})

test('paramètre ou test inconnu → 404', async () => {
  assert.equal((await call('PUT', '/api/parametres-tests/T5/x', { valeur: 1 })).status, 404)
  assert.equal((await call('PUT', '/api/parametres-tests/commun/inconnu', { valeur: 1 })).status, 404)
  assert.equal((await call('POST', '/api/parametres-tests/T99/fc_max/defaut')).status, 404)
})

test('une nouvelle initialisation ne remplace pas les valeurs modifiées', () => {
  db.prepare("UPDATE parametres_tests SET valeur = 45 WHERE groupe = 'commun' AND cle = 'lissage_altitude_s'").run()
  initialiserParametres(db)
  assert.equal(lireParametres().communs.lissage_altitude_s, 45)
})
