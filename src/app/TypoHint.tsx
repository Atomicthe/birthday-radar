/** 搜尋不到時：「你是不是要找」最像的幾個名字，點了直接換過去 */
export default function TypoHint({ names, onPick }: { names: string[]; onPick: (name: string) => void }) {
  if (!names.length) return null;
  return (
    <div className="flex flex-wrap items-center justify-center gap-2">
      <span>你是不是要找</span>
      {names.map((n) => (
        <button key={n} type="button" onClick={() => onPick(n)} className="rounded-full border border-accent px-4 py-2 font-medium text-accent">{n}</button>
      ))}
    </div>
  );
}
