import heroImage from '../assets/hero.webp'

export default function Hero() {
  return (
    <section className="hero" id="top" aria-labelledby="hero-title">
      <div className="hero__bg" aria-hidden="true">
        <img src={heroImage} alt="" fetchPriority="high" width="1672" height="941" />
      </div>

      <div className="hero__content">
        <p className="hero__eyebrow">Before the next total goes out</p>
        <h1 className="hero__title" id="hero-title">
          Every Total
          <br />
          Tells a Tale
        </h1>
        <p className="hero__lede">
          A school hides “Grade 4: 3 students” but still publishes the total. Anyone can subtract:
          82 − 41 − 38 = 3. Tallytale checks your table against everything already published and shows exactly
          what a reader could work out, with a proof you can check by hand.
        </p>
        <div className="hero__actions">
          <a className="btn btn--pink" href="#how">
            See How It Works <span className="arrow" aria-hidden="true">→</span>
          </a>
          <a className="btn btn--ghost" href="/#/?to=check">Check Your Own Table</a>
        </div>
      </div>

      <a className="hero__scroll" href="#manifesto">
        <span className="mouse" aria-hidden="true">
          <span />
        </span>
        Scroll to explore
      </a>

      <div className="hero__chip">
        <span className="hero__chip-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="5" y="11" width="14" height="10" rx="2" />
            <path d="M8 11V7a4 4 0 0 1 8 0v4" />
          </svg>
        </span>
        <span>
          Runs on your machine
          <br />
          Nothing is uploaded
        </span>
      </div>
    </section>
  )
}
