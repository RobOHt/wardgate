// A side panel for one run or one planted mistake. It has its own address, so a
// link can point straight at it.
import { type ReactNode, useEffect, useRef, useState } from "react";

export function useHash(): [string, (h: string) => void] {
  const [hash, setHash] = useState(() => decodeURIComponent(location.hash.slice(1)));
  useEffect(() => {
    const on = () => setHash(decodeURIComponent(location.hash.slice(1)));
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return [
    hash,
    (h) => {
      // Replacing keeps the page where it is and the back button useful.
      history[h ? "pushState" : "replaceState"](null, "", h ? `#${h}` : location.pathname + location.search);
      setHash(h);
    },
  ];
}

export function Panel({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    dialog.scrollTo(0, 0);
    document.documentElement.classList.add("locked");
    return () => document.documentElement.classList.remove("locked");
  }, [title]);
  return (
    <dialog ref={ref} className="panel" aria-label={title} onClose={onClose} onClick={(e) => e.target === ref.current && ref.current?.close()}>
      <div className="inner">
        <header>
          <h2>{title}</h2>
          <button type="button" onClick={() => ref.current?.close()}>Close</button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

export function Loading<T>({ of, children }: { of: Promise<T>; children: (value: T) => ReactNode }) {
  const [state, setState] = useState<{ of: Promise<T>; value?: T; error?: string }>({ of });
  useEffect(() => {
    let live = true;
    of.then(
      (value) => live && setState({ of, value }),
      (error: unknown) => live && setState({ of, error: String(error) }),
    );
    return () => void (live = false);
  }, [of]);
  if (state.of !== of || (state.value === undefined && !state.error)) return <p className="quiet">Loading</p>;
  if (state.error) return <p className="quiet">{state.error}. Try reloading the page.</p>;
  return <>{children(state.value as T)}</>;
}
