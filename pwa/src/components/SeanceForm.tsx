import { useState } from 'react'
import type { Seance, SeanceType, SeanceEtat, SeanceCategorie, NatureEffort, BlocPrescrit, RolePhase, DonneesSeance } from '../types'
import { EditeurBlocs, Fleche } from './EditeurBlocs'
import { dureeDepuisBlocs, phasesDepuisBlocs } from '../lib/blocs'

const TYPES: SeanceType[] = ['endurance', 'fractionne', 'cotes', 'recuperation', 'competition', 'autre']
const ETATS: SeanceEtat[] = ['planifiee', 'en_cours', 'terminee', 'annulee']
const CATEGORIES: SeanceCategorie[] = ['cardio', 'renforcement', 'competition', 'autre']
const NATURES_EFFORT: NatureEffort[] = ['non_applicable', 'continu', 'repetition_courte']
const ROLES: { value: RolePhase; label: string }[] = [
  { value: 'echauffement', label: 'Échauffement' },
  { value: 'ef', label: 'EF' },
  { value: 'bloc', label: 'Bloc' },
  { value: 'recuperation', label: 'Récupération' },
  { value: 'retour_calme', label: 'Retour au calme' },
]
const nombre = (s: string) => (s.trim() === '' ? null : Number(s.replace(',', '.')))
const echanger = <T,>(liste: T[], i: number, j: number): T[] => {
  const copie = [...liste]
  ;[copie[i], copie[j]] = [copie[j], copie[i]]
  return copie
}

interface Props {
  initial?: Partial<Seance>
  onSubmit: (data: DonneesSeance) => Promise<void>
  onCancel?: () => void
  submitLabel?: string
}

export function SeanceForm({ initial, onSubmit, onCancel, submitLabel = 'Enregistrer' }: Props) {
  const [nom,                setNom]                = useState(initial?.nom                ?? '')
  const [date,                setDate]                = useState(initial?.date              ?? new Date().toISOString().slice(0, 10))
  const [contenu,             setContenu]             = useState(initial?.contenu           ?? '')
  const [type,                setType]                = useState<SeanceType>(initial?.type  ?? 'endurance')
  const [etat,                setEtat]                = useState<SeanceEtat>(initial?.etat  ?? 'planifiee')
  const [categorie,           setCategorie]           = useState<SeanceCategorie>(initial?.categorie ?? 'autre')
  const [natureEffort,        setNatureEffort]        = useState<NatureEffort>(initial?.nature_effort ?? 'non_applicable')
  const [garminActivityId,    setGarminActivityId]    = useState(initial?.garmin_activity_id ?? '')
  const [conditionSignalee,   setConditionSignalee]   = useState(initial?.condition_signalee ?? false)
  const [blocsPrescrits,      setBlocsPrescrits]      = useState<BlocPrescrit[]>(initial?.blocs_prescrits ?? [])
  const [tagsInput,           setTagsInput]           = useState((initial?.tags ?? []).join(', '))
  const [dureePrescrite,      setDureePrescrite]      = useState(initial?.duree_prescrite_min == null ? '' : String(initial.duree_prescrite_min))
  const [nutritionPrevue,     setNutritionPrevue]     = useState(initial?.nutrition_prevue_g_h == null ? '' : String(initial.nutrition_prevue_g_h))
  const [phasesSaisies,       setPhasesSaisies]       = useState<RolePhase[]>(initial?.phases_prescrites ?? [])
  const [saving,              setSaving]              = useState(false)
  const [error,                setError]               = useState('')

  // Phases et durée calculées depuis les blocs (même règle que l'API). Elles
  // sont « à la main » si elles diffèrent du calcul à l'ouverture, ou dès
  // qu'on les modifie ; modifier les blocs les remet en calcul.
  const phasesCalculees = phasesDepuisBlocs(blocsPrescrits)
  const dureeCalculee = dureeDepuisBlocs(blocsPrescrits)
  const initialBlocs = initial?.blocs_prescrits ?? []
  const [phasesMain, setPhasesMain] = useState(
    initial?.phases_prescrites != null && JSON.stringify(initial.phases_prescrites) !== JSON.stringify(phasesDepuisBlocs(initialBlocs)),
  )
  const [dureeMain, setDureeMain] = useState(
    initial?.duree_prescrite_min != null && initial.duree_prescrite_min !== dureeDepuisBlocs(initialBlocs),
  )
  const phases = phasesMain ? phasesSaisies : (phasesCalculees ?? phasesSaisies)

  const natureEffortPertinente = categorie === 'cardio' || categorie === 'competition'

  function changerBlocs(b: BlocPrescrit[]) {
    setBlocsPrescrits(b)
    setPhasesMain(false)
    setDureeMain(false)
  }

  function changerPhases(maj: (p: RolePhase[]) => RolePhase[]) {
    setPhasesSaisies(maj(phases))
    setPhasesMain(true)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError('')
    try {
      const tags = tagsInput.split(',').map(t => t.trim()).filter(Boolean)
      await onSubmit({
        nom, date, contenu, type, etat,
        commentaire_coach: initial?.commentaire_coach ?? '',
        categorie,
        nature_effort: natureEffort,
        garmin_activity_id: garminActivityId || null,
        condition_signalee: conditionSignalee,
        blocs_prescrits: blocsPrescrits.length > 0 ? blocsPrescrits : null,
        tags,
        // Dérivé côté serveur (voir types.ts) — jamais éditable ici,
        // seulement préservé pour satisfaire le type Seance complet.
        distance_realisee_km: initial?.distance_realisee_km ?? null,
        // Non envoyées si non modifiées : l'API les calcule depuis les blocs.
        ...(dureeMain || dureeCalculee === null ? { duree_prescrite_min: nombre(dureePrescrite) } : {}),
        nutrition_prevue_g_h: nombre(nutritionPrevue),
        ...(phasesMain || phasesCalculees === null ? { phases_prescrites: phases.length > 0 ? phases : null } : {}),
        // Saisis ailleurs (détail de la séance, MCP) : conservés tels quels.
        nutrition_respectee: initial?.nutrition_respectee ?? null,
        nutrition_realisee_g_h: initial?.nutrition_realisee_g_h ?? null,
        parametres_coach: initial?.parametres_coach ?? null,
      })
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const inputCls = 'w-full bg-slate-700 border border-slate-600 rounded-lg px-3 py-2 text-slate-100 text-sm focus:outline-none focus:border-orange-500'
  const labelCls = 'block text-xs font-medium text-slate-400 mb-1'

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label className={labelCls}>Nom *</label>
        <input className={inputCls} value={nom} onChange={e => setNom(e.target.value)} required />
      </div>
      <div>
        <label className={labelCls}>Date *</label>
        <input type="date" className={inputCls} value={date} onChange={e => setDate(e.target.value)} required />
      </div>
      <div>
        <label className={labelCls}>Type *</label>
        <select className={inputCls} value={type} onChange={e => setType(e.target.value as SeanceType)}>
          {TYPES.map(t => <option key={t} value={t}>{t}</option>)}
        </select>
      </div>
      <div>
        <label className={labelCls}>État</label>
        <select className={inputCls} value={etat} onChange={e => setEtat(e.target.value as SeanceEtat)}>
          {ETATS.map(e => <option key={e} value={e}>{e}</option>)}
        </select>
      </div>

      <div className={natureEffortPertinente ? 'grid grid-cols-2 gap-3' : ''}>
        <div>
          <label className={labelCls}>Catégorie</label>
          <select
            className={inputCls}
            value={categorie}
            onChange={e => {
              const next = e.target.value as SeanceCategorie
              setCategorie(next)
              const pertinente = next === 'cardio' || next === 'competition'
              if (!pertinente) setNatureEffort('non_applicable')
              else if (natureEffort === 'non_applicable') setNatureEffort('continu')
            }}
          >
            {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        {natureEffortPertinente && (
          <div>
            <label className={labelCls}>Nature de l'effort</label>
            <select className={inputCls} value={natureEffort} onChange={e => setNatureEffort(e.target.value as NatureEffort)}>
              {NATURES_EFFORT.map(n => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
        )}
      </div>

      <div>
        <label className={labelCls}>ID activité Garmin</label>
        <input
          className={inputCls}
          value={garminActivityId}
          onChange={e => setGarminActivityId(e.target.value)}
          placeholder="ex: 12345678901"
        />
      </div>

      <label className="flex items-center gap-2 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={conditionSignalee}
          onChange={e => setConditionSignalee(e.target.checked)}
          className="w-4 h-4 rounded border-slate-600 bg-slate-700 text-orange-500 focus:ring-orange-500 focus:ring-offset-slate-900"
        />
        <span className="text-sm text-slate-300">Environnement défavorable (fatigue, vent, chaleur…)</span>
      </label>

      <div>
        <label className={labelCls}>Contenu (allures, séries…)</label>
        <textarea
          className={`${inputCls} h-28 resize-none`}
          value={contenu}
          onChange={e => setContenu(e.target.value)}
        />
      </div>

      <div>
        <label className={labelCls}>Tags</label>
        <input
          className={inputCls}
          value={tagsInput}
          onChange={e => setTagsInput(e.target.value)}
          placeholder="ex: trail, reprise, chaleur"
        />
        <p className="text-xs text-slate-500 mt-1">Séparés par des virgules — utilisés pour filtrer le graphe de volume dans Stats.</p>
      </div>

      <div>
        <label className={labelCls}>Blocs prescrits, dans l'ordre</label>
        <p className="text-xs text-slate-500 mb-2">
          La séance telle que poussée sur la montre. Si chaque bloc a un rôle, les phases et la durée en sont déduites.
        </p>
        <EditeurBlocs blocs={blocsPrescrits} onChange={changerBlocs} />
      </div>

      <div className="space-y-3 border-t border-slate-700 pt-4">
        <p className="text-xs font-medium text-slate-400 uppercase tracking-wide">Tests de la séance</p>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelCls}>Durée prescrite (min)</label>
            <input
              className={inputCls}
              inputMode="decimal"
              value={!dureeMain && dureeCalculee !== null ? String(dureeCalculee) : dureePrescrite}
              onChange={e => { setDureePrescrite(e.target.value); setDureeMain(true) }}
              placeholder="—"
            />
            {!dureeMain && dureeCalculee !== null && <p className="text-xs text-slate-500 mt-1">Calculée depuis les blocs</p>}
          </div>
          <div>
            <label className={labelCls}>Nutrition prévue (g/h)</label>
            <input className={inputCls} inputMode="decimal" value={nutritionPrevue} onChange={e => setNutritionPrevue(e.target.value)} placeholder="—" />
          </div>
        </div>
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className={labelCls}>Phases, dans l'ordre</label>
            <button type="button" onClick={() => changerPhases(p => [...p, 'ef'])} className="text-xs text-orange-400 font-medium hover:text-orange-300">
              + Ajouter une phase
            </button>
          </div>
          {phases.length === 0 ? (
            <p className="text-xs text-slate-500">Aucune phase : la séance entière compte comme une seule phase.</p>
          ) : (
            <div className="space-y-2">
              {phases.map((r, i) => (
                <div key={i} className="flex items-center gap-2">
                  <span className="w-5 text-xs text-slate-500 text-right">{i + 1}</span>
                  <select
                    className="flex-1 bg-slate-700 border border-slate-600 rounded px-2 py-1.5 text-slate-100 text-sm focus:outline-none focus:border-orange-500"
                    value={r}
                    onChange={e => changerPhases(p => p.map((x, j) => (j === i ? e.target.value as RolePhase : x)))}
                  >
                    {ROLES.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                  <Fleche sens="haut" disabled={i === 0} onClick={() => changerPhases(p => echanger(p, i, i - 1))} />
                  <Fleche sens="bas" disabled={i === phases.length - 1} onClick={() => changerPhases(p => echanger(p, i, i + 1))} />
                  <button
                    type="button"
                    onClick={() => changerPhases(p => [...p.slice(0, i + 1), r, ...p.slice(i + 1)])}
                    className="text-slate-500 hover:text-orange-400 p-1 text-sm leading-none"
                    aria-label="Dupliquer la phase après"
                    title="Insérer une phase identique après"
                  >
                    +
                  </button>
                  <button type="button" onClick={() => changerPhases(p => p.filter((_, j) => j !== i))} className="text-slate-500 hover:text-red-400 p-1" aria-label="Supprimer la phase">
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>
              ))}
              <p className="text-xs text-slate-500">
                Une phase par étape de la séance programmée sur la montre (ou par appui sur le bouton tour).
                {!phasesMain && phasesCalculees && ' Calculées depuis les blocs : modifiez-les seulement pour corriger.'}
              </p>
              {phasesMain && phasesCalculees && (
                <button type="button" onClick={() => setPhasesMain(false)} className="text-xs text-orange-400 hover:text-orange-300">
                  Recalculer depuis les blocs
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {error && <p className="text-red-400 text-sm">{error}</p>}

      <div className="flex gap-3 pt-2">
        <button
          type="submit"
          disabled={saving}
          className="flex-1 bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white font-semibold py-2.5 rounded-lg transition-colors"
        >
          {saving ? 'Enregistrement…' : submitLabel}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className="flex-1 bg-slate-700 hover:bg-slate-600 text-slate-200 font-semibold py-2.5 rounded-lg transition-colors">
            Annuler
          </button>
        )}
      </div>
    </form>
  )
}
