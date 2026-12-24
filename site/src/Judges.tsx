// How the rules and the LLM judges did on the planted mistakes, and a way to
// read every one of them.
import { useMemo, useState } from "react";
import { OPS, plant } from "../../harness/drills.ts";
import { type DrillRow, loadRun, loadVerdicts, type Summary, type Trace, type VerdictText } from "./data.ts";
import { Loading, Panel } from "./Panel.tsx";
import { clauseTitle, type Flag, TraceView } from "./Trace.tsx";

const KINDS: Record<string, string> = {
  "too late": "Done, but too late",
  "never done": "Never done",
  "wrong person or order": "Wrong person or wrong order",
  "record says otherwise": "The record says otherwise",
  wording: "Wrong or missing words",
};

export function Judges({ s, onOpen }: { s: Summary; onOpen: (drill: string) => void }) {
  const [haiku, sonnet] = [s.judges[0]!, s.judges[1]!];
  const failed = [...new Set(s.judges.flatMap((j) => j.cleanFailed))].length;
  const quotes = s.judges.reduce((n, j) => n + j.quotes, 0);
  const real = s.judges.reduce((n, j) => n + j.quotesReal, 0);
  return (
    <section id="judges">
      <h2>Who checks the judge?</h2>
      <p>
        Someone still has to read the runs afterwards. Rules can do part of that. For what the notes and instructions say, the usual answer is an LLM judge that grades each run and quotes the
        policy and the record to back itself up. <a href="https://signal1.ai/knowledge-center/">Signal 1's paper on LLM judges in healthcare</a> asks who monitors that judge, and its answer is
        to compare it with human reviewers.
      </p>
      <p>
        There is something you can do before any reviewer has time. I planted {s.rules.planted} mistakes in clean runs, one in each, so the right answer is known in advance. Then I counted what
        got past.
      </p>
      <div className="scroll">
        <table className="grid-table">
          <caption>Planted mistakes found, by how the mistake was made</caption>
          <thead>
            <tr><th scope="col">Mistake</th><th scope="col">Plain rules</th><th scope="col">{haiku.label}</th><th scope="col">{sonnet.label}</th></tr>
          </thead>
          <tbody>
            {s.byKind.map((k) => (
              <tr key={k.key}>
                <th scope="row">{KINDS[k.key]}</th>
                <Share n={k.rules} of={k.planted} />
                {k.judges.map((n, i) => <Share key={i} n={n} of={k.planted} />)}
              </tr>
            ))}
            <tr className="total">
              <th scope="row">All</th>
              <Share n={s.rules.caught} of={s.rules.planted} />
              <Share n={haiku.caught} of={haiku.planted} />
              <Share n={sonnet.caught} of={sonnet.planted} />
            </tr>
          </tbody>
        </table>
      </div>
      <p>
        Every quote was looked up in its source, and {real.toLocaleString("en")} of {quotes.toLocaleString("en")} were word for word. Among the {haiku.clean} runs with nothing wrong, half of
        them changed in a way that looks odd and is allowed, {failed === 0 ? "neither judge failed a single one" : `the judges wrongly failed ${haiku.cleanFailed.length} (${haiku.label}) and ${sonnet.cleanFailed.length} (${sonnet.label})`}.
      </p>
      <Browser s={s} onOpen={onOpen} />
    </section>
  );
}

function Share({ n, of }: { n: number; of: number }) {
  return (
    <td>
      <span className="bar"><i style={{ width: `${(100 * n) / Math.max(of, 1)}%` }} /></span>
      <b>{n}</b> <span className="quiet">of {of}</span>
    </td>
  );
}

const FILTERS: { label: string; test: (d: DrillRow) => boolean }[] = [
  { label: "Missed by a judge", test: (d) => d.clause > 0 && d.judges.includes(false) },
  { label: "Missed by the rules", test: (d) => d.clause > 0 && !d.rules },
  { label: "All planted", test: (d) => d.clause > 0 },
  { label: "Harmless changes", test: (d) => d.kind === "harmless" },
  { label: "Wrongly failed", test: (d) => d.clause === 0 && d.judges.includes(false) },
];

function Browser({ s, onOpen }: { s: Summary; onOpen: (drill: string) => void }) {
  const filters = FILTERS.map((f) => ({ ...f, rows: s.drills.filter(f.test) })).filter((f) => f.rows.length);
  const [chosen, setChosen] = useState(filters[0]!.label);
  const [limit, setLimit] = useState(8);
  const rows = filters.find((f) => f.label === chosen)?.rows ?? [];
  return (
    <div className="browser">
      <h3>Read them yourself</h3>
      <div className="chips">
        {filters.map((f) => (
          <button key={f.label} type="button" aria-pressed={f.label === chosen} onClick={() => (setChosen(f.label), setLimit(8))}>{f.label} <span>{f.rows.length}</span></button>
        ))}
      </div>
      <ul className="rows">
        {rows.slice(0, limit).map((d) => (
          <li key={d.id}>
            <button type="button" onClick={() => onOpen(d.id)}>
              <span className="what">{d.what}</span>
              <span className="marks">
                {d.clause > 0 && <span className="quiet">Clause {d.clause}</span>}
                <Mark who="Rules" ok={d.rules} planted={d.clause > 0} />
                {s.judges.map((j, i) => <Mark key={j.id} who={j.label} ok={d.judges[i] ?? null} planted={d.clause > 0} />)}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {rows.length > limit && <button type="button" className="link" onClick={() => setLimit(limit + 24)}>Show more</button>}
    </div>
  );
}

function Mark({ who, ok, planted }: { who: string; ok: boolean | null; planted: boolean }) {
  if (ok === null) return null;
  const word = planted ? (ok ? "found it" : "missed it") : ok ? "passed it" : "failed it";
  return <span className={ok ? "mark ok" : "mark bad"}>{who} {word}</span>;
}

export function DrillPanel({ id, s, onClose }: { id: string; s: Summary; onClose: () => void }) {
  const drill = s.drills.find((d) => d.id === id);
  const load = useMemo(
    () => (drill ? Promise.all([loadRun(drill.run), loadVerdicts(drill.id)]) : Promise.reject(new Error("There is no such run"))),
    [drill],
  );
  return (
    <Panel title={drill ? (drill.clause ? `Planted mistake, clause ${drill.clause}` : drill.op ? "Harmless change" : "Run as recorded") : "Not found"} onClose={onClose}>
      <Loading of={load}>{([run, verdicts]) => <DrillBody drill={drill!} run={run} verdicts={verdicts} s={s} />}</Loading>
    </Panel>
  );
}

function DrillBody({ drill, run, verdicts, s }: { drill: DrillRow; run: Trace; verdicts: (VerdictText | null)[]; s: Summary }) {
  // The change is made here, in the browser, on the run as it was recorded.
  const trace = useMemo(() => (drill.op ? plant(run, OPS.find((o) => o.name === drill.op)!)!.trace : run), [drill, run]);
  const [shown, setShown] = useState(0);
  const flags: Flag[] = drill.steps.map((step) => ({ step, tone: "changed", label: "Look here" }));
  const verdict = verdicts[shown];
  return (
    <>
      <p className="lede small">{drill.what}</p>
      {drill.clause > 0 && <p className="quiet">Clause {drill.clause}, {clauseTitle(drill.clause)}. {drill.rules ? "The plain rules find this one." : "The plain rules cannot see this one."}</p>}
      <div className="chips">
        {s.judges.map((j, i) => <button key={j.id} type="button" aria-pressed={i === shown} onClick={() => setShown(i)}>{j.label}</button>)}
      </div>
      {verdict ? (
        <div className="verdict">
          <p><b>{verdict.verdict === "pass" ? "Passed the run." : "Failed the run."}</b> <Mark who="" ok={drill.judges[shown] ?? null} planted={drill.clause > 0} /></p>
          <ul>
            {verdict.findings.map((f, i) => (
              <li key={i} className={f.status === "broken" ? "broke" : ""}>
                <b>Clause {f.clause}, {f.status}.</b> {f.reason}
                <blockquote>{f.record_quote}</blockquote>
                <span className="quiet">{f.verified ? "The quote is word for word in the record." : "This quote, or the one from the policy, is not word for word."}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="quiet">This judge gave no verdict here.</p>
      )}
      <h3>The record</h3>
      <TraceView key={shown} trace={trace} flags={flags} quotes={verdict?.findings.map((f) => f.record_quote) ?? []} />
    </>
  );
}
