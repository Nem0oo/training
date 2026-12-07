// Tests HTTP des routes séances, sur une vraie base SQLite temporaire et un
// faux garmin-gateway local. better-sqlite3 étant un module natif, ils
// tournent dans le conteneur node:20 (voir README section Tests).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { createServer, type Server } from 'http'
import type { AddressInfo } from 'net'

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'training-test-'))
const KEY = 'test-internal-key'

// Faux garmin-gateway : sert la réponse de référence du gateway, ou une erreur.
const SERIES = readFileSync(new URL('../garmin/fixtures/gateway-series-real.json', import.meta.url), 'utf8')
const gateway = { status: 200, paths: [] as string[] }
const gatewayServer = createServer((req, res) => {
  gateway.paths.push(req.url!)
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
})
after(() => { server.close(); gatewayServer.close() })

async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Internal-Key': KEY },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  })
  const json = res.status === 204 ? null : await res.json().catch(() => null)
  return { status: res.status, json }
}

async function createSeance(fields: Record<string, unknown> = {}) {
  const { status, json } = await call('POST', '/api/seances', { nom: 'S', date: '2026-10-01', type: 'endurance', ...fields })
  assert.equal(status, 201)
  return json.data.id as string
}

function clearAll() { db.prepare('DELETE FROM seances').run(); gateway.paths.length = 0 }

// --- Point 5 : validation, plus de crash sur contrainte SQLite ------------

test('PUT avec un etat invalide renvoie 400 (au lieu de faire tomber le process)', async () => {
  const id = await createSeance()
  const { status } = await call('PUT', `/api/seances/${id}`, { etat: 'done' })
  assert.equal(status, 400)
})

test('PUT avec un type invalide renvoie 400', async () => {
  const id = await createSeance()
  const { status } = await call('PUT', `/api/seances/${id}`, { type: 'x' })
  assert.equal(status, 400)
})

test('POST avec un etat invalide renvoie 400', async () => {
  const { status } = await call('POST', '/api/seances', { nom: 'S', date: '2026-10-01', type: 'endurance', etat: 'done' })
  assert.equal(status, 400)
})

test('POST et PUT avec une date hors format YYYY-MM-DD renvoient 400', async () => {
  assert.equal((await call('POST', '/api/seances', { nom: 'S', date: '29/10/2026', type: 'endurance' })).status, 400)
  const id = await createSeance()
  assert.equal((await call('PUT', `/api/seances/${id}`, { date: '2026-13-45' })).status, 400)
})

test('une erreur inattendue dans une route async renvoie 500 et le serveur reste debout', async () => {
  // Lier un objet à un paramètre SQLite fait lever better-sqlite3.
  const { status } = await call('POST', '/api/seances', { nom: { x: 1 }, date: '2026-10-01', type: 'endurance' })
  assert.equal(status, 500)
  assert.equal((await call('GET', '/api/seances')).status, 200)
})

// --- Point 6 : ordre de la liste -------------------------------------------

test('GET /api/seances?order=desc renvoie les séances les plus récentes en premier', async () => {
  clearAll()
  for (const date of ['2026-01-01', '2026-06-01', '2026-10-01']) await createSeance({ date })
  const { json } = await call('GET', '/api/seances?order=desc&limit=2')
  assert.deepEqual(json.data.map((s: { date: string }) => s.date), ['2026-10-01', '2026-06-01'])
})

test('GET /api/seances reste trié par date croissante par défaut', async () => {
  clearAll()
  for (const date of ['2026-06-01', '2026-01-01']) await createSeance({ date })
  const { json } = await call('GET', '/api/seances')
  assert.deepEqual(json.data.map((s: { date: string }) => s.date), ['2026-01-01', '2026-06-01'])
})

test('GET /api/seances avec un order invalide renvoie 400', async () => {
  assert.equal((await call('GET', '/api/seances?order=sideways')).status, 400)
})

// --- Ancien moteur de scoring retiré ---------------------------------------

test('les routes du radar et des zones de puissance n\'existent plus', async () => {
  const id = await createSeance()
  for (const path of ['/api/radar-cumule', '/api/power-zones', `/api/seances/${id}/radar`]) {
    assert.equal((await call('GET', path)).status, 404, path)
  }
})

test("une séance n'expose plus de sortie de l'ancien moteur ni de volume prévu", async () => {
  const id = await createSeance({ blocs_prescrits: [{ zone_cible: 'Z1', duree_min: 60 }] })
  const { json } = await call('GET', `/api/seances/${id}`)
  for (const champ of ['effet_reel_brut', 'conformite', 'distance_prevue_km']) {
    assert.ok(!(champ in json.data), champ)
  }
})

// --- Liaison d'une activité Garmin -----------------------------------------

test("lier une activité Garmin enregistre sa distance réalisée, même avec condition_signalee", async () => {
  clearAll()
  gateway.status = 200
  const id = await createSeance({ condition_signalee: true })
  const { json } = await call('PUT', `/api/seances/${id}`, { garmin_activity_id: '21234567890' })
  assert.equal(json.scoring_error, undefined)
  assert.equal(json.data.distance_realisee_km, 0.17)
  assert.deepEqual(gateway.paths, ['/api/v1/activities/21234567890/series'])
})

test("un échec du gateway est renvoyé dans scoring_error, la séance reste écrite", async () => {
  clearAll()
  gateway.status = 404
  const id = await createSeance()
  const { status, json } = await call('PUT', `/api/seances/${id}`, { garmin_activity_id: '999', nom: 'Renommée' })
  assert.equal(status, 200)
  assert.match(json.scoring_error, /HTTP 404/)
  assert.equal(json.data.nom, 'Renommée')
  assert.equal(json.data.distance_realisee_km, null)
})

test('vider garmin_activity_id efface la distance réalisée', async () => {
  clearAll()
  const id = await createSeance({ date: '2026-10-01' })
  db.prepare("UPDATE seances SET garmin_activity_id = 'g1', distance_realisee_km = 10 WHERE id = ?").run(id)
  const { json } = await call('PUT', `/api/seances/${id}`, { garmin_activity_id: null })
  assert.equal(json.data.distance_realisee_km, null)
})

// --- Phases et durée calculées à partir des blocs prescrits --------------

const BLOCS = [
  { role: 'echauffement', etapes: [{ duree_min: 15 }, { repetitions: 3, etapes: [{ duree_min: 0.5, libelle: 'rapide' }, { duree_min: 0.5, libelle: 'lent' }] }] },
  { role: 'bloc', duree_min: 20, zone_cible: 'Z3' },
]
const PHASES_BLOCS = ['echauffement', 'echauffement', 'echauffement', 'echauffement', 'echauffement', 'echauffement', 'echauffement', 'bloc']

async function lire(id: string) { return (await call('GET', `/api/seances/${id}`)).json.data }

test('création : phases et durée calculées depuis les blocs', async () => {
  clearAll()
  const s = await lire(await createSeance({ blocs_prescrits: BLOCS }))
  assert.deepEqual(s.blocs_prescrits, BLOCS)
  assert.deepEqual(s.phases_prescrites, PHASES_BLOCS)
  assert.equal(s.duree_prescrite_min, 38)
})

test('création : phases et durée données explicitement l’emportent sur le calcul', async () => {
  clearAll()
  const s = await lire(await createSeance({ blocs_prescrits: BLOCS, phases_prescrites: ['echauffement', 'bloc'], duree_prescrite_min: 40 }))
  assert.deepEqual(s.phases_prescrites, ['echauffement', 'bloc'])
  assert.equal(s.duree_prescrite_min, 40)
})

test('anciens blocs sans rôle : aucune phase calculée', async () => {
  clearAll()
  const s = await lire(await createSeance({ blocs_prescrits: [{ zone_cible: 'Z1', duree_min: 30 }] }))
  assert.equal(s.phases_prescrites, null)
  assert.equal(s.duree_prescrite_min, 30)
})

test('modification : phases saisies à la main conservées tant que les blocs ne changent pas', async () => {
  clearAll()
  const id = await createSeance({ blocs_prescrits: BLOCS })
  await call('PUT', `/api/seances/${id}`, { phases_prescrites: ['echauffement', 'bloc'] })
  // Le formulaire renvoie les mêmes blocs sans toucher aux phases.
  await call('PUT', `/api/seances/${id}`, { nom: 'Renommée', blocs_prescrits: BLOCS })
  assert.deepEqual((await lire(id)).phases_prescrites, ['echauffement', 'bloc'])
})

test('modification des blocs : phases et durée recalculées, sauf si fournies dans la même requête', async () => {
  clearAll()
  const id = await createSeance({ blocs_prescrits: BLOCS })
  await call('PUT', `/api/seances/${id}`, { phases_prescrites: ['echauffement', 'bloc'], duree_prescrite_min: 99 })
  await call('PUT', `/api/seances/${id}`, { blocs_prescrits: [{ role: 'ef', duree_min: 45 }] })
  let s = await lire(id)
  assert.deepEqual(s.phases_prescrites, ['ef'])
  assert.equal(s.duree_prescrite_min, 45)
  await call('PUT', `/api/seances/${id}`, { blocs_prescrits: BLOCS, phases_prescrites: ['ef'] })
  s = await lire(id)
  assert.deepEqual(s.phases_prescrites, ['ef'])
  assert.equal(s.duree_prescrite_min, 38)
})

test('blocs invalides : 400 avec la raison', async () => {
  const { status, json } = await call('POST', '/api/seances', { nom: 'S', date: '2026-10-01', type: 'endurance', blocs_prescrits: [{ role: 'sprint', duree_min: 5 }] })
  assert.equal(status, 400)
  assert.match(json.error, /role invalide/)
})

test('modification sans changer les blocs : phases et durée vides remplies depuis les blocs', async () => {
  clearAll()
  const id = await createSeance({ nom: 'Ancienne' })
  // Blocs enregistrés avant le calcul automatique : durée et phases vides en base.
  db.prepare('UPDATE seances SET blocs_prescrits = ? WHERE id = ?').run(JSON.stringify(BLOCS), id)
  await call('PUT', `/api/seances/${id}`, { nom: 'Ancienne', blocs_prescrits: BLOCS })
  const s = await lire(id)
  assert.equal(s.duree_prescrite_min, 38)
  assert.deepEqual(s.phases_prescrites, PHASES_BLOCS)
})
