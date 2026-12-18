// Forme du jour (VFC, sommeil, FC au repos, Body Battery, stress), lue sur la
// passerelle et gardée en base par date. Une valeur lue après la fin de la
// journée (fuseau de l'athlète) est définitive et resservie telle quelle ;
// une valeur lue pendant la journée est relue à la demande suivante. Si la
// passerelle échoue, la dernière valeur gardée est renvoyée.
import db from '../db.js'
import { fetchGarminWellness, type GarminWellness } from '../garmin/client.js'
import { localDate } from './dates.js'

export type FormeDuJour = GarminWellness & { recupere_le: string }

export async function formeDuJour(date: string, now = new Date()): Promise<FormeDuJour> {
  const gardee = db.prepare('SELECT donnees, recupere_le FROM forme_jour WHERE date = ?').get(date) as
    { donnees: string; recupere_le: string } | undefined
  const lue = (g: { donnees: string; recupere_le: string }): FormeDuJour => ({ ...JSON.parse(g.donnees), recupere_le: g.recupere_le })
  if (gardee && localDate(new Date(gardee.recupere_le)) > date) return lue(gardee)
  let forme: GarminWellness
  try {
    forme = await fetchGarminWellness(date)
  } catch (err) {
    if (gardee) return lue(gardee)
    throw err
  }
  const recupere_le = now.toISOString()
  db.prepare(`INSERT INTO forme_jour (date, donnees, recupere_le) VALUES (?, ?, ?)
              ON CONFLICT(date) DO UPDATE SET donnees = excluded.donnees, recupere_le = excluded.recupere_le`)
    .run(date, JSON.stringify(forme), recupere_le)
  return { ...forme, recupere_le }
}
