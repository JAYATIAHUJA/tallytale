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
          Every block comes with the exact subtraction that would have leaked, so you can check the reason
          yourself instead of trusting a black box.
        </p>
        <a className="btn btn--yellow" href="#start">Let’s Go</a>
      </div>

      <div className="band__right" data-reveal style={{ '--d': '.15s' }}>
        <strong className="band__stat">Relate</strong>
        <span className="band__stat-label">Embedded graph database by Neo4j</span>
        <p>Built for HR dashboards, health departments and anyone who publishes counts.</p>
      </div>
    </section>
  )
}
