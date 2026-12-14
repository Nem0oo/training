// Tests HTTP des valeurs du coach sur la séance, du calcul des tests au lien
// Garmin, du recalcul et de la lecture des résultats.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { createServer, type Server } from 'http'
import type { AddressInfo } from 'net'

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'training-resultats-'))
const KEY = 'test-internal-key'

// Activité de référence de la passerelle : 63 s, tour d'échauffement puis tour actif.
const SERIES = readFileSync(new URL('../garmin/fixtures/gateway-series-real.json', import.meta.url), 'utf8')
const gateway = { status: 200 }
const gatewayServer = createServer((_req, res) => {
  res.statusCode = gateway.status
  res.setHeader('Content-Type', 'application/json')
  res.end(gateway.status === 200 ? SERIES : JSON.stringify({ error: 'Activity not found' }))
}).listen(0)
await new Promise(r => gatewayServer.once('listening', r))
process.env.GARMIN_BASE_URL = `http://127.0.0.1:${(gatewayServer.address() as AddressInfo).port}`
process.env.GARMIN_API_KEY = 'rest-key'

const { createApp } = await import('../app.js')
const { default: db } = await import('../db.js')

let server: Server
let base: string
before(async () => {
  server = createApp({ apiPassword: 'pw', jwtSecret: 'secret', internalApiKey: KEY }).listen(0)
  await new Promise(r => server.once('listening', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  db.prepare(`INSERT INTO fc_zones (id, nom, fc_min, fc_max, ordre, created_at, updated_at)
              VALUES ('z2', 'Zone 2 - Endurance', 147, 163, 1, 'x', 'x')`).run()
})
after(() => { server.close(); gatewayServer.close() })

async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Internal-Key': KEY },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  })
  return { status: res.status, json: res.status === 204 ? null : await res.json().catch(() => null) }
}

const COACH = {
  duree_prescrite_min: 1.05,
  nutrition_prevue_g_h: 60,
  phases_prescrites: ['echauffement', 'ef'],
  parametres_coach: { T1: { delta_min_pct: 90 }, T3: { limite_derive_pct_h: 5 } },
}

async function seanceLiee(fields: Record<string, unknown> = {}) {
  const { status, json } = await call('POST', '/api/seances', {
    nom: 'EF', date: '2026-11-02', type: 'endurance', ...COACH, garmin_activity_id: '9001', ...fields,
  })
  assert.equal(status, 201)
  assert.equal(json.scoring_error, undefined)
  return json.data.id as string
}

test('la séance accepte et renvoie les valeurs du coach et la nutrition', async () => {
  const { json } = await call('POST', '/api/seances', { nom: 'SL', date: '2026-11-01', type: 'endurance', ...COACH, nutrition_respectee: false, nutrition_realisee_g_h: 45 })
  assert.equal(json.data.duree_prescrite_min, 1.05)
  assert.deepEqual(json.data.phases_prescrites, ['echauffement', 'ef'])
  assert.deepEqual(json.data.parametres_coach, COACH.parametres_coach)
  assert.equal(json.data.nutrition_respectee, false)
  assert.equal(json.data.nutrition_realisee_g_h, 45)
  const put = await call('PUT', `/api/seances/${json.data.id}`, { nutrition_respectee: true, phases_prescrites: null })
  assert.equal(put.json.data.nutrition_respectee, true)
  assert.equal(put.json.data.phases_prescrites, null)
  const vide = await call('POST', '/api/seances', { nom: 'X', date: '2026-11-01', type: 'autre' })
  assert.equal(vide.json.data.nutrition_respectee, null)
  assert.equal(vide.json.data.parametres_coach, null)
})

test('valeurs du coach invalides → 400', async () => {
  for (const champs of [
    { phases_prescrites: ['ef', 'sprint'] },
    { phases_prescrites: 'ef' },
    { parametres_coach: { T99: { x: 1 } } },
    { parametres_coach: { T13: { x: 1 } } },
    { parametres_coach: { T3: { duree_min_utile_min: 10 } } },
    { parametres_coach: { T2: { fc_max: 900 } } },
    { parametres_coach: { T2: 160 } },
    { nutrition_respectee: 'oui' },
    { duree_prescrite_min: -3 },
    { nutrition_prevue_g_h: 'beaucoup' },
  ]) {
    const { status } = await call('POST', '/api/seances', { nom: 'S', date: '2026-11-01', type: 'endurance', ...champs })
    assert.equal(status, 400, JSON.stringify(champs))
  }
})

test('lier une activité calcule les tests du gabarit, même avec environnement défavorable', async () => {
  const id = await seanceLiee({ condition_signalee: true })
  const { status, json } = await call('GET', `/api/seances/${id}/resultats`)
  assert.equal(status, 200)
  const c = json.data.courant
  assert.ok(c, 'calcul courant')
  assert.equal(json.data.en_attente, null)
  assert.equal(c.garmin_activity_id, '9001')
  assert.ok(c.calcule_le)
  assert.deepEqual(c.resultats.map((r: { test_id: string }) => r.test_id), ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T3', 'T10', 'T11'])
  assert.ok(c.resultats.every((r: { phase_index: number | null }) => r.phase_index === null))
  const t1 = c.resultats[0]
  assert.equal(t1.nom, 'Durée')
  assert.equal(t1.statut, 'evalue')
  assert.ok(Math.abs(t1.mesures.principal.valeur - 100) < 1e-9)
  assert.deepEqual(t1.parametres.test, { delta_min_pct: 90, delta_max_pct: 105 })
  assert.equal(t1.parametres.fc_entree_z2, 147)
  assert.match(c.resultats[1].raison, /blocs prescrits/)
  assert.ok(c.detail.t.length > 0)
  assert.equal(c.contexte.distance_km, 0.17)
})

test('T2 lit les zones de FC de la table fc_zones', async () => {
  const t2 = async (zone: string) => {
    const id = await seanceLiee({ blocs_prescrits: [{ role: 'echauffement', duree_min: 0.5 }, { role: 'ef', duree_min: 0.55, zone_cible: zone }] })
    const c = (await call('GET', `/api/seances/${id}/resultats`)).json.data.courant
    return c.resultats.find((r: { test_id: string }) => r.test_id === 'T2')
  }
  assert.match((await t2('Z5')).raison, /zone Z5 absente/)
  assert.doesNotMatch((await t2('Z2')).raison ?? '', /absente/)
})

test('un changement de paramètre ne modifie pas le résultat existant ; le recalcul attend la validation', async () => {
  const id = await seanceLiee()
  const avant = (await call('GET', `/api/seances/${id}/resultats`)).json.data.courant
  assert.equal((await call('PUT', '/api/parametres-tests/T1/delta_max_pct', { valeur: 101 })).status, 200)
  assert.deepEqual((await call('GET', `/api/seances/${id}/resultats`)).json.data.courant, avant)

  const r = await call('POST', `/api/seances/${id}/recalcul`)
  assert.equal(r.status, 200)
  const vue = r.json.data
  assert.deepEqual(vue.courant, avant)
  assert.ok(vue.en_attente)
  assert.equal(vue.en_attente.resultats[0].parametres.test.delta_max_pct, 101)
  assert.equal(avant.resultats[0].parametres.test.delta_max_pct, 105)

  const v = await call('POST', `/api/calculs/${vue.en_attente.id}/valider`)
  assert.equal(v.status, 200)
  assert.equal(v.json.data.courant.id, vue.en_attente.id)
  assert.equal(v.json.data.en_attente, null)
  const n = (db.prepare('SELECT COUNT(*) AS n FROM calculs WHERE seance_id = ?').get(id) as { n: number }).n
  assert.equal(n, 2, "l'ancien calcul est conservé")
  await call('POST', '/api/parametres-tests/T1/delta_max_pct/defaut')
})

test('recalcul sans activité liée → 400 ; échec de la passerelle → 502 sans rien enregistrer', async () => {
  const { json } = await call('POST', '/api/seances', { nom: 'S', date: '2026-11-01', type: 'endurance' })
  assert.equal((await call('POST', `/api/seances/${json.data.id}/recalcul`)).status, 400)
  const id = await seanceLiee()
  gateway.status = 404
  try {
    const r = await call('POST', `/api/seances/${id}/recalcul`)
    assert.equal(r.status, 502)
    assert.match(r.json.error, /404/)
  } finally { gateway.status = 200 }
  assert.equal((await call('GET', `/api/seances/${id}/resultats`)).json.data.en_attente, null)
  assert.equal((await call('POST', '/api/calculs/inconnu/valider')).status, 404)
})

test("recalcul de l'historique : chaque séance liée reçoit un calcul en attente, puis validation de tout", async () => {
  db.prepare('DELETE FROM seances').run()
  const a = await seanceLiee()
  const b = await seanceLiee({ date: '2026-11-03' })
  await call('POST', '/api/seances', { nom: 'sans', date: '2026-11-04', type: 'endurance' })
  const r = await call('POST', '/api/seances/recalcul')
  assert.equal(r.status, 200)
  assert.deepEqual(r.json.data, { traitees: 2, erreurs: [] })
  for (const id of [a, b]) assert.ok((await call('GET', `/api/seances/${id}/resultats`)).json.data.en_attente)
  const v = await call('POST', '/api/calculs/valider')
  assert.deepEqual(v.json.data, { validees: 2 })
  for (const id of [a, b]) assert.equal((await call('GET', `/api/seances/${id}/resultats`)).json.data.en_attente, null)
})

test('lecture pour le conseil de classe : par séance ou par période, sans les séries', async () => {
  db.prepare('DELETE FROM seances').run()
  const a = await seanceLiee({ date: '2026-11-10' })
  await seanceLiee({ date: '2026-11-20' })
  const p = await call('GET', '/api/resultats?from=2026-11-01&to=2026-11-15')
  assert.equal(p.status, 200)
  assert.equal(p.json.data.length, 1)
  const s = p.json.data[0]
  assert.equal(s.seance_id, a)
  assert.equal(s.date, '2026-11-10')
  assert.ok(s.calcule_le)
  assert.ok(s.contexte)
  assert.equal(s.detail, undefined)
  assert.ok(s.resultats[0].parametres)
  assert.equal((await call('GET', `/api/resultats?seance_id=${a}`)).json.data.length, 1)
})

test('supprimer la séance supprime ses calculs', async () => {
  const id = await seanceLiee()
  await call('DELETE', `/api/seances/${id}`)
  const n = (db.prepare('SELECT COUNT(*) AS n FROM calculs WHERE seance_id = ?').get(id) as { n: number }).n
  assert.equal(n, 0)
})

test('délier puis relier une autre activité : le calcul courant suit l’activité liée', async () => {
  const id = await seanceLiee()
  await call('PUT', `/api/seances/${id}`, { garmin_activity_id: null })
  assert.equal((await call('GET', `/api/seances/${id}/resultats`)).json.data.courant, null)
  await call('PUT', `/api/seances/${id}`, { garmin_activity_id: '9002' })
  assert.equal((await call('GET', `/api/seances/${id}/resultats`)).json.data.courant.garmin_activity_id, '9002')
})

test('blocs prescrits : la fourchette d\'allure est acceptée, renvoyée et validée', async () => {
  const blocs = [{ role: 'bloc', repetitions: 6, allure_min_s_km: 280, allure_max_s_km: 290, etapes: [{ duree_min: 0.5 }, { role: 'recuperation', duree_min: 0.5 }] }]
  const { status, json } = await call('POST', '/api/seances', { nom: '30/30', date: '2026-11-03', type: 'fractionne', blocs_prescrits: blocs })
  assert.equal(status, 201)
  assert.deepEqual(json.data.blocs_prescrits, blocs)
  const put = await call('PUT', `/api/seances/${json.data.id}`, { blocs_prescrits: [{ role: 'bloc', duree_min: 3, allure_min_s_km: 290 }] })
  assert.equal(put.status, 400)
  assert.match(put.json.error, /allure_min_s_km/)
})
