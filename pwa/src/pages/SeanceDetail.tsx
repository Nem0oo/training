import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { api } from '../lib/api'
import type { ActiviteGarmin, DonneesSeance, RolePhase, Seance } from '../types'
import { LIBELLES_ROLE, texteEtape } from '../lib/blocs'
import { TypeBadge } from '../components/TypeBadge'
import { EtatBadge } from '../components/EtatBadge'
import { SeanceForm } from '../components/SeanceForm'
import { SeanceAnalyse } from '../components/SeanceAnalyse'

// « Échauffement ×7 → Bloc → Retour au calme » : phases consécutives de même rôle regroupées.
function phasesRegroupees(phases: RolePhase[]): string {
  const groupes: { role: RolePhase; n: number }[] = []
  for (const r of phases) {
    const dernier = groupes[groupes.length - 1]
    if (dernier?.role === r) dernier.n++
    else groupes.push({ role: r, n: 1 })
  }
  return groupes.map(g => LIBELLES_ROLE[g.role] + (g.n > 1 ? ` ×${g.n}` : '')).join(' → ')
}

// Saisie de la nutrition après la séance : case « respecté » ; sinon les g/h
// réellement pris (par défaut le prévu). Utilisée par le test T6 au prochain calcul.
function Nutrition({ seance, onChange }: { seance: Seance; onChange: (s: Seance) => void }) {
  const [realise, setRealise] = useState(String(seance.nutrition_realisee_g_h ?? seance.nutrition_prevue_g_h ?? ''))
  const [erreur, setErreur] = useState<string | null>(null)
  async function enregistrer(champs: Partial<Seance>) {
    try { onChange(await api.seances.update(seance.id, champs)); setErreur(null) } catch (e) { setErreur((e as Error).message) }
  }
  return (
    <div className="bg-slate-800 rounded-xl p-4 space-y-2">
      <span className="text-xs font-medium text-orange-400 uppercase tracking-wide">Nutrition</span>
      <p className="text-sm text-slate-300">Prévue : {seance.nutrition_prevue_g_h} g/h</p>
      <label className="flex items-center gap-2 text-sm text-slate-200">
        <input
          type="checkbox"
          checked={seance.nutrition_respectee === true}
          onChange={e => enregistrer({ nutrition_respectee: e.target.checked })}
          className="accent-orange-500 w-4 h-4"
        />
        Respectée
      </label>
      {seance.nutrition_respectee !== true && (
        <div className="flex items-center gap-2">
          <span className="text-sm text-slate-400">Réalisée</span>
          <input
            className="w-20 bg-slate-700 border border-slate-600 rounded-lg px-2 py-1.5 text-slate-100 text-sm text-right focus:outline-none focus:border-orange-500"
            inputMode="decimal"
            value={realise}
            onChange={e => setRealise(e.target.value)}
          />
          <span className="text-sm text-slate-400">g/h</span>
          <button
            onClick={() => {
              const v = Number(realise.replace(',', '.'))
              if (realise.trim() === '' || !Number.isFinite(v)) { setErreur('Nombre attendu'); return }
              enregistrer({ nutrition_respectee: false, nutrition_realisee_g_h: v })
            }}
            className="text-xs px-3 py-1.5 rounded-lg bg-orange-500 text-white"
          >
            Enregistrer
          </button>
        </div>
      )}
      {seance.nutrition_respectee === false && <p className="text-xs text-slate-500">Saisi : {seance.nutrition_realisee_g_h} g/h</p>}
      {erreur && <p className="text-xs text-red-400">{erreur}</p>}
      <p className="text-xs text-slate-500">Pris en compte par le test Nutrition au prochain recalcul.</p>
    </div>
  )
}

export function SeanceDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const [seance, setSeance] = useState<Seance | null>(null)
  const [editing, setEditing] = useState(false)
  const [loading, setLoading] = useState(true)
  const [editingComment, setEditingComment] = useState(false)
  const [commentDraft, setCommentDraft] = useState('')
  const [savingComment, setSavingComment] = useState(false)
  const [choix, setChoix] = useState<ActiviteGarmin[] | null>(null)
  const [messageLien, setMessageLien] = useState<string | null>(null)

  useEffect(() => {
    if (!id) return
    api.seances.get(id).then(s => { setSeance(s); setLoading(false) }).catch(() => navigate('/planning'))
  }, [id])

  async function handleUpdate(data: DonneesSeance) {
    const updated = await api.seances.update(id!, data)
    setSeance(updated)
    setEditing(false)
  }

  async function markTerminee() {
    const updated = await api.seances.update(id!, { etat: 'terminee' })
    setSeance(updated)
    if (!updated.garmin_activity_id) await chercherActivite()
  }

  // Activités Garmin du jour non liées à une autre séance : une seule → liée
  // directement (ce qui lance le calcul) ; plusieurs → choix ; aucune → message.
  async function chercherActivite() {
    setChoix(null)
    setMessageLien('Recherche de l’activité Garmin du jour…')
    try {
      const libres = (await api.seances.activitesGarmin(id!)).filter(a => !a.seance_liee)
      if (libres.length === 0) { setMessageLien('Aucune activité Garmin trouvée ce jour.'); return }
      if (libres.length === 1) { await lier(libres[0].activity_id); return }
      setChoix(libres)
      setMessageLien(null)
    } catch (e) {
      setMessageLien(`Activités Garmin indisponibles : ${(e as Error).message}`)
    }
  }

  async function lier(activityId: string) {
    setChoix(null)
    setMessageLien('Liaison de l’activité et calcul…')
    try {
      setSeance(await api.seances.update(id!, { garmin_activity_id: activityId }))
      setMessageLien(null)
    } catch (e) {
      setMessageLien(`Liaison impossible : ${(e as Error).message}`)
    }
  }

  async function handleDelete() {
    if (!confirm('Supprimer cette séance ?')) return
    await api.seances.delete(id!)
    navigate('/planning', { replace: true })
  }

  function startEditingComment() {
    setCommentDraft(seance?.commentaire_coach ?? '')
    setEditingComment(true)
  }

  async function saveComment() {
    setSavingComment(true)
    try {
      const updated = await api.seances.update(id!, { commentaire_coach: commentDraft })
      setSeance(updated)
      setEditingComment(false)
    } finally {
      setSavingComment(false)
    }
  }

  if (loading) return <div className="min-h-screen bg-slate-950 flex items-center justify-center text-slate-400">Chargement…</div>
  if (!seance) return null

  return (
    <div className="min-h-screen bg-slate-950 pb-20">
      <header className="sticky top-0 bg-slate-900 border-b border-slate-700 px-4 py-3 z-10">
        <div className="flex items-center justify-between max-w-lg mx-auto">
          <button onClick={() => navigate(-1)} className="p-2 text-slate-400 hover:text-white">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <h1 className="text-base font-semibold text-slate-100 truncate flex-1 mx-2">{seance.nom}</h1>
          <button onClick={() => setEditing(e => !e)} className="text-xs text-orange-400 font-medium px-2 py-1 rounded hover:bg-slate-800">
            {editing ? 'Annuler' : 'Modifier'}
          </button>
        </div>
      </header>

      <div className="max-w-lg mx-auto px-4 py-4 space-y-4">
        {editing ? (
          <SeanceForm
            initial={seance}
            onSubmit={handleUpdate}
            onCancel={() => setEditing(false)}
            submitLabel="Enregistrer"
          />
        ) : (
          <>
            <div className="bg-slate-800 rounded-xl p-4 space-y-3">
              <div className="flex items-center gap-2 flex-wrap">
                <TypeBadge type={seance.type} />
                <EtatBadge etat={seance.etat} />
                {seance.categorie !== 'autre' && (
                  <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-slate-700 text-slate-300">{seance.categorie}</span>
                )}
                {seance.condition_signalee && (
                  <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-amber-900/50 text-amber-400">
                    Environnement défavorable — peut être non représentative
                  </span>
                )}
              </div>
              <p className="text-slate-300 text-sm">
                {new Date(seance.date).toLocaleDateString('fr', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
              </p>
              {seance.contenu && (
                <p className="text-slate-300 text-sm whitespace-pre-wrap leading-relaxed">{seance.contenu}</p>
              )}
              {seance.blocs_prescrits && seance.blocs_prescrits.length > 0 && (
                <div className="pt-1">
                  <p className="text-xs font-medium text-slate-500 uppercase tracking-wide mb-1">Blocs prescrits</p>
                  <ul className="space-y-0.5">
                    {seance.blocs_prescrits.map((b, i) => (
                      <li key={i} className="text-sm text-slate-300">
                        {b.role && <span className="text-slate-400">{LIBELLES_ROLE[b.role]} : </span>}
                        {texteEtape({ ...b, role: undefined })}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {(seance.duree_prescrite_min != null || seance.phases_prescrites) && (
                <p className="text-sm text-slate-300">
                  {seance.duree_prescrite_min != null && <>Durée prescrite : {seance.duree_prescrite_min} min</>}
                  {seance.duree_prescrite_min != null && seance.phases_prescrites && ' · '}
                  {seance.phases_prescrites && <>Phases : {phasesRegroupees(seance.phases_prescrites)}</>}
                </p>
              )}
              {seance.distance_realisee_km !== null && (
                <p className="text-sm text-slate-300">Volume : {seance.distance_realisee_km.toFixed(1)} km réalisé</p>
              )}
              {seance.tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {seance.tags.map(t => (
                    <span key={t} className="text-xs bg-slate-700/60 text-slate-400 px-2 py-0.5 rounded-full">#{t}</span>
                  ))}
                </div>
              )}
              {seance.garmin_activity_id && (
                <p className="text-xs text-slate-500">
                  Activité Garmin : <span className="font-mono text-slate-400">{seance.garmin_activity_id}</span>
                </p>
              )}
            </div>

            <div className="bg-slate-800 rounded-xl p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-orange-400 uppercase tracking-wide">Commentaire coach</span>
                {!editingComment && (
                  <button
                    onClick={startEditingComment}
                    className="text-xs text-slate-400 hover:text-orange-400 px-2 py-1 rounded hover:bg-slate-700 transition-colors"
                  >
                    {seance.commentaire_coach ? 'Modifier' : 'Ajouter'}
                  </button>
                )}
              </div>

              {editingComment ? (
                <div className="space-y-2">
                  <textarea
                    className="w-full bg-slate-700 border border-slate-600 rounded-lg px-3 py-2 text-slate-100 text-sm focus:outline-none focus:border-orange-500 h-28 resize-none"
                    value={commentDraft}
                    onChange={e => setCommentDraft(e.target.value)}
                    placeholder="Observations, ressenti, points d'amélioration…"
                    autoFocus
                  />
                  <div className="flex gap-2">
                    <button
                      onClick={saveComment}
                      disabled={savingComment}
                      className="flex-1 bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white text-sm font-semibold py-2 rounded-lg transition-colors"
                    >
                      {savingComment ? 'Enregistrement…' : 'Enregistrer'}
                    </button>
                    <button
                      onClick={() => setEditingComment(false)}
                      className="flex-1 bg-slate-700 hover:bg-slate-600 text-slate-200 text-sm font-semibold py-2 rounded-lg transition-colors"
                    >
                      Annuler
                    </button>
                  </div>
                </div>
              ) : seance.commentaire_coach ? (
                <p className="text-slate-300 text-sm whitespace-pre-wrap leading-relaxed">{seance.commentaire_coach}</p>
              ) : (
                <p className="text-slate-500 text-sm italic">Aucun commentaire pour le moment.</p>
              )}
            </div>

            {seance.nutrition_prevue_g_h != null && (
              <Nutrition seance={seance} onChange={setSeance} />
            )}

            {!seance.garmin_activity_id && (seance.etat === 'terminee' || choix || messageLien) && (
              <div className="bg-slate-800 rounded-xl p-4 space-y-2">
                <span className="text-xs font-medium text-orange-400 uppercase tracking-wide">Activité Garmin</span>
                {messageLien && <p className="text-sm text-slate-300">{messageLien}</p>}
                {choix && (
                  <>
                    <p className="text-sm text-slate-300">Plusieurs activités ce jour : laquelle correspond à la séance ?</p>
                    {choix.map(a => (
                      <button
                        key={a.activity_id}
                        onClick={() => lier(a.activity_id)}
                        className="w-full text-left bg-slate-700 hover:bg-slate-600 rounded-lg px-3 py-2 text-sm text-slate-100"
                      >
                        <span className="font-medium">{a.start_time_local?.slice(11, 16) ?? '—'}</span>
                        {' · '}{a.name ?? a.type ?? 'Activité'}
                        {a.duration_s != null && <> · {Math.round(a.duration_s / 60)} min</>}
                        {a.distance_km != null && <> · {a.distance_km.toFixed(1)} km</>}
                      </button>
                    ))}
                  </>
                )}
                {!choix && (
                  <button onClick={chercherActivite} className="text-xs px-3 py-1.5 rounded-lg bg-orange-500 text-white">
                    Chercher l’activité du jour
                  </button>
                )}
              </div>
            )}

            <SeanceAnalyse seanceId={seance.id} garminActivityId={seance.garmin_activity_id} />

            {(seance.etat === 'planifiee' || seance.etat === 'en_cours') && (
              <button
                onClick={markTerminee}
                className="w-full bg-green-600 hover:bg-green-700 text-white font-semibold py-3 rounded-xl transition-colors"
              >
                Marquer comme terminée ✓
              </button>
            )}

            <button
              onClick={handleDelete}
              className="w-full bg-slate-800 hover:bg-red-900/40 text-red-400 font-medium py-2.5 rounded-xl transition-colors text-sm"
            >
              Supprimer la séance
            </button>
          </>
        )}
      </div>
    </div>
  )
}
