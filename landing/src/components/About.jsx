import { useEffect, useRef, useState } from 'react'

const STATS = [
  { to: 48, suffix: '/48', unit: 'checks', tone: 'pink', title: 'Benchmarks caught', text: 'sliding-window leaks on 2020 Census data, plus 300 random cases' },
  { to: 0, unit: 'scores', tone: 'blue', title: 'Values it ever sees', text: 'only who was in each shown group, never what they answered' },
  { to: 1, unit: 'file', tone: 'pink', title: 'Database to run', text: 'an embedded Relate graph per ledger. No server, works offline' },
  { to: 2, unit: 'calls', tone: 'blue', title: 'To wire it in', text: 'create a ledger, then check before every number you serve' },
]

const COMPARE = [
  ['Blocks groups smaller than 5', true, true],
  ['Catches two views that subtract', false, true],
  ['Catches chains of 3+ views', false, true],
  ['Shows the exact subtraction as proof', false, true],
  ['Remembers what was already published', false, true],
]

function CountUp({ to, suffix = '' }) {
  const [n, setN] = useState(to)
  const ref = useRef(null)
  useEffect(() => {
    const el = ref.current
    if (!el || !('IntersectionObserver' in window) || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    setN(0)
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return
      io.disconnect()
      const t0 = performance.now()
      const tick = (t) => {
        const p = Math.min((t - t0) / 1100, 1)
        setN(Math.round(to * (1 - Math.pow(1 - p, 3))))
        if (p < 1) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    }, { threshold: 0.6 })
    io.observe(el)
    return () => io.disconnect()
  }, [to])
  return <span ref={ref}>{n}{suffix}</span>
}

export default function About() {
  return (
    <section className="about" id="about" aria-labelledby="about-title">
      <div className="about__grid">
        <p className="label" id="about-title">Why Tallytale</p>
        <div data-reveal>
          <p className="about__statement">
            A threshold rule checks one number. <mark>Tallytale checks the history.</mark>
          </p>
          <div className="compare" role="table" aria-label="Threshold rule compared with Tallytale">
            <div className="compare__row compare__row--head" role="row">
              <span role="columnheader" />
              <span role="columnheader">“Hide groups under 5”</span>
              <span role="columnheader">Tallytale + Relate</span>
            </div>
            {COMPARE.map(([label, a, b], i) => (
              <div className="compare__row" role="row" key={label} style={{ '--d': `${i * 0.07}s` }}>
                <span role="cell">{label}</span>
                <span role="cell" className={a ? 'yes' : 'no'}>{a ? '✓' : '✕'}</span>
                <span role="cell" className={b ? 'yes' : 'no'}>{b ? '✓' : '✕'}</span>
              </div>
            ))}
          </div>
        </div>

        <p className="label">By the numbers</p>
        <dl className="stats">
          {STATS.map((s, i) => (
            <div key={s.title} className={`stat stat--${s.tone}`} data-reveal style={{ '--d': `${i * 0.08}s` }}>
              <dt>
                <CountUp to={s.to} suffix={s.suffix} />
                <span className="stat__unit">{s.unit}</span>
                <span className="visually-hidden"> {s.title}</span>
              </dt>
              <dd>
                <strong aria-hidden="true">{s.title}</strong>
                {s.text}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  )
}
