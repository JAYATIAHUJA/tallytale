import { useEffect, useRef, useState } from "react";
import { Wordmark } from "./components/bits";
import { ChevronDownIcon, CodeIcon, ExternalIcon, ShieldIcon, TableIcon } from "./components/Icons";
import { Onboarding, shouldOnboard } from "./components/Onboarding";
import { useRoute } from "./router";
import { Benchmarks } from "./pages/Benchmarks";
import { Challenge } from "./pages/Challenge";
import { Guard } from "./pages/Guard";
import { ImportPage } from "./pages/ImportPage";
import { Library } from "./pages/Library";
import { Sources } from "./pages/Sources";
import { Workspace } from "./pages/Workspace";

const PRIMARY_NAV = [
  { to: "/", label: "Survey guard", match: "", icon: ShieldIcon },
  { to: "/drills", label: "Table checks", match: "drills", icon: TableIcon },
  { to: "/import", label: "Integrate", match: "import", icon: CodeIcon },
];

const MORE_NAV = [
  { to: "/cases", label: "Cases", desc: "Saved Relate case files & multi-reviewer workspace", match: "cases" },
  { to: "/benchmarks", label: "Benchmarks", desc: "48 Census windows, Pacific & NASA verification", match: "benchmarks" },
  { to: "/sources", label: "Sources & rules", desc: "Pinned official datasets, checksums & limits", match: "sources" },
];

export function App() {
  const route = useRoute();
  const head = route.path[0] || "";
  const main = useRef<HTMLElement>(null);
  const menuRef = useRef<HTMLLIElement>(null);
  const first = useRef(true);
  const [hosted, setHosted] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [tour, setTour] = useState(() => shouldOnboard() && !navigator.webdriver);

  useEffect(() => { fetch("/v1/health").then((r) => r.json()).then((h) => setHosted(!!h.hosted)).catch(() => {}); }, []);
  useEffect(() => {
    setMenuOpen(false);
    if (first.current) { first.current = false; return; }
    main.current?.focus();
    window.scrollTo(0, 0);
  }, [route.path.join("/")]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => { if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMenuOpen(false); };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("mousedown", onDown); window.removeEventListener("keydown", onKey); };
  }, [menuOpen]);

  let page;
  if (head === "" || head === "guard") page = <Guard />;
  else if (head === "drills") page = <Challenge route={route} />;
  else if (head === "cases") page = <Library />;
  else if (head === "case" && route.path[1]) page = <Workspace key={route.path[1]} caseId={route.path[1]} route={route} />;
  else if (head === "import") page = <ImportPage />;
  else if (head === "benchmarks") page = <Benchmarks />;
  else if (head === "sources") page = <Sources />;
  else page = <div className="page"><h1>Page not found</h1><p><a href="#/">Back to the start</a></p></div>;

  const inMore = head === "cases" || head === "case" || head === "benchmarks" || head === "sources";

  return (
    <>
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); main.current?.focus(); }}>Skip to content</a>
      <header className="topbar">
        <a href="#/" className="brand" aria-label="Tallytale home"><Wordmark size={30} /></a>
        <nav aria-label="Main">
          <ul>
            {PRIMARY_NAV.map((n) => {
              const Icon = n.icon;
              const on = head === n.match || (n.match === "" && head === "guard");
              return (
                <li key={n.to}>
                  <a href={`#${n.to}`} aria-current={on ? "page" : undefined} className={`nav-link ${on ? "on" : ""}`}>
                    <Icon size={15} />
                    <span>{n.label}</span>
                  </a>
                </li>
              );
            })}
            <li className="nav-drop" ref={menuRef}>
              <button
                type="button"
                className={`nav-link nav-drop-btn ${inMore ? "on" : ""}`}
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                onClick={() => setMenuOpen((o) => !o)}
              >
                <span>Explore</span>
                <ChevronDownIcon size={14} className={menuOpen ? "rot" : ""} />
              </button>
              {menuOpen && (
                <div className="nav-menu" role="menu">
                  {MORE_NAV.map((m) => {
                    const active = head === m.match || (m.match === "cases" && head === "case");
                    return (
                      <a key={m.to} href={`#${m.to}`} role="menuitem" className={active ? "active" : ""}>
                        <strong>{m.label}</strong>
                        <span>{m.desc}</span>
                      </a>
                    );
                  })}
                  <div className="nav-menu-sep" />
                  <a href="/landing/" role="menuitem" className="nav-menu-ext">
                    <strong>About Tallytale <ExternalIcon size={13} /></strong>
                    <span>Overview, Relate architecture &amp; quickstart</span>
                  </a>
                </div>
              )}
            </li>
          </ul>
        </nav>
        <div className="topbar-end">
          <button type="button" className="tour-btn" onClick={() => setTour(true)}>How it works</button>
          <span className="topbar-note">{hosted ? "Hosted demo · Relate" : "Local · Relate embedded"}</span>
        </div>
      </header>
      {tour && <Onboarding onClose={() => setTour(false)} />}
      {hosted && (
        <p className="hosted-note" role="note">
          Hosted demo: this copy runs on a shared server, its data resets often, and anything you type is sent to that server.
          Use made-up numbers only. To check real data, run Tallytale on your own machine (<a href="https://github.com/JAYATIAHUJA/tallytale">GitHub</a>).
        </p>
      )}
      <main id="main" ref={main} tabIndex={-1} key={head || "guard"} className="page-enter">{page}</main>
      <footer className="foot">
        <div className="foot-fine">
          <span>History is an embedded Relate graph file, one per ledger. "Eligible" means this demo rule, not a privacy guarantee. <a href="/landing/">About Tallytale</a></span>
          <span>Data: U.S. Census Bureau 2020 Table 2; Eclipse Predictions by Fred Espenak (NASA's GSFC). No endorsement implied.</span>
        </div>
      </footer>
    </>
  );
}
