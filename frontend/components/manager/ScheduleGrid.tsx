import type { CellType, ScheduleRow } from "@/lib/manager";

const style: Record<CellType, string> = {
  shoot: "bg-burgundy text-white",
  edit: "bg-peach text-charcoal",
  leave: "bg-line text-charcoal",
  free: "bg-white text-muted",
  conflict: "border-2 border-dashed border-burgundy bg-peach/40 text-burgundy font-semibold",
};

export function ScheduleGrid({ days, rows }: { days: string[]; rows: ScheduleRow[] }) {
  if (!rows.length) return <p className="py-6 text-center text-sm text-muted">No team members to show yet.</p>;
  return (
    <div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] table-fixed border-separate border-spacing-1 text-xs">
          <thead>
            <tr>
              <th scope="col" className="w-32 text-left font-semibold text-muted">Team</th>
              {days.map((d) => (<th key={d} scope="col" className="font-semibold text-muted">{d}</th>))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.person}>
                <th scope="row" className="text-left font-normal">
                  <span className="block font-semibold text-charcoal">{row.person}</span>
                  <span className="text-muted">{row.role}</span>
                </th>
                {row.cells.map((c, i) => (
                  <td key={i} title={c.label || undefined} className={`h-11 overflow-hidden text-ellipsis whitespace-nowrap rounded-md px-1 text-center align-middle ${style[c.type]}`}>
                    {c.label || (c.type === "free" ? "–" : "")}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted" aria-label="Legend">
        <li><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-burgundy" />Shoot or recording</li>
        <li><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-peach" />Editing</li>
        <li><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-line" />Leave</li>
        <li><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm border-2 border-dashed border-burgundy" />Conflict</li>
      </ul>
    </div>
  );
}
