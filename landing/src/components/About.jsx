const STATS = [
  { value: '1', unit: 'total', tone: 'pink', title: 'Is enough', text: 'to undo a hidden cell when the other counts are shown' },
  { value: '∞', unit: 'memory', tone: 'blue', title: 'Every release remembered', text: 'each new table is checked against all earlier ones' },
  { value: '1', unit: 'line', tone: 'pink', title: 'Of arithmetic', text: 'shows how a reader would work out each revealed count' },
  { value: '0', unit: 'uploads', tone: 'blue', title: 'Runs on your machine', text: 'counts only, never individual records' },
]

function Cloud() {
  return (
    <svg viewBox="0 0 240 110" aria-hidden="true">
      <circle cx="78" cy="72" r="40" />
      <circle cx="120" cy="52" r="50" />
      <circle cx="162" cy="72" r="40" />
      <path d="M0 110c30 0 38-38 78-38h84c40 0 48 38 78 38z" />
    </svg>
  )
}

export default function About() {
  return (
    <section className="about" id="about" aria-labelledby="about-title">
      <div className="cloud">
        <Cloud />
        <a href="#about-title">
          See more
          <span className="cloud__dot" aria-hidden="true">↓</span>
        </a>
      </div>

      <div className="about__grid">
        <p className="label" id="about-title">About Tallytale</p>
        <div data-reveal>
          <p className="about__statement">
            We believe <mark>a published number is never alone</mark> — it adds up with every total that came
            before it. Tallytale works out what a reader can learn, and <mark>proves it, edge by edge.</mark>
          </p>
          <p className="about__sub">
            Every release is recorded in an embedded Relate graph file, so the next review sees the whole
            history. What a reader can infer about a protected cell becomes a shortest signed path through that
            graph, and each step links back to the row it came from.
          </p>
        </div>

        <p className="label">Why it works</p>
        <dl className="stats">
          {STATS.map((s, i) => (
            <div key={s.title} className={`stat stat--${s.tone}`} data-reveal style={{ '--d': `${i * 0.08}s` }}>
              <dt>
                {s.value}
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
