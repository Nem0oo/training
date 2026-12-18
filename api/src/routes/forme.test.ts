// Tests HTTP de la forme du jour d'une séance (VFC, sommeil, FC au repos,
// Body Battery, stress), lue sur la passerelle et gardée en base par date.
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { createServer, type Server } from 'http'
import type { AddressInfo } from 'net'

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'training-forme-'))
process.env.TZ = 'Pacific/Noumea'
const KEY = 'test-internal-key'

const WELLNESS = {
  date: '2026-12-13',
  hrv: { last_night_avg_ms: 56, weekly_avg_ms: 56, status: 'BALANCED', balanced_low_ms: 53, balanced_upper_ms: 83 },
  resting_hr: { bpm: 48, last_7_days_avg_bpm: 50 },
  body_battery: { at_wake: 61, highest: 61, lowest: 5, activities: [{ activity_id: '25378304428', impact: -18 }] },
  stress: { average: 40 },
  sleep: { score: 81, duration_s: 20580, deep_s: 5220, light_s: 11400, rem_s: 3960, awake_s: 0 },
}
const gateway = { status: 200, body: WELLNESS as unknown, urls: [] as string[] }
const gatewayServer = createServer((req, res) => {
  gateway.urls.push(req.url ?? '')
  res.statusCode = gateway.status
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(gateway.status === 200 ? gateway.body : { error: 'Garmin API rate limit reached, retry later' }))
}).listen(0)
await new Promise(r => gatewayServer.once('listening', r))
process.env.GARMIN_BASE_URL = `http://127.0.0.1:${(gatewayServer.address() as AddressInfo).port}`
process.env.GARMIN_API_KEY = 'rest-key'

const { createApp } = await import('../app.js')
const { default: db } = await import('../db.js')
const { formeDuJour } = await import('../lib/forme.js')

let server: Server
let base: string
before(async () => {
  server = createApp({ apiPassword: 'pw', jwtSecret: 'secret', internalApiKey: KEY }).listen(0)
  await new Promise(r => server.once('listening', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  db.prepare(`INSERT INTO seances (id, nom, date, type, etat, garmin_activity_id, created_at, updated_at)
              VALUES ('s1', 'Reprise', '2026-12-13', 'endurance', 'terminee', '25378304428', 'x', 'x')`).run()
})
after(() => { server.close(); gatewayServer.close() })
beforeEach(() => {
  db.prepare('DELETE FROM forme_jour').run()
  gateway.status = 200
  gateway.body = WELLNESS
  gateway.urls = []
})

async function call(path: string) {
  const res = await fetch(`${base}${path}`, { headers: { 'X-Internal-Key': KEY }, signal: AbortSignal.timeout(5000) })
  return { status: res.status, json: await res.json().catch(() => null) }
}

test('renvoie la forme du jour de la séance, lue sur la passerelle', async () => {
  const { status, json } = await call('/api/seances/s1/forme')
  assert.equal(status, 200)
  assert.deepEqual(gateway.urls, ['/api/v1/wellness?date=2026-12-13'])
  const { recupere_le, ...forme } = json.data
  assert.deepEqual(forme, WELLNESS)
  assert.equal(typeof recupere_le, 'string')
})

test('séance inconnue → 404 sans appel à la passerelle', async () => {
  const { status } = await call('/api/seances/inconnue/forme')
  assert.equal(status, 404)
  assert.deepEqual(gateway.urls, [])
})

test('passerelle en erreur sans valeur gardée → 502', async () => {
  gateway.status = 502
  const { status, json } = await call('/api/seances/s1/forme')
  assert.equal(status, 502)
  assert.match(json.error, /rate limit/)
})

test('journée terminée lors de la lecture : valeurs gardées, plus d\'appel ensuite', async () => {
  // 14/12 10:00 à Nouméa : la journée du 13 est finie.
  const apres = new Date('2026-12-13T23:00:00Z')
  await formeDuJour('2026-12-13', apres)
  gateway.body = { ...WELLNESS, stress: { average: 99 } }
  gateway.urls = []
  const f = await formeDuJour('2026-12-13', new Date('2026-12-20T00:00:00Z'))
  assert.deepEqual(gateway.urls, [])
  assert.deepEqual(f.stress, { average: 40 })
})

test('lue pendant la journée : relue tant que la journée n\'est pas finie', async () => {
  // 13/12 20:00 à Nouméa : le stress et le Body Battery peuvent encore changer.
  await formeDuJour('2026-12-13', new Date('2026-12-13T09:00:00Z'))
  gateway.body = { ...WELLNESS, stress: { average: 42 } }
  const f = await formeDuJour('2026-12-13', new Date('2026-12-13T23:00:00Z'))
  assert.equal(gateway.urls.length, 2)
  assert.deepEqual(f.stress, { average: 42 })
})

test('passerelle en erreur : renvoie la dernière valeur gardée', async () => {
  await formeDuJour('2026-12-13', new Date('2026-12-13T09:00:00Z'))
  gateway.status = 502
  const f = await formeDuJour('2026-12-13', new Date('2026-12-13T10:00:00Z'))
  assert.deepEqual(f.hrv, WELLNESS.hrv)
})
