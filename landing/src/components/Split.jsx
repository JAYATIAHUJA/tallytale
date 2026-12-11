import rider from '../assets/rider.webp'
import walker from '../assets/walker.webp'

export default function Split() {
  return (
    <section className="split" aria-label="Our approach">
      <svg width="0" height="0" aria-hidden="true" focusable="false" className="split__defs">
        <clipPath id="vase" clipPathUnits="objectBoundingBox">
          <path d="M0.2,0 H0.8 C0.8,0.12 0.98,0.16 0.98,0.32 C0.98,0.48 0.84,0.5 0.84,0.66 C0.84,0.82 1,0.86 1,1 H0 C0,0.86 0.16,0.82 0.16,0.66 C0.16,0.5 0.02,0.48 0.02,0.32 C0.02,0.16 0.2,0.12 0.2,0 Z" />
        </clipPath>
      </svg>

      <div className="split__card" data-reveal>
        <div className="split__left">
          <img src={rider} alt="" className="split__icon" loading="lazy" width="1000" height="908" />
          <p>Put it in front of any dashboard. Send member IDs, never scores. Serve the number only when it says yes.</p>
          <pre className="split__code" aria-label="Example API call">
            <span className="c1">POST</span> /v1/guard/ledgers/hr/check{'\n'}
            {'{'}"members": ["e01", …, "e11"]{'}'}{'\n'}
            <span className="c2">→ allowed: false · DIFFERENCING</span>
          </pre>
          <a className="btn btn--hotpink" href="#start">Let’s Go</a>
        </div>
        <div className="split__right">
          <img
            src={walker}
            alt="A man in a pink shirt, trousers and cowboy hat walking away under a blue sky"
            className="split__photo"
            loading="lazy"
            width="900"
            height="1200"
          />
        </div>
      </div>
    </section>
  )
}
