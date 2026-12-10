const SCENES = [
  {
    tone: 'pink',
    title: 'Two official totals, a known answer',
    text: 'The 2020 Census prints a total for the 50 states and DC, and one that adds Puerto Rico. From those two cells alone, Tallytale derives Puerto Rico’s row. A separate checker opens the real row: equal.',
    figure: '3,285,874',
  },
  {
    tone: 'blue',
    title: 'Two reviewers, one ledger',
    text: 'Two tabs work on the Pacific states. When one records a draft, the other’s preview expires on the spot, and rechecking pins Oregon at an exact value.',
    figure: '4,237,256',
  },
  {
    tone: 'yellow',
    title: 'Same printed answer, different information',
    text: 'Rounded to the nearest 5 or nearest 10, the draft prints the same total. With history on record, one leaves 5 possible values and is held. The other leaves 10.',
    figure: '5 vs 10',
  },
  {
    tone: 'sky',
    title: 'Another domain entirely',
    text: 'The same solver on NASA eclipse counts per century. Two drafts force the 1701–1800 count through a five-step signed path you can follow by hand.',
    figure: '251',
  },
]

export default function Scenes() {
  return (
    <section className="how" id="how" aria-labelledby="how-title">
      <div className="how__head">
        <h2 className="how__title" id="how-title" data-reveal>
          Four scenes.
          <br />
          <span className="p">Two minutes.</span>
        </h2>
        <p className="how__intro" data-reveal style={{ '--d': '.1s' }}>
          Start with your own table, then see the same check on real numbers from pinned official sources. Each
          scene ends in a range, a proof, and a verdict a person can recheck without trusting the software.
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
