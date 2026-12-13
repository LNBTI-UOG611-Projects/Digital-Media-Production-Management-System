"use client";

import { useState } from "react";
import { Badge, EmptyState, PageHeader, fmtDate, inputClass } from "@/components/portal/ui";
import { ErrorText, Loaded, useApi } from "@/components/portal/useApi";
import { getTasks, setTaskStatus, todayISO, type Task, type TaskStatus } from "@/lib/employee";

const COLUMNS: { status: TaskStatus; title: string }[] = [
  { status: "todo", title: "To do" },
  { status: "in_progress", title: "In progress" },
  { status: "done", title: "Done" },
];

export default function TasksPage() {
  const state = useApi(getTasks);
  const [project, setProject] = useState("all");
  const [dragging, setDragging] = useState<number | null>(null);
  const [saving, setSaving] = useState<number[]>([]);
  const [error, setError] = useState("");

  async function move(id: number, status: TaskStatus) {
    const before = state.data?.find((t) => t.id === id);
    if (!before || before.status === status) return;
    setError("");
    state.setData((all) => all && all.map((t) => (t.id === id ? { ...t, status } : t))); // show it moved right away
    setSaving((s) => [...s, id]);
    try {
      const saved = await setTaskStatus(id, status);
      state.setData((all) => all && all.map((t) => (t.id === id ? saved : t)));
    } catch (err) {
      state.setData((all) => all && all.map((t) => (t.id === id ? before : t))); // put it back
      setError(`Could not update “${before.title}”: ${err instanceof Error ? err.message : "please try again."}`);
    } finally {
      setSaving((s) => s.filter((x) => x !== id));
    }
  }

  const projects = [...new Set((state.data ?? []).map((t) => t.project_title))];

  return (
    <>
      <PageHeader
        title="Tasks"
        subtitle="Change a task's status from its menu, or drag the card to another column. Your manager is told when you finish one."
        action={
          projects.length > 1 && (
            <select aria-label="Filter by project" value={project} onChange={(e) => setProject(e.target.value)} className={`${inputClass} w-auto`}>
              <option value="all">All projects</option>
              {projects.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          )
        }
      />
      {error && <div className="mb-5"><ErrorText>{error}</ErrorText></div>}

      <Loaded state={state}>
        {(tasks) => {
          if (tasks.length === 0) return <EmptyState>You have no tasks yet.</EmptyState>;
          const today = todayISO();
          const shown = tasks.filter((t) => project === "all" || t.project_title === project);
          return (
            <div className="grid gap-4 md:grid-cols-3">
              {COLUMNS.map((col) => {
                const list = shown.filter((t) => t.status === col.status);
                return (
                  <section
                    key={col.status}
                    aria-label={col.title}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => dragging !== null && move(dragging, col.status)}
                    className="rounded-xl border border-line bg-white/60 p-3"
                  >
                    <h2 className="mb-3 flex items-center justify-between px-1 text-sm font-semibold text-charcoal">
                      {col.title} <Badge>{list.length}</Badge>
                    </h2>
                    <ul className="min-h-24 space-y-3">
                      {list.map((t) => (
                        <TaskCard key={t.id} t={t} today={today} saving={saving.includes(t.id)} onMove={move} onDrag={setDragging} />
                      ))}
                    </ul>
                  </section>
                );
              })}
            </div>
          );
        }}
      </Loaded>
    </>
  );
}

function TaskCard({
  t,
  today,
  saving,
  onMove,
  onDrag,
}: {
  t: Task;
  today: string;
  saving: boolean;
  onMove: (id: number, s: TaskStatus) => void;
  onDrag: (id: number | null) => void;
}) {
  const open = t.status !== "done";
  const overdue = open && !!t.due_date && t.due_date < today;
  const soon = open && !overdue && !!t.due_date && t.due_date <= todayISO(2);
  return (
    <li
      draggable={!saving}
      onDragStart={() => onDrag(t.id)}
      onDragEnd={() => onDrag(null)}
      aria-busy={saving}
      className={`cursor-grab rounded-lg border border-line bg-white p-3 shadow-sm active:cursor-grabbing ${!open ? "opacity-70" : "hover:border-gold"} ${saving ? "animate-pulse" : ""}`}
    >
      <p className={`text-sm font-medium ${!open ? "text-muted line-through" : "text-charcoal"}`}>{t.title}</p>
      <p className="mt-1 text-xs text-muted">
        {t.project_title}
        {t.role_type && ` · ${t.role_type}`}
      </p>
      <div className="mt-3 flex items-center justify-between gap-2">
        <span className="flex flex-wrap items-center gap-1 text-xs text-muted">
          {t.due_date ? `Due ${fmtDate(t.due_date)}` : "No due date"}
          {overdue && <Badge tone="bad">Overdue</Badge>}
          {soon && <Badge tone="warn">Soon</Badge>}
        </span>
        <select
          aria-label={`Status of ${t.title}`}
          value={t.status}
          disabled={saving}
          onChange={(e) => onMove(t.id, e.target.value as TaskStatus)}
          className="rounded-md border border-line bg-white px-1.5 py-1 text-xs focus:border-burgundy focus:outline-none"
        >
          {COLUMNS.map((c) => (
            <option key={c.status} value={c.status}>
              {c.title}
            </option>
          ))}
        </select>
      </div>
    </li>
  );
}
