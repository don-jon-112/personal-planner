"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 8;

/**
 * Epic picker: alphabetical and paginated. Rendered inline (not in a portal) so it stays
 * above the task dialog it lives in.
 */
export function EpicSelect({
  epics,
  value,
  onChange,
  emptyLabel,
  disabled,
}: {
  epics: { id: string; name?: string }[];
  value: string;
  onChange: (epicId: string) => void;
  emptyLabel: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const rootRef = useRef<HTMLDivElement>(null);

  const sorted = useMemo(
    () => [...epics].sort((a, b) => (a.name || "").localeCompare(b.name || "", undefined, { numeric: true, sensitivity: "base" })),
    [epics]
  );
  const totalPages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageItems = sorted.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const selected = sorted.find((e) => e.id === value);

  const toggle = () => {
    if (!open) {
      // open on the page that holds the current selection
      const index = sorted.findIndex((e) => e.id === value);
      setPage(index >= 0 ? Math.floor(index / PAGE_SIZE) + 1 : 1);
    }
    setOpen(!open);
  };

  useEffect(() => {
    if (!open) return;
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", closeOnOutsideClick);
    return () => document.removeEventListener("mousedown", closeOnOutsideClick);
  }, [open]);

  const choose = (epicId: string) => {
    onChange(epicId);
    setOpen(false);
  };

  const option = (id: string, label: string) => (
    <li key={id || "__none__"}>
      <button
        type="button"
        role="option"
        aria-selected={value === id}
        onClick={() => choose(id)}
        className={cn(
          "flex w-full items-center justify-between gap-2 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent hover:text-accent-foreground focus:bg-accent focus:outline-none",
          value === id && "font-semibold"
        )}
      >
        <span className="truncate">{label}</span>
        {value === id && <Check className="w-4 h-4 shrink-0 text-primary" />}
      </button>
    </li>
  );

  return (
    <div
      ref={rootRef}
      className="relative"
      onKeyDown={(event) => {
        // Escape closes only the list, not the whole dialog
        if (open && event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <button
        type="button"
        onClick={toggle}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={cn(
          "flex h-10 w-full items-center justify-between gap-2 rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring",
          disabled && "bg-muted text-muted-foreground cursor-not-allowed opacity-90"
        )}
      >
        <span className="truncate text-left">{selected?.name || emptyLabel}</span>
        <ChevronDown className="w-4 h-4 shrink-0 text-muted-foreground" />
      </button>

      {open && (
        <div className="absolute left-0 right-0 top-full z-20 mt-1 rounded-md border bg-popover p-1 text-popover-foreground shadow-md">
          <ul role="listbox">
            {option("", emptyLabel)}
            {pageItems.map((e) => option(e.id, e.name || "(no name)"))}
          </ul>
          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-2 border-t mt-1 pt-1 px-1 text-xs text-muted-foreground">
              <button
                type="button"
                aria-label="Previous page"
                onClick={() => setPage(currentPage - 1)}
                disabled={currentPage === 1}
                className="rounded p-1 hover:bg-accent disabled:opacity-40 disabled:pointer-events-none"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span>
                Page {currentPage} / {totalPages} · {sorted.length} epics
              </span>
              <button
                type="button"
                aria-label="Next page"
                onClick={() => setPage(currentPage + 1)}
                disabled={currentPage === totalPages}
                className="rounded p-1 hover:bg-accent disabled:opacity-40 disabled:pointer-events-none"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
