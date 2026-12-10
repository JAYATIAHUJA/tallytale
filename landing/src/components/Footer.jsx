import Logo from './Logo.jsx'

export default function Footer() {
  return (
    <footer className="footer">
      <div className="footer__top">
        <div>
          <a href="#top" className="footer__logo">
            <Logo />
            tallytale
          </a>
          <p className="footer__tag">When numbers reveal more than they should.</p>
        </div>
        <nav aria-label="Footer" className="footer__links">
          <a href="#about">About</a>
          <a href="#how">How It Works</a>
          <a href="#start">Get It</a>
        </nav>
      </div>

      <p className="footer__word" aria-hidden="true">Tallytale</p>

      <div className="footer__fine">
        <p>
          Built for the Relate by Neo4j Hackathon. Data: U.S. Census Bureau 2020 Table 2; eclipse predictions by
          Fred Espenak, NASA GSFC.
        </p>
        <p>
          “Eligible” means at least the policy floor of values remains possible, given the history a case declares
          complete. It is not a privacy guarantee.
        </p>
      </div>
    </footer>
  )
}
