/** Text with the letters that matched a search underlined. */
export function Lit({ text, idx }: { text: string; idx: number[] }) {
  if (!idx.length) return <>{text}</>;
  const on = new Set(idx);
  return <>{Array.from(text).map((c, i) => (on.has(i) ? <span key={i} className="text-white underline decoration-[#A9C7EC] decoration-2 underline-offset-[3px]">{c}</span> : c))}</>;
}
