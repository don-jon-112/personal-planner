"use client";

import React, { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { Panel, PanelHeader, PanelTitle, PanelDescription, PanelContent } from "@/components/ui/panel";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { 
  Table, 
  TableBody, 
  TableCell, 
  TableHead, 
  TableHeader, 
  TableRow 
} from "@/components/ui/table";
import { Search, Plus, ArrowUpDown, Filter, CheckSquare, Layers, Upload, Lock, Eye, Database, Zap } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuCheckboxItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuGroup,
} from "@/components/ui/dropdown-menu";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { restrictToVerticalAxis } from '@dnd-kit/modifiers';

import { useCollection, useDeleteDocument, useUpdateBatch, useUpdateDocument, useAddDocument } from "@/hooks/use-firestore";
import { useConfirm } from "@/components/confirm-dialog-provider";
import { useAuth } from "@/components/auth-context";
import { serverTimestamp } from "firebase/firestore";
import { TaskDialog } from "../timeline/task-dialog";
import { EpicDialog } from "../timeline/epic-dialog";
import { AssignToMeDialog } from "@/components/assign-to-me-dialog";
import dynamic from "next/dynamic";

const ImportDialog = dynamic(
  () => import("./import-dialog").then((m) => m.ImportDialog),
  { ssr: false }
);
import { SortableTodoRow } from "./sortable-todo-row";
import { SortableEpicRow } from "./sortable-epic-row";
import { computeAllTaskOverlaps } from "@/lib/overlap-utils";
import { useProject } from "@/components/project-context";
import { useTaskStatuses } from "@/hooks/use-task-statuses";
import { DataTablePagination } from "@/components/ui/pagination";
import { usePermissions } from "@/hooks/use-permissions";
import { fetchCachedTimelineData, saveProjectCacheToRedis, appendAssignmentLogToRedis } from "@/lib/cache-client";

export default function TodoPage() {
  const [activeTab, setActiveTab] = useState<"tasks" | "epics">("tasks");
  const { projects, activeProject, isItemInActiveProject, isLoading: isProjectsLoading } = useProject();
  const { canView, canEdit, canDelete } = usePermissions();
  const { currentUser, isSuperAdmin } = useAuth();
  const confirm = useConfirm();

  const hasView = canView("todo");
  const hasEdit = canEdit("todo");
  const hasDelete = canDelete("todo");

  // Firestore Collections (Scoped to Active Project)
  const { data: tasks = [], isLoading: isTasksLoading } = useCollection<any>("timelineTasks", {
    projectId: activeProject?.id,
    enabled: Boolean(activeProject?.id),
  });
  const { data: epics = [], isLoading: isEpicsLoading } = useCollection<any>("timelineEpics", {
    projectId: activeProject?.id,
    enabled: Boolean(activeProject?.id),
  });
  const { data: pics = [] } = useCollection<any>("timelinePics", {
    projectId: activeProject?.id,
    enabled: Boolean(activeProject?.id),
  });
  const { data: holidays = [] } = useCollection<any>("timelineHolidays");
  const { statuses: taskStatuses, isCompletedStatus } = useTaskStatuses();

  const activeTasks = useMemo(() => {
    return tasks.filter((t: any) => isItemInActiveProject(t.projectId));
  }, [tasks, isItemInActiveProject]);

  const activeEpics = useMemo(() => {
    return epics.filter((e: any) => isItemInActiveProject(e.projectId));
  }, [epics, isItemInActiveProject]);

  const activePics = useMemo(() => {
    return pics.filter((p: any) => isItemInActiveProject(p.projectId));
  }, [pics, isItemInActiveProject]);

  // Alphabetically sorted epics for filter dropdown
  const sortedEpicsForFilter = useMemo(() => {
    return [...activeEpics].sort((a, b) =>
      (a.name || "").localeCompare(b.name || "", undefined, { sensitivity: "base" })
    );
  }, [activeEpics]);

  // Alphabetically sorted PICs for filter dropdown
  const sortedPicsForFilter = useMemo(() => {
    return [...activePics].sort((a, b) =>
      (a.name || "").localeCompare(b.name || "", undefined, { sensitivity: "base" })
    );
  }, [activePics]);

  const overlapMap = useMemo(() => {
    return computeAllTaskOverlaps(activeTasks, holidays, activeEpics);
  }, [activeTasks, holidays, activeEpics]);

  const { mutate: deleteTask } = useDeleteDocument("timelineTasks");
  const { mutate: batchUpdateTasks } = useUpdateBatch("timelineTasks");
  const { mutateAsync: updateTaskDoc } = useUpdateDocument("timelineTasks");
  const { mutateAsync: addAssignmentLog } = useAddDocument("assignmentLogs");

  const { mutate: deleteEpic } = useDeleteDocument("timelineEpics");
  const { mutate: batchUpdateEpics } = useUpdateBatch("timelineEpics");

  // Local state for optimistic drag & drop
  const [localTasks, setLocalTasks] = useState<any[]>([]);
  const [localEpics, setLocalEpics] = useState<any[]>([]);

  // Dialog states
  const [editingTask, setEditingTask] = useState<any>(null);
  const [isTaskDialogOpen, setIsTaskDialogOpen] = useState(false);
  const [assignToMeTask, setAssignToMeTask] = useState<any>(null);

  const handleAssignSuccess = (updatedTask: any) => {
    setLocalTasks((prev) => {
      const nextTasks = prev.map((t) => (t.id === updatedTask.id ? { ...t, ...updatedTask } : t));
      const projectId = activeProject?.id || "_global_";
      saveProjectCacheToRedis(projectId, {
        tasks: nextTasks,
        epics: localEpics,
      }).catch(console.warn);
      return nextTasks;
    });
    setAssignToMeTask(null);
  };

  const handleSetInReview = async (task: any) => {
    const taskId = task.id || task._id || task.taskId;
    if (!taskId) return;
    const oldStatus = task.status || "ON PROGRESS";

    try {
      const updatedData = {
        status: "IN REVIEW",
        updatedAt: serverTimestamp(),
      };

      await updateTaskDoc({
        id: taskId,
        data: updatedData,
      });

      // Audit log in assignmentLogs & Redis
      if (oldStatus !== "IN REVIEW") {
        try {
          const epic = activeEpics.find((e: any) => e.id === task.epicId);
          const currentUserName = currentUser?.name || currentUser?.username || "User";
          const projectId = task.projectId || activeProject?.id || "_global_";

          const logPayload = {
            category: "task" as const,
            action: "STATUS_CHANGE",
            taskId: taskId,
            taskName: task.name || "Untitled Task",
            epicId: task.epicId || null,
            epicName: epic?.name || "-",
            projectId: projectId,
            projectName: activeProject?.name || "Global / Shared",
            userId: currentUser?.id || "unknown",
            username: currentUser?.username || "-",
            userName: currentUserName,
            previousStatus: oldStatus,
            status: "IN REVIEW",
            previousPic: task.pic || "-",
            md: task.md,
            startDate: task.startDate,
            endDate: task.endDate,
            details: `Mengubah status task dari "${oldStatus}" menjadi "IN REVIEW"`,
            changes: [
              {
                field: "status",
                label: "Status Task",
                oldValue: oldStatus,
                newValue: "IN REVIEW",
              },
            ],
            claimedAt: serverTimestamp(),
            timestamp: new Date().toISOString(),
          };

          const newLogDoc = await addAssignmentLog(logPayload);
          appendAssignmentLogToRedis({
            ...logPayload,
            id: (newLogDoc as any)?.id || `log-${Date.now()}`,
          }).catch(console.warn);
        } catch (logErr) {
          console.warn("Failed to create set in review audit log:", logErr);
        }
      }

      // Optimistic update local tasks & Redis cache
      setLocalTasks((prev) => {
        const nextTasks = prev.map((t) => (t.id === taskId ? { ...t, ...updatedData } : t));
        const projectId = activeProject?.id || "_global_";
        saveProjectCacheToRedis(projectId, {
          tasks: nextTasks,
          epics: localEpics,
        }).catch(console.warn);
        return nextTasks;
      });
    } catch (e) {
      console.error("Failed to set task status to IN REVIEW:", e);
    }
  };

  const handleBackToTodo = async (task: any) => {
    const taskId = task.id || task._id || task.taskId;
    if (!taskId) return;

    const ok = await confirm({
      title: "Kembalikan ke TODO?",
      description: `Apakah Anda yakin ingin mengembalikan task "${task.name}" ke status TODO? PIC dan Start Date akan direset menjadi TBD.`,
      confirmText: "Ya, Kembalikan ke TODO",
      cancelText: "Batal",
      variant: "default",
    });
    if (!ok) return;

    try {
      const updatedData = {
        status: "TODO",
        pic: "TBD",
        startDate: "TBD",
        endDate: "",
        updatedAt: serverTimestamp(),
      };

      await updateTaskDoc({
        id: taskId,
        data: updatedData,
      });

      // Audit log in assignmentLogs & Redis
      try {
        const epic = activeEpics.find((e: any) => e.id === task.epicId);
        const logPayload = {
          category: "task" as const,
          taskId: taskId,
          taskName: task.name || "Untitled Task",
          epicId: task.epicId || null,
          epicName: epic?.name || "-",
          projectId: task.projectId || activeProject?.id || "_global_",
          projectName: activeProject?.name || "Global / Shared",
          userId: currentUser?.id || "unknown",
          username: currentUser?.username || "-",
          userName: currentUser?.name || currentUser?.username || "User",
          action: "BACK_TODO",
          previousStatus: task.status || "ON PROGRESS",
          previousPic: task.pic || "-",
          previousStartDate: task.startDate || "-",
          status: "TODO",
          pic: "TBD",
          startDate: "TBD",
          details: `Mengembalikan task "${task.name || "Untitled"}" ke TODO`,
          changes: [
            { field: "status", label: "Status Task", oldValue: task.status || "ON PROGRESS", newValue: "TODO" },
            { field: "pic", label: "PIC", oldValue: task.pic || "-", newValue: "TBD" },
          ],
          claimedAt: serverTimestamp(),
          timestamp: new Date().toISOString(),
        };

        const newLogDoc = await addAssignmentLog(logPayload);
        appendAssignmentLogToRedis({
          ...logPayload,
          id: (newLogDoc as any)?.id || `log-${Date.now()}`,
        }).catch(console.warn);
      } catch (logErr) {
        console.warn("Failed to create assignment log:", logErr);
      }

      // Optimistic update local tasks & Redis cache
      setLocalTasks((prev) => {
        const nextTasks = prev.map((t) => (t.id === taskId ? { ...t, ...updatedData } : t));
        const projectId = activeProject?.id || "_global_";
        saveProjectCacheToRedis(projectId, {
          tasks: nextTasks,
          epics: localEpics,
        }).catch(console.warn);
        return nextTasks;
      });
    } catch (e) {
      console.error("Failed to reset task to TODO:", e);
    }
  };

  const [editingEpic, setEditingEpic] = useState<any>(null);
  const [isEpicDialogOpen, setIsEpicDialogOpen] = useState(false);

  const [isImportDialogOpen, setIsImportDialogOpen] = useState(false);

  // Filter & Search states
  const [taskSearchQuery, setTaskSearchQuery] = useState("");
  const [epicSearchQuery, setEpicSearchQuery] = useState("");
  const [statusFilters, setStatusFilters] = useState<string[]>([]);
  const [picFilters, setPicFilters] = useState<string[]>([]);
  const [epicFilters, setEpicFilters] = useState<string[]>([]);

  // Sorting state
  const [taskSortConfig, setTaskSortConfig] = useState<{ key: string; direction: "asc" | "desc" } | null>(null);
  const [epicSortConfig, setEpicSortConfig] = useState<{ key: string; direction: "asc" | "desc" } | null>(null);

  // Pagination states
  const [taskPage, setTaskPage] = useState(1);
  const [taskPageSize, setTaskPageSize] = useState(10);

  const [epicPage, setEpicPage] = useState(1);
  const [epicPageSize, setEpicPageSize] = useState(10);

  // Viewer-first Redis caching logic & Editor auto-sync
  const [cacheSource, setCacheSource] = useState<"redis" | "firebase" | "loading">("loading");
  const hasInitialLoadedRef = useRef(false);

  // Fetch cache for viewers on mount / activeProject change
  useEffect(() => {
    if (hasEdit) {
      setCacheSource("firebase");
      return;
    }

    let isMounted = true;
    setCacheSource("loading");

    async function loadViewerData() {
      if (!activeProject?.id) {
        return;
      }
      const projectId = activeProject.id;
      const cached = await fetchCachedTimelineData(projectId);
      if (!isMounted) return;

      const hasTasks = Array.isArray(cached.tasks) && cached.tasks.length > 0;
      const hasEpics = Array.isArray(cached.epics) && cached.epics.length > 0;

      if (cached.source === "redis" && (hasTasks || hasEpics)) {
        const scopedTasks = (cached.tasks || []).filter((t: any) => isItemInActiveProject(t.projectId));
        const scopedEpics = (cached.epics || []).filter((e: any) => isItemInActiveProject(e.projectId));
        setLocalEpics(scopedEpics);
        setLocalTasks(scopedTasks);
        setCacheSource("redis");
      } else {
        // Fallback to Firebase
        setCacheSource("firebase");
        setLocalTasks(activeTasks);
        setLocalEpics(activeEpics);
      }
    }

    loadViewerData();

    return () => {
      isMounted = false;
    };
  }, [hasEdit, activeProject?.id]);

  // Sync firestore collections to local state (scoped to active project)
  useEffect(() => {
    if (!hasEdit && cacheSource === "redis") return;
    setLocalTasks(activeTasks);
  }, [activeTasks, hasEdit, cacheSource]);

  useEffect(() => {
    if (!hasEdit && cacheSource === "redis") return;
    setLocalEpics(activeEpics);
  }, [activeEpics, hasEdit, cacheSource]);

  // Track initial load completion for editors
  useEffect(() => {
    if (hasEdit && !isTasksLoading && !isEpicsLoading && (tasks.length > 0 || epics.length > 0)) {
      hasInitialLoadedRef.current = true;
    }
  }, [hasEdit, isTasksLoading, isEpicsLoading, tasks.length, epics.length]);

  // Auto-sync edits to Redis in online mode whenever tasks or epics change after initial load
  useEffect(() => {
    if (!hasEdit) return;
    if (!hasInitialLoadedRef.current) return;
    if (isTasksLoading || isEpicsLoading) return;

    const timer = setTimeout(() => {
      const projectId = activeProject?.id || "_global_";
      saveProjectCacheToRedis(projectId, {
        tasks: localTasks,
        epics: localEpics,
        pics: activePics,
        statuses: taskStatuses,
      });
    }, 1200);

    return () => clearTimeout(timer);
  }, [localTasks, localEpics, activePics, taskStatuses, hasEdit, isTasksLoading, isEpicsLoading, activeProject?.id]);

  // Reset pages to 1 when search, filters, sorting, or page size change
  useEffect(() => {
    setTaskPage(1);
  }, [taskSearchQuery, statusFilters, picFilters, epicFilters, taskSortConfig, taskPageSize]);

  useEffect(() => {
    setEpicPage(1);
  }, [epicSearchQuery, epicSortConfig, epicPageSize]);

  // Switching project: page numbers and filters belong to the previous project. Without this, staying on
  // page 2+ and switching to a project with fewer epics/tasks showed an empty table until a refresh.
  useEffect(() => {
    setTaskPage(1);
    setEpicPage(1);
    setStatusFilters([]);
    setPicFilters([]);
    setEpicFilters([]);
  }, [activeProject?.id]);

  const toggleStatusFilter = (status: string) => {
    setStatusFilters((prev) =>
      prev.includes(status) ? prev.filter((s) => s !== status) : [...prev, status]
    );
  };

  const togglePicFilter = (pic: string) => {
    setPicFilters((prev) =>
      prev.includes(pic) ? prev.filter((p) => p !== pic) : [...prev, pic]
    );
  };

  const toggleEpicFilter = (epicId: string) => {
    setEpicFilters((prev) =>
      prev.includes(epicId) ? prev.filter((e) => e !== epicId) : [...prev, epicId]
    );
  };

  const requestTaskSort = (key: string) => {
    let direction: "asc" | "desc" = "asc";
    if (taskSortConfig && taskSortConfig.key === key && taskSortConfig.direction === "asc") {
      direction = "desc";
    }
    setTaskSortConfig({ key, direction });
  };

  const requestEpicSort = (key: string) => {
    let direction: "asc" | "desc" = "asc";
    if (epicSortConfig && epicSortConfig.key === key && epicSortConfig.direction === "asc") {
      direction = "desc";
    }
    setEpicSortConfig({ key, direction });
  };

  // Filtered & Sorted Tasks
  const processedTasks = useMemo(() => {
    let list = [...localTasks];

    // Search filter
    if (taskSearchQuery.trim().length >= 3) {
      const q = taskSearchQuery.toLowerCase().trim();
      list = list.filter((t) => {
        const name = (t.name || "").toLowerCase();
        const pic = (t.pic || "").toLowerCase();
        const epicName = (activeEpics.find((e) => e.id === t.epicId)?.name || "").toLowerCase();
        return name.includes(q) || pic.includes(q) || epicName.includes(q);
      });
    }

    // Status filter
    if (statusFilters.length > 0) {
      list = list.filter((t) => {
        const s = String(t.status || "TODO").toUpperCase();
        return statusFilters.includes(s);
      });
    }

    // PIC filter
    if (picFilters.length > 0) {
      list = list.filter((t) => picFilters.includes(t.pic || ""));
    }

    // Epic filter
    if (epicFilters.length > 0) {
      list = list.filter((t) => {
        if (epicFilters.includes("BACKLOG") && (!t.epicId || t.epicId === "")) return true;
        return epicFilters.includes(t.epicId || "");
      });
    }

    // Sort
    if (taskSortConfig !== null) {
      list.sort((a, b) => {
        let aVal = a[taskSortConfig.key] || "";
        let bVal = b[taskSortConfig.key] || "";

        if (taskSortConfig.key === "epic") {
          aVal = activeEpics.find((e) => e.id === a.epicId)?.name || "";
          bVal = activeEpics.find((e) => e.id === b.epicId)?.name || "";
        } else if (taskSortConfig.key === "md") {
          aVal = Number(a.md) || 0;
          bVal = Number(b.md) || 0;
        } else if (taskSortConfig.key === "priority") {
          aVal = a.priority !== undefined && a.priority !== null && a.priority !== "" ? Number(a.priority) : 999999;
          bVal = b.priority !== undefined && b.priority !== null && b.priority !== "" ? Number(b.priority) : 999999;
        }

        if (aVal < bVal) return taskSortConfig.direction === "asc" ? -1 : 1;
        if (aVal > bVal) return taskSortConfig.direction === "asc" ? 1 : -1;
        return 0;
      });
    } else {
      // Default sort: Group tasks by Epic position first, then by task order (Backlog / No Epic at bottom)
      const epicOrderMap = new Map<string, number>();
      activeEpics.forEach((epic, idx) => {
        epicOrderMap.set(epic.id, epic.order ?? idx);
      });

      list.sort((a, b) => {
        const epicRankA = a.epicId ? (epicOrderMap.get(a.epicId) ?? 999998) : 999999;
        const epicRankB = b.epicId ? (epicOrderMap.get(b.epicId) ?? 999998) : 999999;

        if (epicRankA !== epicRankB) {
          return epicRankA - epicRankB;
        }

        const orderA = a.order ?? a.orderIndex ?? Date.now();
        const orderB = b.order ?? b.orderIndex ?? Date.now();
        return orderA - orderB;
      });
    }

    return list;
  }, [localTasks, activeEpics, taskSearchQuery, statusFilters, picFilters, epicFilters, taskSortConfig]);

  // Filtered & Sorted Epics
  const processedEpics = useMemo(() => {
    let list = [...localEpics];
    const currentTasks = localTasks.length > 0 ? localTasks : activeTasks;

    if (epicSearchQuery.trim().length >= 3) {
      const q = epicSearchQuery.toLowerCase().trim();
      list = list.filter((e) => (e.name || "").toLowerCase().includes(q));
    }

    if (epicSortConfig !== null) {
      list.sort((a, b) => {
        let aVal: any = a[epicSortConfig.key] || "";
        let bVal: any = b[epicSortConfig.key] || "";

        if (epicSortConfig.key === "taskCount") {
          aVal = currentTasks.filter((t) => t.epicId === a.id).length;
          bVal = currentTasks.filter((t) => t.epicId === b.id).length;
        } else if (epicSortConfig.key === "totalMd") {
          aVal = currentTasks.filter((t) => t.epicId === a.id).reduce((sum, t) => sum + (Number(t.md) || 0), 0);
          bVal = currentTasks.filter((t) => t.epicId === b.id).reduce((sum, t) => sum + (Number(t.md) || 0), 0);
        } else if (epicSortConfig.key === "progress") {
          const aTasks = currentTasks.filter((t) => t.epicId === a.id);
          const bTasks = currentTasks.filter((t) => t.epicId === b.id);
          const aDone = aTasks.filter((t) => isCompletedStatus(t.status)).length;
          const bDone = bTasks.filter((t) => isCompletedStatus(t.status)).length;
          aVal = aTasks.length > 0 ? aDone / aTasks.length : 0;
          bVal = bTasks.length > 0 ? bDone / bTasks.length : 0;
        } else if (epicSortConfig.key === "status") {
          const aTasks = currentTasks.filter((t) => t.epicId === a.id);
          const bTasks = currentTasks.filter((t) => t.epicId === b.id);
          const aDone = aTasks.length > 0 && aTasks.filter((t) => isCompletedStatus(t.status)).length === aTasks.length;
          const bDone = bTasks.length > 0 && bTasks.filter((t) => isCompletedStatus(t.status)).length === bTasks.length;
          aVal = aDone ? "DONE" : aTasks.length > 0 ? "ON PROGRESS" : "NO TASKS";
          bVal = bDone ? "DONE" : bTasks.length > 0 ? "ON PROGRESS" : "NO TASKS";
        }

        if (aVal < bVal) return epicSortConfig.direction === "asc" ? -1 : 1;
        if (aVal > bVal) return epicSortConfig.direction === "asc" ? 1 : -1;
        return 0;
      });
    } else {
      list.sort((a, b) => {
        const orderA = a.order ?? Date.now();
        const orderB = b.order ?? Date.now();
        return orderA - orderB;
      });
    }

    return list;
  }, [localEpics, localTasks, activeTasks, epicSearchQuery, epicSortConfig]);

  // Paginated Tasks & Epics
  // never slice past the last page (e.g. the last row of the last page was deleted)
  const paginatedTasks = useMemo(() => {
    const page = Math.min(taskPage, Math.max(1, Math.ceil(processedTasks.length / taskPageSize)));
    const start = (page - 1) * taskPageSize;
    return processedTasks.slice(start, start + taskPageSize);
  }, [processedTasks, taskPage, taskPageSize]);

  const paginatedEpics = useMemo(() => {
    const page = Math.min(epicPage, Math.max(1, Math.ceil(processedEpics.length / epicPageSize)));
    const start = (page - 1) * epicPageSize;
    return processedEpics.slice(start, start + epicPageSize);
  }, [processedEpics, epicPage, epicPageSize]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const handleTaskDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      const oldIndex = processedTasks.findIndex((t) => t.id === active.id);
      const newIndex = processedTasks.findIndex((t) => t.id === over.id);
      const newOrder = arrayMove(processedTasks, oldIndex, newIndex);
      setLocalTasks(newOrder);

      const updates = newOrder.map((item, index) => ({
        id: item.id,
        data: { order: index * 1000 },
      }));
      batchUpdateTasks(updates);
    }
  };

  const handleEpicDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      const oldIndex = processedEpics.findIndex((e) => e.id === active.id);
      const newIndex = processedEpics.findIndex((e) => e.id === over.id);
      const newOrder = arrayMove(processedEpics, oldIndex, newIndex);
      setLocalEpics(newOrder);

      const updates = newOrder.map((item, index) => ({
        id: item.id,
        data: { order: index * 1000 },
      }));
      batchUpdateEpics(updates);
    }
  };

  const handleEditTask = (task: any) => {
    setEditingTask(task);
    setIsTaskDialogOpen(true);
  };

  const handleCreateTask = () => {
    setEditingTask(null);
    setIsTaskDialogOpen(true);
  };

  const handleEditEpic = (epic: any) => {
    setEditingEpic(epic);
    setIsEpicDialogOpen(true);
  };

  const handleCreateEpic = () => {
    setEditingEpic(null);
    setIsEpicDialogOpen(true);
  };

  const totalFilterCount = statusFilters.length + picFilters.length + epicFilters.length;
  const isTaskDragDisabled = taskSortConfig !== null || !hasEdit;
  const isEpicDragDisabled = epicSortConfig !== null || !hasEdit;

  // Check if non-admin user has no assigned projects
  if (!isSuperAdmin && !isProjectsLoading && projects.length === 0) {
    return (
      <div className="max-w-2xl mx-auto my-12 p-8 rounded-2xl border border-dashed border-border bg-card text-center shadow-xs">
        <div className="w-12 h-12 rounded-xl bg-primary/10 text-primary flex items-center justify-center mx-auto mb-3">
          <Layers className="w-6 h-6" />
        </div>
        <h2 className="text-xl font-bold tracking-tight">No Assigned Projects</h2>
        <p className="text-sm text-muted-foreground mt-2 leading-relaxed">
          You are currently not assigned to any project workspaces. Please contact your administrator to grant you access to one or more projects.
        </p>
      </div>
    );
  }

  if (!hasView) {
    return (
      <div className="flex-1 flex items-center justify-center p-6">
        <Panel className="max-w-md text-center p-8 border-destructive/30 bg-destructive/5">
          <div className="w-12 h-12 rounded-full bg-destructive/10 text-destructive flex items-center justify-center mx-auto mb-3">
            <Lock className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold text-foreground mb-1">Access Restricted</h2>
          <p className="text-xs text-muted-foreground">
            You do not have permission to view Task Plan in this project.
          </p>
        </Panel>
      </div>
    );
  }

  return (
    <Panel className="h-full border-t-4 border-t-primary flex flex-col">
      {/* Header */}
      <PanelHeader className="flex flex-col sm:flex-row items-start justify-between border-b-0 pb-1 gap-4">
        <div className="w-full sm:w-auto">
          <PanelTitle className="text-2xl font-bold text-secondary-foreground flex items-center gap-2 flex-wrap">
            <CheckSquare className="w-6 h-6 text-primary" /> Task Plan
            {!hasEdit && (
              <>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 ml-2">
                  <Eye className="w-3 h-3" />
                  Watch Only
                </span>
                <span
                  className={cn(
                    "inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border ml-1.5 transition-colors",
                    cacheSource === "redis"
                      ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                      : "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/30"
                  )}
                  title={cacheSource === "redis" ? "Data dimuat dari Redis Fast Cache" : "Data dimuat dari Firebase Cloud"}
                >
                  {cacheSource === "redis" ? (
                    <>
                      <Zap className="w-3 h-3 text-emerald-500" />
                      Redis Cache
                    </>
                  ) : (
                    <>
                      <Database className="w-3 h-3 text-blue-500" />
                      Firebase
                    </>
                  )}
                </span>
              </>
            )}
          </PanelTitle>
          <PanelDescription className="mt-1">
            Manage tasks, backlogs, and epic breakdown for {activeProject?.name || "this project"}.
          </PanelDescription>
        </div>
      </PanelHeader>

      {/* Dialogs */}
      <EpicDialog
        open={isEpicDialogOpen}
        onOpenChange={setIsEpicDialogOpen}
        epicToEdit={editingEpic}
        readOnly={!hasEdit}
        onSelectTask={(task) => {
          setEditingTask(task);
          setIsTaskDialogOpen(true);
        }}
      />
      <TaskDialog
        open={isTaskDialogOpen}
        onOpenChange={setIsTaskDialogOpen}
        taskToEdit={editingTask}
        readOnly={!hasEdit}
      />
      <ImportDialog
        open={isImportDialogOpen}
        onOpenChange={setIsImportDialogOpen}
      />
      <AssignToMeDialog
        open={!!assignToMeTask}
        onOpenChange={(open) => !open && setAssignToMeTask(null)}
        task={assignToMeTask}
        onSuccess={handleAssignSuccess}
      />

      <PanelContent className="space-y-5 flex-1 overflow-auto">
        {/* Navigation Tabs */}
        <div className="flex items-center gap-2 border-b pb-3">
          <button
            type="button"
            onClick={() => setActiveTab("tasks")}
            className={cn(
              "flex items-center gap-2 px-4 py-2 rounded-lg font-semibold text-sm transition-all duration-150",
              activeTab === "tasks"
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground hover:bg-muted/60"
            )}
          >
            <CheckSquare className="w-4 h-4" />
            <span>Task List</span>
            <span
              className={cn(
                "px-2 py-0.5 rounded-full text-xs font-bold",
                activeTab === "tasks"
                  ? "bg-primary-foreground/20 text-primary-foreground"
                  : "bg-muted text-muted-foreground"
              )}
            >
              {activeTasks.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("epics")}
            className={cn(
              "flex items-center gap-2 px-4 py-2 rounded-lg font-semibold text-sm transition-all duration-150",
              activeTab === "epics"
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground hover:bg-muted/60"
            )}
          >
            <Layers className="w-4 h-4" />
            <span>Epic List</span>
            <span
              className={cn(
                "px-2 py-0.5 rounded-full text-xs font-bold",
                activeTab === "epics"
                  ? "bg-primary-foreground/20 text-primary-foreground"
                  : "bg-muted text-muted-foreground"
              )}
            >
              {activeEpics.length}
            </span>
          </button>
        </div>

        {/* Tab 1: Task List */}
        {activeTab === "tasks" && (
          <div className="space-y-4">
            {/* Search & Filter Toolbar */}
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div className="relative w-full max-w-sm">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  type="search"
                  placeholder="Search task, epic, or PIC (min. 3 chars)..."
                  className="pl-8 bg-muted/40 border-border"
                  value={taskSearchQuery}
                  onChange={(e) => setTaskSearchQuery(e.target.value)}
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <DropdownMenu>
                  <DropdownMenuTrigger className="inline-flex items-center justify-center whitespace-nowrap font-medium transition-colors border border-input bg-background shadow-sm hover:bg-accent hover:text-accent-foreground h-9 rounded-md px-3 text-xs w-full sm:w-auto">
                    <Filter className="w-4 h-4 mr-2" />
                    Filter {totalFilterCount > 0 && `(${totalFilterCount})`}
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-64">
                    <DropdownMenuGroup>
                      <DropdownMenuLabel>Filter by Status</DropdownMenuLabel>
                      {taskStatuses.map((st) => (
                        <DropdownMenuCheckboxItem
                          key={st.id}
                          checked={statusFilters.includes(st.name)}
                          onCheckedChange={() => toggleStatusFilter(st.name)}
                        >
                          <span className="w-2 h-2 rounded-full mr-2 shrink-0" style={{ backgroundColor: st.color }} />
                          {st.name}
                        </DropdownMenuCheckboxItem>
                      ))}
                    </DropdownMenuGroup>

                    {sortedPicsForFilter.length > 0 && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuGroup>
                          <DropdownMenuLabel>Filter by PIC</DropdownMenuLabel>
                          {sortedPicsForFilter.map((pic) => (
                            <DropdownMenuCheckboxItem
                              key={pic.id}
                              checked={picFilters.includes(pic.name)}
                              onCheckedChange={() => togglePicFilter(pic.name)}
                            >
                              {pic.name}
                            </DropdownMenuCheckboxItem>
                          ))}
                        </DropdownMenuGroup>
                      </>
                    )}

                    {sortedEpicsForFilter.length > 0 && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuGroup>
                          <DropdownMenuLabel>Filter by Epic</DropdownMenuLabel>
                          <DropdownMenuCheckboxItem
                            checked={epicFilters.includes("BACKLOG")}
                            onCheckedChange={() => toggleEpicFilter("BACKLOG")}
                          >
                            Backlog (No Epic)
                          </DropdownMenuCheckboxItem>
                          {sortedEpicsForFilter.map((epic) => (
                            <DropdownMenuCheckboxItem
                              key={epic.id}
                              checked={epicFilters.includes(epic.id)}
                              onCheckedChange={() => toggleEpicFilter(epic.id)}
                            >
                              {epic.name}
                            </DropdownMenuCheckboxItem>
                          ))}
                        </DropdownMenuGroup>
                      </>
                    )}

                    {totalFilterCount > 0 && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          className="text-xs text-destructive text-center justify-center cursor-pointer"
                          onClick={() => {
                            setStatusFilters([]);
                            setPicFilters([]);
                            setEpicFilters([]);
                          }}
                        >
                          Clear all filters
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>

                {hasEdit && (
                  <Button 
                    type="button" 
                    variant="outline" 
                    onClick={() => setIsImportDialogOpen(true)} 
                    className="shadow-xs w-full sm:w-auto h-9 text-xs"
                  >
                    <Upload className="w-4 h-4 mr-1.5" />
                    Import Data
                  </Button>
                )}

                {hasEdit && (
                  <Button onClick={handleCreateTask} className="shadow-sm w-full sm:w-auto h-9 text-xs">
                    <Plus className="w-4 h-4 mr-1.5" />
                    New Task
                  </Button>
                )}
              </div>
            </div>

            {/* Task Table */}
            <div className="border border-border/60 rounded-lg overflow-hidden bg-card shadow-sm">
              <Table>
                <TableHeader className="bg-muted/40">
                  <TableRow>
                    <TableHead className="w-[40px] pl-3"></TableHead>
                    <TableHead
                      onClick={() => requestTaskSort("name")}
                      className="cursor-pointer hover:bg-muted/60 transition-colors"
                    >
                      <div className="flex items-center gap-1.5 font-semibold">
                        Task Name <ArrowUpDown className="w-3 h-3 text-muted-foreground" />
                      </div>
                    </TableHead>
                    <TableHead
                      onClick={() => requestTaskSort("epic")}
                      className="cursor-pointer hover:bg-muted/60 transition-colors"
                    >
                      <div className="flex items-center gap-1.5 font-semibold">
                        Epic <ArrowUpDown className="w-3 h-3 text-muted-foreground" />
                      </div>
                    </TableHead>
                    <TableHead
                      onClick={() => requestTaskSort("pic")}
                      className="cursor-pointer hover:bg-muted/60 transition-colors"
                    >
                      <div className="flex items-center gap-1.5 font-semibold">
                        PIC <ArrowUpDown className="w-3 h-3 text-muted-foreground" />
                      </div>
                    </TableHead>
                    <TableHead
                      onClick={() => requestTaskSort("startDate")}
                      className="cursor-pointer hover:bg-muted/60 transition-colors"
                    >
                      <div className="flex items-center gap-1.5 font-semibold">
                        Start Date <ArrowUpDown className="w-3 h-3 text-muted-foreground" />
                      </div>
                    </TableHead>
                    <TableHead
                      onClick={() => requestTaskSort("md")}
                      className="cursor-pointer hover:bg-muted/60 transition-colors"
                    >
                      <div className="flex items-center gap-1.5 font-semibold">
                        MD <ArrowUpDown className="w-3 h-3 text-muted-foreground" />
                      </div>
                    </TableHead>
                    <TableHead
                      onClick={() => requestTaskSort("priority")}
                      className="cursor-pointer hover:bg-muted/60 transition-colors text-center w-[60px]"
                      title="Priority (P1, P2, ...)"
                    >
                      <div className="flex items-center justify-center gap-1 font-semibold">
                        (P) <ArrowUpDown className="w-3 h-3 text-muted-foreground" />
                      </div>
                    </TableHead>
                    <TableHead
                      onClick={() => requestTaskSort("status")}
                      className="cursor-pointer hover:bg-muted/60 transition-colors"
                    >
                      <div className="flex items-center gap-1.5 font-semibold">
                        Status <ArrowUpDown className="w-3 h-3 text-muted-foreground" />
                      </div>
                    </TableHead>
                    <TableHead className="w-[50px]"></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {isTasksLoading ? (
                    <TableRow>
                      <TableCell colSpan={9} className="text-center py-10 text-muted-foreground">
                        Loading tasks...
                      </TableCell>
                    </TableRow>
                  ) : processedTasks.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={9} className="text-center py-12 text-muted-foreground">
                        <p className="text-base font-medium">No tasks found.</p>
                        <p className="text-xs text-muted-foreground/70 mt-1">
                          {hasEdit ? 'Click "New Task" above to create your first task.' : 'No tasks recorded in this project.'}
                        </p>
                      </TableCell>
                    </TableRow>
                  ) : (
                    <DndContext
                      sensors={sensors}
                      collisionDetection={closestCenter}
                      onDragEnd={handleTaskDragEnd}
                      modifiers={[restrictToVerticalAxis]}
                    >
                      <SortableContext
                        items={paginatedTasks.map((t) => t.id)}
                        strategy={verticalListSortingStrategy}
                      >
                        {paginatedTasks.map((item) => (
                          <SortableTodoRow
                            key={item.id}
                            item={item}
                            epics={activeEpics}
                            pics={activePics}
                            overlapInfo={overlapMap.get(item.id)}
                            handleEdit={handleEditTask}
                            deleteTask={deleteTask}
                            onAssignToMe={setAssignToMeTask}
                            onSetInReview={handleSetInReview}
                            onBackToTodo={handleBackToTodo}
                            isDragDisabled={isTaskDragDisabled}
                            canEdit={hasEdit}
                            canDelete={hasDelete}
                          />
                        ))}
                      </SortableContext>
                    </DndContext>
                  )}
                </TableBody>
              </Table>
              <DataTablePagination
                currentPage={taskPage}
                pageSize={taskPageSize}
                totalItems={processedTasks.length}
                onPageChange={setTaskPage}
                onPageSizeChange={setTaskPageSize}
                itemName="tasks"
              />
            </div>
          </div>
        )}

        {/* Tab 2: Epic List */}
        {activeTab === "epics" && (
          <div className="space-y-4">
            {/* Search Toolbar */}
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div className="relative w-full max-w-sm">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  type="search"
                  placeholder="Search epics (min. 3 chars)..."
                  className="pl-8 bg-muted/40 border-border"
                  value={epicSearchQuery}
                  onChange={(e) => setEpicSearchQuery(e.target.value)}
                />
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                {hasEdit && (
                  <Button 
                    type="button" 
                    variant="outline" 
                    onClick={() => setIsImportDialogOpen(true)} 
                    className="shadow-xs w-full sm:w-auto h-9 text-xs"
                  >
                    <Upload className="w-4 h-4 mr-1.5" />
                    Import Data
                  </Button>
                )}

                {hasEdit && (
                  <Button onClick={handleCreateEpic} className="shadow-sm w-full sm:w-auto h-9 text-xs">
                    <Plus className="w-4 h-4 mr-1.5" />
                    New Epic
                  </Button>
                )}
              </div>
            </div>

            {/* Epic Table */}
            <div className="border border-border/60 rounded-lg overflow-hidden bg-card shadow-sm">
              <Table>
                <TableHeader className="bg-muted/40">
                  <TableRow>
                    <TableHead className="w-[40px] pl-3"></TableHead>
                    <TableHead
                      onClick={() => requestEpicSort("name")}
                      className="cursor-pointer hover:bg-muted/60 transition-colors"
                    >
                      <div className="flex items-center gap-1.5 font-semibold">
                        Epic Name <ArrowUpDown className="w-3 h-3 text-muted-foreground" />
                      </div>
                    </TableHead>
                    <TableHead
                      onClick={() => requestEpicSort("taskCount")}
                      className="cursor-pointer hover:bg-muted/60 transition-colors"
                    >
                      <div className="flex items-center gap-1.5 font-semibold">
                        Tasks Completed <ArrowUpDown className="w-3 h-3 text-muted-foreground" />
                      </div>
                    </TableHead>
                    <TableHead
                      onClick={() => requestEpicSort("progress")}
                      className="cursor-pointer hover:bg-muted/60 transition-colors min-w-[150px]"
                    >
                      <div className="flex items-center gap-1.5 font-semibold">
                        Progress <ArrowUpDown className="w-3 h-3 text-muted-foreground" />
                      </div>
                    </TableHead>
                    <TableHead
                      onClick={() => requestEpicSort("status")}
                      className="cursor-pointer hover:bg-muted/60 transition-colors"
                    >
                      <div className="flex items-center gap-1.5 font-semibold">
                        Status <ArrowUpDown className="w-3 h-3 text-muted-foreground" />
                      </div>
                    </TableHead>
                    <TableHead
                      onClick={() => requestEpicSort("totalMd")}
                      className="cursor-pointer hover:bg-muted/60 transition-colors"
                    >
                      <div className="flex items-center gap-1.5 font-semibold">
                        Total MD <ArrowUpDown className="w-3 h-3 text-muted-foreground" />
                      </div>
                    </TableHead>
                    <TableHead className="w-[50px]"></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {isEpicsLoading ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center py-10 text-muted-foreground">
                        Loading epics...
                      </TableCell>
                    </TableRow>
                  ) : processedEpics.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center py-12 text-muted-foreground">
                        <p className="text-base font-medium">No epics found.</p>
                        <p className="text-xs text-muted-foreground/70 mt-1">
                          {hasEdit ? 'Click "New Epic" above to create an epic.' : 'No epics recorded in this project.'}
                        </p>
                      </TableCell>
                    </TableRow>
                  ) : (
                    <DndContext
                      sensors={sensors}
                      collisionDetection={closestCenter}
                      onDragEnd={handleEpicDragEnd}
                      modifiers={[restrictToVerticalAxis]}
                    >
                      <SortableContext
                        items={paginatedEpics.map((e) => e.id)}
                        strategy={verticalListSortingStrategy}
                      >
                        {paginatedEpics.map((epic) => (
                          <SortableEpicRow
                            key={epic.id}
                            epic={epic}
                            tasks={localTasks.length > 0 ? localTasks : activeTasks}
                            handleEdit={handleEditEpic}
                            deleteEpic={deleteEpic}
                            isDragDisabled={isEpicDragDisabled}
                            canEdit={hasEdit}
                            canDelete={hasDelete}
                          />
                        ))}
                      </SortableContext>
                    </DndContext>
                  )}
                </TableBody>
              </Table>
              <DataTablePagination
                currentPage={epicPage}
                pageSize={epicPageSize}
                totalItems={processedEpics.length}
                onPageChange={setEpicPage}
                onPageSizeChange={setEpicPageSize}
                itemName="epics"
              />
            </div>
          </div>
        )}
      </PanelContent>
    </Panel>
  );
}
