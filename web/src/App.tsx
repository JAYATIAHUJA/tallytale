import { useEffect, useRef, useState } from "react";
import { Wordmark } from "./components/bits";
import { useRoute } from "./router";
import { Benchmarks } from "./pages/Benchmarks";
import { Challenge } from "./pages/Challenge";
import { Guard } from "./pages/Guard";
import { ImportPage } from "./pages/ImportPage";
import { Library } from "./pages/Library";
import { Sources } from "./pages/Sources";
import { Workspace } from "./pages/Workspace";

const NAV = [
  { to: "/", label: "Survey guard", match: "", primary: true },
  { to: "/drills", label: "Table checks", match: "drills", primary: true },
  { to: "/cases", label: "Cases", match: "cases", primary: true },
  { to: "/import", label: "Import", match: "import", primary: false },
  { to: "/benchmarks", label: "Benchmarks", match: "benchmarks", primary: false },
  { to: "/sources", label: "Sources", match: "sources", primary: false },
];

export function App() {
  const route = useRoute();
  const head = route.path[0] || "";
  const main = useRef<HTMLElement>(null);
  const first = useRef(true);
  const [hosted, setHosted] = useState(false);
  useEffect(() => { fetch("/v1/health").then((r) => r.json()).then((h) => setHosted(!!h.hosted)).catch(() => {}); }, []);
  useEffect(() => {
    // Move focus to the new page on navigation so keyboard and screen-reader users land in context.
    if (first.current) { first.current = false; return; }
    main.current?.focus();
    window.scrollTo(0, 0);
  }, [route.path.join("/")]); // eslint-disable-line react-hooks/exhaustive-deps

  let page;
  if (head === "" || head === "guard") page = <Guard />;
  else if (head === "drills") page = <Challenge route={route} />;
  else if (head === "cases") page = <Library />;
  else if (head === "case" && route.path[1]) page = <Workspace key={route.path[1]} caseId={route.path[1]} route={route} />;
  else if (head === "import") page = <ImportPage />;
  else if (head === "benchmarks") page = <Benchmarks />;
  else if (head === "sources") page = <Sources />;
  else page = <div className="page"><h1>Page not found</h1><p><a href="#/">Back to the start</a></p></div>;

  return (
    <>
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); main.current?.focus(); }}>Skip to content</a>
      <header className="topbar">
        <a href="#/" className="brand" aria-label="Tallytale home"><Wordmark size={30} /></a>
        <nav aria-label="Main">
          <ul>
            {NAV.map((n) => {
              const on = head === n.match || (n.match === "cases" && head === "case");
              return <li key={n.to} className={n.primary ? "nav-main" : "nav-more"}><a href={`#${n.to}`} aria-current={on ? "page" : undefined} className={on ? "on" : ""}>{n.label}</a></li>;
            })}
            <li className="nav-more"><a href="/landing/" className="nav-out">About Tallytale</a></li>
          </ul>
        </nav>
        <span className="topbar-note">{hosted ? "Hosted demo · Relate embedded" : "Local only · Relate embedded"}</span>
      </header>
      {hosted && (
        <p className="hosted-note" role="note">
          Hosted demo: this copy runs on a shared server, its data resets often, and anything you type is sent to that server.
          Use made-up numbers only. To check real data, run Tallytale on your own machine (<a href="https://github.com/JAYATIAHUJA/tallytale">GitHub</a>).
        </p>
      )}
      <main id="main" ref={main} tabIndex={-1}>{page}</main>
      <footer className="foot">
        <div className="foot-fine">
        <span>Tallytale is a review aid. "Eligible" means eligible under this demo rule, not a guarantee. <a href="/landing/">What Tallytale is and who it is for</a></span>
        <span>Data: U.S. Census Bureau 2020 Table 2; Eclipse Predictions by Fred Espenak (NASA's GSFC). No endorsement implied.</span>
        </div>
      </footer>
    </>
  );
}
