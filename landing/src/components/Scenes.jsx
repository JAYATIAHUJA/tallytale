const SCENES = [
  {
    tone: 'pink',
    title: 'Live survey guard',
    text: 'Ask for “Paris”, then “Paris, 1 year or more”. Watch the second view get refused, with the subtraction that would have named Marie.',
    figure: '12 − 11 = 1',
  },
  {
    tone: 'blue',
    title: 'Real Census data',
    text: 'Two official 2020 totals. Tallytale works out Puerto Rico’s held-out row from the graph alone, then checks it against the source.',
    figure: '3,285,874',
  },
  {
    tone: 'yellow',
    title: 'How bad is the leak?',
    text: 'Rounding to the nearest 5 leaves 5 possible values. Nearest 10 leaves 10. Tallytale shows which one is too few.',
    figure: '5 vs 10',
  },
  {
    tone: 'sky',
    title: 'Your own table',
    text: 'Type your counts, tick what you hide, and see which hidden cells a reader can still recover, plus what else to hide.',
    figure: '82 − 41 − 38',
  },
]

export default function Scenes() {
  return (
    <section className="how" id="how" aria-labelledby="how-title">
      <div className="how__head">
        <h2 className="how__title" id="how-title" data-reveal>
          Four demos.
          <br />
          <span className="p">Two minutes.</span>
        </h2>
        <p className="how__intro" data-reveal style={{ '--d': '.1s' }}>
          Each one ends in a verdict and a proof you can recheck by hand.
        </p>
      </div>

      <ol className="scenes">
        {SCENES.map((s, i) => (
          <li key={s.title} className={`scene scene--${s.tone}`} data-reveal style={{ '--d': `${i * 0.08}s` }}>
            <span className="scene__num">{String(i + 1).padStart(2, '0')}</span>
            <h3>{s.title}</h3>
            <p>{s.text}</p>
            <span className="scene__figure">{s.figure}</span>
          </li>
        ))}
      </ol>
    </section>
  )
}
