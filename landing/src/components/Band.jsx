import rider from '../assets/rider.webp'

export default function Band() {
  return (
    <section className="band" id="manifesto" aria-labelledby="band-title">
      <h2 className="band__title" id="band-title" data-reveal>
        Tally <span className="y">Tale</span>
      </h2>

      <img
        className="band__rider"
        src={rider}
        alt="A rider dressed in pink on a leaping white horse, holding up a yellow ledger"
        loading="lazy"
        width="1000"
        height="908"
      />

      <div className="band__left" data-reveal>
        <p className="band__tag">
          Turn Off <span className="y">Guesswork.</span>
          <br />
          Turn On <span className="y">Proof.</span>
        </p>
        <p className="band__copy">
          A local review tool for anyone who publishes aggregate tables. Before a total goes out, it answers
          with an exact range, a signed arithmetic proof, and example populations a separate checker has
          verified.
        </p>
        <a className="btn btn--yellow" href="#start">Let’s Go</a>
      </div>

      <div className="band__right" data-reveal style={{ '--d': '.15s' }}>
        <strong className="band__stat">Who it is for</strong>
        <span className="band__stat-label">
          Health departments, school districts and anyone who hides small counts but still publishes totals.
        </span>
        <p>Turn off guesswork. Turn on proof. Every verdict comes with the arithmetic behind it.</p>
      </div>
    </section>
  )
}
