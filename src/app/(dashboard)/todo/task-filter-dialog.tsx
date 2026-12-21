"use client";

import { useState } from "react";
import { Filter, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export interface FilterOption {
  value: string;
  label: string;
  color?: string;
}

export interface FilterGroup {
  title: string;
  options: FilterOption[];
  selected: string[];
  onToggle: (value: string) => void;
  onClear: () => void;
}

/** One column of the popup: its own search box and scroll area, so long lists don't grow the popup. */
function FilterColumn({ title, options, selected, onToggle, onClear }: FilterGroup) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const visible = q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options;

  return (
    <div className="flex min-w-0 flex-col rounded-lg border">
      <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
        <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
          {title}
          {selected.length > 0 && <span className="ml-1.5 text-primary">({selected.length})</span>}
        </span>
        {selected.length > 0 && (
          <button type="button" onClick={onClear} className="text-xs text-muted-foreground hover:text-destructive">
            Clear
          </button>
        )}
      </div>
      <div className="relative border-b p-2">
        <Search className="absolute left-4 top-4 h-4 w-4 text-muted-foreground" />
        <Input
          type="search"
          placeholder={`Search ${title.toLowerCase()}...`}
          className="h-8 pl-8 text-xs"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <ul className="h-40 overflow-y-auto p-1 sm:h-72">
        {visible.map((o) => (
          <li key={o.value}>
            <label className="flex cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent hover:text-accent-foreground">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
                checked={selected.includes(o.value)}
                onChange={() => onToggle(o.value)}
              />
              {o.color && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: o.color }} />}
              <span className="min-w-0 break-words">{o.label}</span>
            </label>
          </li>
        ))}
        {visible.length === 0 && <li className="px-2 py-3 text-center text-xs text-muted-foreground">No match</li>}
      </ul>
    </div>
  );
}

export function TaskFilterDialog({ groups }: { groups: FilterGroup[] }) {
  const [open, setOpen] = useState(false);
  const total = groups.reduce((sum, g) => sum + g.selected.length, 0);

  return (
    <>
      <Button type="button" variant="outline" onClick={() => setOpen(true)} className="shadow-xs w-full sm:w-auto h-9 text-xs">
        <Filter className="w-4 h-4 mr-1.5" />
        Filter {total > 0 && `(${total})`}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Filter Tasks</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1fr_1.6fr]">
            {groups.map((group) => (
              <FilterColumn key={group.title} {...group} />
            ))}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={total === 0} onClick={() => groups.forEach((g) => g.onClear())}>
              Clear all
            </Button>
            <Button type="button" onClick={() => setOpen(false)}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
