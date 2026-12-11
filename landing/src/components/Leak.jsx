import { useEffect, useRef, useState } from 'react'

const STEPS = [
  { k: 'Shown', title: 'Paris · 12 people', text: 'Twelve people is above the 5-person rule, so the average is shown.' },
  { k: 'Shown', title: 'Paris, 1 year or more · 11', text: 'Eleven also passes. Both numbers look safe on their own.' },
  { k: 'Leaked', title: '12 − 11 = Marie', text: 'Subtract the two averages and you get the one person who joined this year.' },
  { k: 'Blocked', title: 'With Tallytale', text: 'Relate remembers who was in “Paris”. The second view is refused before it is served.' },
]

export default function Leak() {
  const [step, setStep] = useState(0)
  const [auto, setAuto] = useState(true)
  const [live, setLive] = useState(false)
  const ref = useRef(null)

  useEffect(() => {
    const el = ref.current
    if (!el || !('IntersectionObserver' in window)) { setLive(true); return }
    const io = new IntersectionObserver(([e]) => setLive(e.isIntersecting), { threshold: 0.35 })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  useEffect(() => {
    if (!auto || !live || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const t = setTimeout(() => setStep((s) => (s + 1) % STEPS.length), 3200)
    return () => clearTimeout(t)
  }, [step, auto, live])

  const pick = (i) => { setAuto(false); setStep(i) }

  return (
    <section className="leak" id="leak" aria-labelledby="leak-title" ref={ref}>
      <div className="leak__head" data-reveal>
        <p className="label">The problem</p>
        <h2 className="leak__title" id="leak-title">
          Two safe numbers.
          <br />
          <span className="p">One exposed person.</span>
        </h2>
      </div>

      <div className="leak__body">
        <ol className="leak__steps">
          {STEPS.map((s, i) => (
            <li key={s.title}>
              <button type="button" className={`leak__step ${i === step ? 'on' : ''} ${i < step ? 'done' : ''}`} onClick={() => pick(i)} aria-pressed={i === step}>
                <span className={`leak__tag leak__tag--${s.k.toLowerCase()}`}>{s.k}</span>
                <strong>{s.title}</strong>
                <span className="leak__text">{s.text}</span>
                <span className="leak__bar" aria-hidden="true"><span key={`${step}-${auto}`} className={i === step && auto && live ? 'run' : ''} /></span>
              </button>
            </li>
          ))}
        </ol>

        <div className={`stage stage--${step}`} aria-hidden="true">
          <div className="stage__chrome"><span /><span /><span /><em>hr-dashboard / engagement</em></div>
          <div className="stage__rows">
            <div className="stage__row stage__row--a">
              <span>Paris</span><b>12</b><i>avg 3.9</i>
            </div>
            <div className="stage__row stage__row--b">
              <span>Paris, 1 year or more</span><b>11</b>
              <i>{step === 3 ? 'hidden' : 'avg 4.1'}</i>
            </div>
          </div>
          <svg viewBox="0 0 360 96" className="stage__people">
            {Array.from({ length: 12 }, (_, i) => (
              <circle key={i} cx={20 + i * 29} cy="48" r="11" className={`dot ${i === 11 ? 'dot--marie' : ''} ${step >= 1 && i < 11 ? 'dot--b' : ''}`} style={{ transitionDelay: `${i * 30}ms` }} />
            ))}
            <text x="339" y="84" textAnchor="middle" className="stage__name">Marie</text>
          </svg>
          <div className="stage__verdict">
            <span className="v v--ok">Rule passed · numbers served</span>
            <span className="v v--bad">Marie’s score = 12 × 3.9 − 11 × 4.1</span>
            <span className="v v--block">DIFFERENCING · view refused</span>
          </div>
        </div>
      </div>
    </section>
  )
}
