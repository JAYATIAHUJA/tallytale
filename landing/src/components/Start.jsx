import { useState } from 'react'

const STEPS = [
  { cmd: 'python tasks.py bootstrap', desc: 'Creates the environment from the hash-checked lock file, installs the UI and builds it.' },
  { cmd: 'python tasks.py start', desc: 'Serves the app at 127.0.0.1:8765, bound to localhost only.' },
  { cmd: 'python tasks.py verify', desc: 'Runs every check: tests, source hashes, benchmarks, browser suite and performance.' },
]

function Step({ cmd, desc }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(cmd)
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    } catch {
      setCopied(false)
    }
  }
  return (
    <li>
      <div className="step__row">
        <code>{cmd}</code>
        <button type="button" className="copy" onClick={copy} aria-label={`Copy command: ${cmd}`}>
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <span>{desc}</span>
    </li>
  )
}

export default function Start() {
  return (
    <section className="start" id="start" aria-labelledby="start-title">
      <div className="start__inner">
        <div data-reveal>
          <h2 className="start__title" id="start-title">
            Run it in
            <br />
            <span className="y">three commands.</span>
          </h2>
          <p className="start__copy">
            Python 3.12 and Node 22, 24 or 26. Internet once for dependencies, then everything works offline.
            Each case lives in its own Relate file you can copy, archive or open read-only.
          </p>
          <div className="start__actions">
            <a className="btn btn--yellow" href="http://127.0.0.1:8765/">Open the Local App</a>
            <span className="start__hint">after running <code>start</code></span>
          </div>
        </div>

        <div className="terminal" data-reveal style={{ '--d': '.12s' }}>
          <div className="terminal__bar" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <ol className="steps">
            {STEPS.map((s) => (
              <Step key={s.cmd} {...s} />
            ))}
          </ol>
        </div>
      </div>
    </section>
  )
}
