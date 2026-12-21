"use client";

import { useState } from "react";
import { ArchiveRestore, BookOpen, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useCollection } from "@/hooks/use-firestore";
import { useArchive } from "@/hooks/use-archive";
import { useProject } from "@/components/project-context";

/** Every archived epic and task of the active project, with restore. */
export function ArchiveDialog({ canEdit }: { canEdit: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="outline" onClick={() => setOpen(true)} className="h-9 text-xs">
        <BookOpen className="w-4 h-4 mr-1.5" />
        Archive
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] sm:max-w-2xl">
          {open && <ArchiveList canEdit={canEdit} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

// mounted only while the dialog is open, so the archive is loaded on demand
function ArchiveList({ canEdit }: { canEdit: boolean }) {
  const { activeProject, isItemInActiveProject } = useProject();
  const options = { projectId: activeProject?.id, enabled: Boolean(activeProject?.id), includeArchived: true };
  const { data: allTasks = [], isLoading } = useCollection<any>("timelineTasks", options);
  const { data: allEpics = [] } = useCollection<any>("timelineEpics", options);
  const { restoreTask, restoreEpic } = useArchive();
  const [view, setView] = useState<"tasks" | "epics">("tasks");
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const tasks = allTasks.filter((t: any) => isItemInActiveProject(t.projectId));
  const epics = allEpics.filter((e: any) => isItemInActiveProject(e.projectId));
  const epicById = new Map(epics.map((e: any) => [e.id, e]));
  const archivedTasks = tasks.filter((t: any) => t.archived || t.archivedWithEpic);
  const archivedEpics = epics.filter((e: any) => e.archived);

  const q = query.trim().toLowerCase();
  const items = (view === "tasks" ? archivedTasks : archivedEpics)
    .filter((item: any) => !q || (item.name || "").toLowerCase().includes(q))
    .sort((a: any, b: any) => (a.name || "").localeCompare(b.name || ""));

  const restore = async (item: any) => {
    setBusyId(item.id);
    try {
      await (view === "tasks" ? restoreTask(item.id) : restoreEpic(item.id, tasks));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>Archive</DialogTitle>
        <DialogDescription>Item yang di-archive tidak tampil di Task Plan, Timeline, maupun perhitungan.</DialogDescription>
      </DialogHeader>
      <div className="segmented">
        <button type="button" aria-pressed={view === "tasks"} onClick={() => setView("tasks")} className="px-4 py-1.5 text-sm font-medium">
          Task ({archivedTasks.length})
        </button>
        <button type="button" aria-pressed={view === "epics"} onClick={() => setView("epics")} className="px-4 py-1.5 text-sm font-medium">
          Epic ({archivedEpics.length})
        </button>
      </div>
      <div className="relative">
        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
        <Input type="search" placeholder="Cari nama..." className="pl-8" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      <ul className="max-h-[50vh] min-h-32 divide-y overflow-y-auto rounded-xl border">
        {items.map((item: any) => {
          const epic: any = view === "tasks" ? epicById.get(item.epicId) : null;
          const lockedByEpic = view === "tasks" && Boolean(epic?.archived);
          const count = view === "epics" ? tasks.filter((t: any) => t.epicId === item.id).length : 0;
          return (
            <li key={item.id} className="flex items-center gap-3 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{item.name}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {view === "tasks"
                    ? `${epic?.name || "Backlog"} · ${item.pic || "TBD"} · ${item.status || "TODO"}${lockedByEpic ? " · ikut epic yang di-archive" : ""}`
                    : `${count} task`}
                </p>
              </div>
              {canEdit && !lockedByEpic && (
                <Button type="button" variant="outline" size="sm" disabled={busyId === item.id} onClick={() => restore(item)}>
                  <ArchiveRestore className="w-3.5 h-3.5 mr-1" />
                  Restore
                </Button>
              )}
            </li>
          );
        })}
        {items.length === 0 && (
          <li className="px-3 py-8 text-center text-sm text-muted-foreground">{isLoading ? "Loading..." : "Belum ada yang di-archive"}</li>
        )}
      </ul>
    </>
  );
}
