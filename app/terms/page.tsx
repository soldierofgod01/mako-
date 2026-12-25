import type { Metadata } from "next"
import { SiteNav, SiteFoot } from "@/components/Site"
import { TERMS, type Block, type Run } from "./terms"

export const metadata: Metadata = { title: "Terms of Use | Mako", description: "The terms that apply when you use Mako." }

const EMAIL = "support@makoapp.xyz"
const Runs = ({ runs }: { runs: Run[] }) => (
  <>
    {runs.map(([text, kind], i) =>
      kind === "blank" ? <mark key={i}>{text}</mark>
      : kind === "b" ? <strong key={i}>{text}</strong>
      : text.split(EMAIL).map((part, j) => <span key={`${i}-${j}`}>{j > 0 && <a href={`mailto:${EMAIL}`}>{EMAIL}</a>}{part}</span>))}
  </>
)
const Blocks = ({ blocks }: { blocks: Block[] }) => (
  <>
    {blocks.map((b, i) =>
      b.t === "h" ? <h3 key={i} id={`s${b.n.replace(".", "-")}`}>{b.n} {b.text}</h3>
      : b.t === "p" ? <p key={i}><Runs runs={b.runs} /></p>
      : <ul key={i}>{b.items.map((r, j) => <li key={j}><Runs runs={r} /></li>)}</ul>)}
  </>
)

export default function Terms() {
  return (
    <main>
      <SiteNav home={false} />
      <div className="legal">
        <h1>Terms of Use</h1>
        <nav className="legal-toc" aria-label="Sections">
          <ol>{TERMS.sections.map((s) => <li key={s.n}><a href={`#s${s.n}`}>{s.title}</a></li>)}</ol>
        </nav>
        <article>
          <Blocks blocks={TERMS.intro} />
          {TERMS.sections.map((s) => (
            <section key={s.n}>
              <h2 id={`s${s.n}`}>{s.n}. {s.title}</h2>
              <Blocks blocks={s.blocks} />
            </section>
          ))}
        </article>
      </div>
      <footer className="foot foot-plain"><SiteFoot /></footer>
    </main>
  )
}
