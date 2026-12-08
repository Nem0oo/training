import { useEffect, useId, useRef } from 'react'

// Graphique SVG sur un axe de temps partagé (secondes depuis le début de
// l'activité). La vue [debut, fin] appartient au parent : les trois graphiques
// de la séance zooment ensemble. Zoom à la molette ou en pinçant à deux
// doigts ; le défilement vertical de la page reste libre (touch-action: pan-y).

export interface Axe {
  lo: number
  hi: number
  inverse?: boolean
  format?: (v: number) => string
  couleur?: string
}

export interface Serie {
  y: (number | null)[]
  axe: 'G' | 'D'
  couleur: string
  epaisseur?: number
  tirets?: string
  aire?: boolean
}

export interface Bande { a: number; b: number; couleur: string }
export interface Segment { x0: number; x1: number; y0: number; y1: number; axe: 'G' | 'D'; couleur: string; tirets?: string }
// Début de phase : trait à `x` ; libellé centré sur la partie visible de [x, fin].
export interface Repere { x: number; fin: number; label?: string }

interface Props {
  t: number[]
  vue: [number, number]
  setVue: (a: number, b: number) => void
  hauteur: number
  axeG: Axe
  axeD?: Axe
  series: Serie[]
  bandes?: Bande[]
  segments?: Segment[]
  reperes?: Repere[]
}

const W = 600
const M = { g: 40, d: 44, h: 10, b: 20 }
const PW = W - M.g - M.d

function pasJoli(etendue: number, n: number): number {
  const brut = etendue / n
  const p = 10 ** Math.floor(Math.log10(brut))
  const f = brut / p
  return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p
}

const minutes = (m: number, pas: number) =>
  m >= 60 ? `${Math.floor(m / 60)}h${String(Math.round(m % 60)).padStart(2, '0')}` : `${pas < 1 ? m.toFixed(1) : Math.round(m)} min`

export function GraphiqueTemps({ t, vue, setVue, hauteur, axeG, axeD, series, bandes = [], segments = [], reperes = [] }: Props) {
  const id = useId().replace(/:/g, '')
  const ref = useRef<SVGSVGElement>(null)
  const [v0, v1] = vue
  const PH = hauteur - M.h - M.b
  const X = (s: number) => M.g + ((s - v0) / (v1 - v0)) * PW
  const Y = (ax: Axe, v: number) => {
    const r = (v - ax.lo) / (ax.hi - ax.lo || 1)
    return M.h + PH * (ax.inverse ? r : 1 - r)
  }
  const axeDe = (s: 'G' | 'D') => (s === 'G' ? axeG : axeD ?? axeG)

  // Écart au-delà duquel deux points ne sont pas reliés (arrêt, trou de données).
  const pas = t.length > 1 ? (t[t.length - 1] - t[0]) / (t.length - 1) : 1
  const trou = Math.max(30, pas * 3)

  const vueRef = useRef(vue)
  vueRef.current = vue
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const frac = (clientX: number) => {
      const r = el.getBoundingClientRect()
      return Math.max(0, Math.min(1, (((clientX - r.left) / r.width) * W - M.g) / PW))
    }
    const zoom = (f: number, k: number) => {
      const [a, b] = vueRef.current
      const w = b - a, c = a + f * w, nw = w * k
      setVue(c - f * nw, c + (1 - f) * nw)
    }
    const molette = (e: WheelEvent) => { e.preventDefault(); zoom(frac(e.clientX), e.deltaY < 0 ? 0.8 : 1.25) }
    let pince: { d: number; m: number } | null = null
    const mesure = (e: TouchEvent) => ({
      d: Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY),
      m: (e.touches[0].clientX + e.touches[1].clientX) / 2,
    })
    const debut = (e: TouchEvent) => { if (e.touches.length === 2) pince = mesure(e) }
    const bouge = (e: TouchEvent) => {
      if (e.touches.length !== 2 || !pince) return
      const p = mesure(e)
      const [a, b] = vueRef.current
      const w = b - a, nw = (w * pince.d) / p.d, f = frac(p.m), c = a + f * w
      const r = el.getBoundingClientRect()
      const dm = (((p.m - pince.m) / r.width) * W / PW) * nw
      setVue(c - f * nw - dm, c + (1 - f) * nw - dm)
      pince = p
    }
    const fin = () => { pince = null }
    el.addEventListener('wheel', molette, { passive: false })
    el.addEventListener('touchstart', debut, { passive: true })
    el.addEventListener('touchmove', bouge, { passive: true })
    el.addEventListener('touchend', fin, { passive: true })
    return () => {
      el.removeEventListener('wheel', molette)
      el.removeEventListener('touchstart', debut)
      el.removeEventListener('touchmove', bouge)
      el.removeEventListener('touchend', fin)
    }
  }, [setVue])

  const chemin = (s: Serie) => {
    const ax = axeDe(s.axe)
    let d = ''
    let stylo = false
    let prec: number | null = null
    for (let i = 0; i < t.length; i++) {
      const v = s.y[i]
      if (v == null) { stylo = false; continue }
      if (prec != null && t[i] - prec > trou) stylo = false
      d += `${stylo ? 'L' : 'M'}${X(t[i]).toFixed(1)} ${Y(ax, v).toFixed(1)}`
      stylo = true
      prec = t[i]
    }
    return d
  }
  const aire = (s: Serie) => {
    const ax = axeDe(s.axe)
    const pts = t.map((ti, i) => [ti, s.y[i]] as const).filter(([, v]) => v != null) as [number, number][]
    if (!pts.length) return ''
    const bas = M.h + PH
    return `M${X(pts[0][0])} ${bas}` + pts.map(([ti, v]) => `L${X(ti).toFixed(1)} ${Y(ax, v).toFixed(1)}`).join('') + `L${X(pts[pts.length - 1][0])} ${bas}Z`
  }

  const graduations = (ax: Axe) => {
    const p = pasJoli(ax.hi - ax.lo, 4)
    const res: number[] = []
    for (let v = Math.ceil(ax.lo / p) * p; v <= ax.hi; v += p) res.push(v)
    return res
  }
  const pasX = pasJoli((v1 - v0) / 60, 5)
  const ticksX: number[] = []
  for (let m = Math.ceil(v0 / 60 / pasX) * pasX; m <= v1 / 60; m += pasX) ticksX.push(m)

  return (
    <svg ref={ref} width="100%" viewBox={`0 0 ${W} ${hauteur}`} style={{ touchAction: 'pan-y', display: 'block' }}>
      <defs>
        <clipPath id={`zone-${id}`}><rect x={M.g} y={M.h} width={PW} height={PH} /></clipPath>
      </defs>
      <g clipPath={`url(#zone-${id})`}>
        {bandes.map((b, i) => {
          const x0 = Math.max(M.g, X(b.a)), x1 = Math.min(M.g + PW, X(b.b))
          return x1 > x0 ? <rect key={i} x={x0} y={M.h} width={x1 - x0} height={PH} fill={b.couleur} /> : null
        })}
      </g>
      {graduations(axeG).map(v => (
        <g key={`g${v}`}>
          <line x1={M.g} x2={M.g + PW} y1={Y(axeG, v)} y2={Y(axeG, v)} stroke="#334155" strokeWidth={0.6} />
          <text x={M.g - 5} y={Y(axeG, v)} fontSize={10} fill={axeG.couleur ?? '#94a3b8'} textAnchor="end" dominantBaseline="middle">
            {axeG.format ? axeG.format(v) : v}
          </text>
        </g>
      ))}
      {axeD && graduations(axeD).map(v => (
        <text key={`d${v}`} x={M.g + PW + 5} y={Y(axeD, v)} fontSize={10} fill={axeD.couleur ?? '#94a3b8'} dominantBaseline="middle">
          {axeD.format ? axeD.format(v) : v}
        </text>
      ))}
      {ticksX.map(m => (
        <text key={m} x={X(m * 60)} y={hauteur - 5} fontSize={9} fill="#94a3b8" textAnchor="middle">{minutes(m, pasX)}</text>
      ))}
      <g clipPath={`url(#zone-${id})`}>
        {series.filter(s => s.aire).map((s, i) => <path key={`a${i}`} d={aire(s)} fill={s.couleur} opacity={0.18} />)}
        {series.map((s, i) => (
          <path key={i} d={chemin(s)} fill="none" stroke={s.couleur} strokeWidth={s.epaisseur ?? 1.4} strokeDasharray={s.tirets} strokeLinejoin="round" />
        ))}
        {segments.map((sg, i) => {
          const ax = axeDe(sg.axe)
          return <line key={`s${i}`} x1={X(sg.x0)} x2={X(sg.x1)} y1={Y(ax, sg.y0)} y2={Y(ax, sg.y1)} stroke={sg.couleur} strokeWidth={1.4} strokeDasharray={sg.tirets ?? '6 4'} />
        })}
        {reperes.map((r, i) => {
          const a = Math.max(r.x, v0)
          const b = Math.min(r.fin, v1)
          return (
            <g key={`r${i}`}>
              <line x1={X(r.x)} x2={X(r.x)} y1={M.h} y2={M.h + PH} stroke="#64748b" strokeWidth={1} strokeDasharray="2 3" />
              {r.label && b > a && <text x={X((a + b) / 2)} y={M.h + 9} fontSize={9} fill="#94a3b8" textAnchor="middle">{r.label}</text>}
            </g>
          )
        })}
      </g>
    </svg>
  )
}
