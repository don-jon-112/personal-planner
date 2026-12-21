"use client";

import React from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { TableRow, TableCell } from "@/components/ui/table";
import { GripVertical, MoreHorizontal, Calendar, Clock, AlertTriangle, FileText, UserCheck, RotateCcw, ClipboardCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { OverlapResult } from "@/lib/overlap-utils";
import { useConfirm } from "@/components/confirm-dialog-provider";
import { useTaskStatuses } from "@/hooks/use-task-statuses";

interface SortableTodoRowProps {
  archiveTask?: (id: string) => void;
  item: any;
  epics?: any[];
  pics?: any[];
  overlapInfo?: OverlapResult;
  handleEdit: (task: any) => void;
  deleteTask: (id: string) => void;
  onAssignToMe?: (task: any) => void;
  onSetInReview?: (task: any) => void;
  onBackToTodo?: (task: any) => void;
  isDragDisabled?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
}

function getPicColor(name: string, pics: any[] = []) {
  const pic = pics.find(p => p.name === name);
  if (pic && pic.color) return pic.color;

  if (!name || name === "TBD") return "#64748b";
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  const hue = Math.abs(hash) % 360;
  return `hsl(${hue}, 65%, 50%)`;
}

export const SortableTodoRow = React.memo(function SortableTodoRow({
  item,
  epics = [],
  pics = [],
  overlapInfo,
  handleEdit,
  deleteTask,
  archiveTask,
  onAssignToMe,
  onSetInReview,
  onBackToTodo,
  isDragDisabled,
  canEdit = true,
  canDelete = true,
}: SortableTodoRowProps) {
  const confirm = useConfirm();
  const { getStatusColor } = useTaskStatuses();
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: item.id, disabled: isDragDisabled });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 10 : 1,
    position: "relative" as const,
  };

  const epic = epics.find((e) => e.id === item.epicId);
  const epicName = epic?.name || item.epicName || "No Epic";

  const formattedStartDate =
    item.startDate && item.startDate !== "TBD"
      ? new Date(item.startDate).toLocaleDateString("en-GB", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        })
      : item.startDate || "TBD";

  const picColor = getPicColor(item.pic, pics);
  const hasOverlap = Boolean(overlapInfo?.hasOverlap);

  return (
    <TableRow
      ref={setNodeRef}
      style={style}
      className={cn(
        "hover:bg-muted/30 group bg-card cursor-pointer transition-colors",
        isDragging && "opacity-50 shadow-md bg-muted/40"
      )}
      onClick={() => handleEdit(item)}
    >
      <TableCell className="w-[40px] pl-3 pr-0" onClick={(e) => e.stopPropagation()}>
        {!isDragDisabled && (
          <button
            className="text-muted-foreground/60 opacity-40 group-hover:opacity-100 hover:text-foreground cursor-grab active:cursor-grabbing p-1 rounded hover:bg-muted transition-opacity"
            {...attributes}
            {...listeners}
            title="Drag to reorder"
          >
            <GripVertical className="w-4 h-4" />
          </button>
        )}
      </TableCell>

      <TableCell className="font-medium max-w-[200px] sm:max-w-[280px] md:max-w-[360px] truncate" title={item.name}>
        <div className="flex items-center gap-1.5 min-w-0">
          {hasOverlap && (
            <TooltipProvider delay={100}>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <span
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/40 hover:bg-amber-500/25 transition-colors shrink-0 cursor-help shadow-2xs select-none animate-pulse"
                      onClick={(e) => e.stopPropagation()}
                    />
                  }
                >
                  <span>!!</span>
                  <AlertTriangle className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                </TooltipTrigger>
                <TooltipContent side="right" align="start" className="z-[9999] p-3 max-w-[320px] bg-popover/95 backdrop-blur-sm border-amber-500/40 shadow-xl" onClick={(e) => e.stopPropagation()}>
                  <div className="space-y-1.5 text-xs">
                    <div className="flex items-center gap-1.5 font-bold text-amber-600 dark:text-amber-400">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      <span>Jadwal Overlap ({item.pic})</span>
                    </div>
                    <p className="text-muted-foreground text-[11px]">
                      PIC <strong>{item.pic}</strong> memiliki {overlapInfo?.overlappingTasks.length} task lain di rentang tanggal yang sama:
                    </p>
                    <div className="space-y-1 pt-1 border-t border-border/50 max-h-36 overflow-y-auto">
                      {overlapInfo?.overlappingTasks.map((ot) => (
                        <div key={ot.id} className="bg-muted/50 p-1.5 rounded text-[11px] border border-border/40">
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-semibold text-foreground truncate">{ot.name}</span>
                            <span className="text-[9px] px-1 py-0.2 rounded bg-primary/10 text-primary font-bold">{ot.epicName}</span>
                          </div>
                          <p className="text-[10px] text-muted-foreground mt-0.5">{ot.startDate} s/d {ot.endDateStr} ({ot.md} MD) • {ot.status}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          )}
          <span className="text-sm text-foreground font-semibold truncate">{item.name}</span>
          {Boolean(item.isOvertime || item.overtime) && (
            <span
              className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30 shrink-0 select-none"
              title="Overtime Task (Lembur - weekend & libur tidak di-skip)"
            >
              OT
            </span>
          )}
          {item.notes && item.notes.length > 0 && (
            <span
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-medium bg-muted/80 text-muted-foreground border border-border/70 shrink-0 select-none"
              title={`${item.notes.length} note(s) attached`}
            >
              <FileText className="w-3 h-3 text-primary" />
              <span>{item.notes.length}</span>
            </span>
          )}
        </div>
      </TableCell>

      <TableCell className="whitespace-nowrap">
        {epic ? (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-secondary text-secondary-foreground border border-border/50" title={epic.name}>
            {epic.name}
          </span>
        ) : (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
            Backlog
          </span>
        )}
      </TableCell>

      <TableCell>
        {item.pic ? (
          <span
            className="inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold text-white shadow-sm"
            style={{ backgroundColor: picColor }}
          >
            {item.pic}
          </span>
        ) : (
          <span className="text-xs text-muted-foreground italic">Unassigned</span>
        )}
      </TableCell>

      <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <Calendar className="w-3.5 h-3.5 opacity-70" />
          {formattedStartDate}
        </span>
      </TableCell>

      <TableCell className="whitespace-nowrap text-xs font-medium">
        <span className="inline-flex items-center gap-1 bg-muted/60 px-2 py-0.5 rounded">
          <Clock className="w-3 h-3 opacity-70" />
          {item.md || 1} MD
        </span>
      </TableCell>

      <TableCell className="whitespace-nowrap text-center w-[50px]">
        {item.priority !== undefined && item.priority !== null && item.priority !== "" ? (
          <span
            className="inline-flex items-center justify-center font-bold text-[11px] px-1.5 py-0.5 rounded font-mono bg-muted/80 text-foreground border border-border/60"
            title={`Priority ${item.priority}`}
          >
            P{item.priority}
          </span>
        ) : (
          <span className="text-xs text-muted-foreground/40">-</span>
        )}
      </TableCell>

      <TableCell className="whitespace-nowrap">
        {(() => {
          const color = getStatusColor(item.status);
          return (
            <span
              className="inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold uppercase tracking-wider"
              style={{
                backgroundColor: `${color}20`,
                color: color,
                border: `1px solid ${color}50`,
              }}
            >
              {item.status || "TODO"}
            </span>
          );
        })()}
      </TableCell>

      <TableCell className="w-[50px] text-right pr-4" onClick={(e) => e.stopPropagation()}>
        <DropdownMenu>
          <DropdownMenuTrigger className="opacity-0 group-hover:opacity-100 p-1.5 hover:bg-muted rounded-md text-muted-foreground hover:text-foreground transition-all">
            <MoreHorizontal className="w-4 h-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => handleEdit(item)}>
              {canEdit !== false ? "Edit Task" : "View Task Details"}
            </DropdownMenuItem>
            {onAssignToMe && (item.status === "TODO" || !item.pic || item.pic === "TBD") && (
              <DropdownMenuItem
                className="text-primary font-medium focus:text-primary cursor-pointer"
                onClick={() => onAssignToMe(item)}
              >
                <UserCheck className="w-4 h-4 mr-2" />
                <span>Assign To Me</span>
              </DropdownMenuItem>
            )}
            {(() => {
              const st = (item.status || "").trim().toUpperCase();
              const isOnProgress = st === "ON PROGRESS" || st === "IN PROGRESS";
              if (!isOnProgress) return null;
              return (
                <>
                  {onSetInReview && (
                    <DropdownMenuItem
                      className="text-purple-600 dark:text-purple-400 font-medium focus:text-purple-600 cursor-pointer"
                      onClick={() => onSetInReview(item)}
                    >
                      <ClipboardCheck className="w-4 h-4 mr-2" />
                      <span>IN REVIEW</span>
                    </DropdownMenuItem>
                  )}
                  {onBackToTodo && (
                    <DropdownMenuItem
                      className="text-amber-600 dark:text-amber-400 font-medium focus:text-amber-600 cursor-pointer"
                      onClick={() => onBackToTodo(item)}
                    >
                      <RotateCcw className="w-4 h-4 mr-2" />
                      <span>BACK TODO</span>
                    </DropdownMenuItem>
                  )}
                </>
              );
            })()}
            {canEdit !== false && (
              <DropdownMenuItem onClick={() => archiveTask?.(item.id)}>Archive</DropdownMenuItem>
            )}
            {canDelete !== false && (
              <DropdownMenuItem
                className="text-destructive focus:text-destructive"
                onClick={async () => {
                  const ok = await confirm({
                    title: "Delete Task?",
                    description: `Are you sure you want to delete task "${item.name}"?`,
                    confirmText: "Delete Task",
                    cancelText: "Cancel",
                    variant: "destructive",
                  });
                  if (ok) {
                    deleteTask(item.id);
                  }
                }}
              >
                Delete
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </TableCell>
    </TableRow>
  );
});
