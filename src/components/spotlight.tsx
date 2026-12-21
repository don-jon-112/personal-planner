"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { FolderKanban, Search } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { menuItems } from "@/config/menu";
import { usePermissions } from "@/hooks/use-permissions";
import { useProject } from "@/components/project-context";
import { useDocument } from "@/hooks/use-firestore";
import { cn } from "@/lib/utils";

/** Spotlight-like quick search: Ctrl/⌘ + K to jump to a page or switch project. */
export function Spotlight() {
  const router = useRouter();
  const { canView } = usePermissions();
  const { projects, activeProject, setActiveProjectId } = useProject();
  const { data: menuSettings } = useDocument<any>("appSettings", "menu");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((value) => !value);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (open) {
      setQuery("");
      setIndex(0);
    }
  }, [open]);

  const hidden: string[] = menuSettings?.hiddenMenus || [];
  const pages = menuItems
    .flatMap((item): any[] => item.children || [item])
    .filter((item: any) => item.href && !hidden.includes(item.href) && (!item.permissionKey || canView(item.permissionKey)))
    .map((item: any) => ({ id: item.href, label: item.name, group: "Halaman", Icon: item.icon || Search, run: () => router.push(item.href) }));
  const switches = projects
    .filter((project) => project.id !== activeProject?.id)
    .map((project) => ({ id: project.id, label: project.name, group: "Ganti project", Icon: FolderKanban, run: () => setActiveProjectId(project.id) }));

  const q = query.trim().toLowerCase();
  const results = [...pages, ...switches].filter((entry) => !q || entry.label.toLowerCase().includes(q));

  const choose = (entry?: (typeof results)[number]) => {
    if (!entry) return;
    setOpen(false);
    entry.run();
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Search"
        className="flex h-8 items-center gap-2 rounded-full bg-muted px-3 text-xs text-muted-foreground hover:text-foreground"
      >
        <Search className="h-3.5 w-3.5" />
        <span className="hidden md:inline">Search</span>
        <kbd className="hidden whitespace-nowrap font-sans xl:inline">Ctrl K</kbd>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent showCloseButton={false} className="gap-0 overflow-hidden p-0 sm:max-w-lg">
          <DialogTitle className="sr-only">Search</DialogTitle>
          <div className="flex items-center gap-3 border-b px-4">
            <Search className="h-5 w-5 text-muted-foreground" />
            <input
              autoFocus
              value={query}
              placeholder="Cari halaman atau project"
              className="h-14 w-full bg-transparent text-base outline-none placeholder:text-muted-foreground"
              onChange={(event) => {
                setQuery(event.target.value);
                setIndex(0);
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  setIndex((i) => Math.min(i + 1, results.length - 1));
                } else if (event.key === "ArrowUp") {
                  event.preventDefault();
                  setIndex((i) => Math.max(i - 1, 0));
                } else if (event.key === "Enter") {
                  event.preventDefault();
                  choose(results[index]);
                }
              }}
            />
          </div>
          <ul className="max-h-80 overflow-y-auto p-2">
            {results.map((entry, i) => (
              <li key={entry.id}>
                {(i === 0 || results[i - 1].group !== entry.group) && (
                  <p className="px-3 pb-1 pt-2 text-[11px] font-semibold text-muted-foreground">{entry.group}</p>
                )}
                <button
                  type="button"
                  ref={(node) => {
                    if (i === index) node?.scrollIntoView({ block: "nearest" });
                  }}
                  onMouseMove={() => setIndex(i)}
                  onClick={() => choose(entry)}
                  className={cn("flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm", i === index && "bg-primary text-primary-foreground")}
                >
                  <entry.Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{entry.label}</span>
                </button>
              </li>
            ))}
            {results.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted-foreground">Tidak ada hasil</li>}
          </ul>
        </DialogContent>
      </Dialog>
    </>
  );
}
