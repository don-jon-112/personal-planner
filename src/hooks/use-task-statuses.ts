"use client";

import { useMemo, useCallback, useEffect } from "react";
import { useCollection, useAddDocument, useUpdateDocument, useDeleteDocument } from "@/hooks/use-firestore";
import { useProject } from "@/components/project-context";

export interface TaskStatus {
  id: string;
  name: string;
  color: string;
  projectId?: string;
  order?: number;
  isDefault?: boolean;
  isCompleted?: boolean;
}

export function isStatusDone(statusName?: string, statuses: TaskStatus[] = []): boolean {
  if (!statusName) return false;
  const normalized = statusName.trim().toUpperCase();
  const found = statuses.find((s) => (s.name || "").trim().toUpperCase() === normalized);
  if (found && typeof found.isCompleted === "boolean") {
    return found.isCompleted;
  }
  return normalized === "DONE" || normalized === "COMPLETED";
}

export const DEFAULT_TASK_STATUSES: Omit<TaskStatus, "id">[] = [
  { name: "TODO", color: "#94a3b8", order: 1, isCompleted: false },
  { name: "ON PROGRESS", color: "#3b82f6", order: 2, isCompleted: false },
  { name: "IN REVIEW", color: "#a855f7", order: 3, isCompleted: false },
  { name: "DONE", color: "#22c55e", order: 4, isCompleted: true },
  { name: "WON'T DO", color: "#ef4444", order: 5, isCompleted: false },
];

export const DEFAULT_STATUS_COLORS: Record<string, string> = {
  "TODO": "#94a3b8",
  "ON PROGRESS": "#3b82f6",
  "IN REVIEW": "#a855f7",
  "ON REVIEW": "#a855f7",
  "DONE": "#22c55e",
  "COMPLETED": "#22c55e",
  "WON'T DO": "#ef4444",
  "WONT DO": "#ef4444",
};

// Global lock to prevent concurrent initialization per project
const globalInitializingProjects = new Set<string>();

const NO_STATUSES: TaskStatus[] = [];

export function useTaskStatuses(explicitProjectId?: string) {
  const { activeProject, isItemInActiveProject } = useProject();
  const currentProjectId = explicitProjectId || activeProject?.id || "";

  const { data: allStatuses = NO_STATUSES, isLoading, refetch } = useCollection<TaskStatus>("timelineStatuses", {
    projectId: currentProjectId,
    enabled: Boolean(currentProjectId),
  });
  const { mutateAsync: addStatusDoc, isPending: isAdding } = useAddDocument("timelineStatuses");
  const { mutateAsync: updateStatusDoc, isPending: isUpdating } = useUpdateDocument("timelineStatuses");
  const { mutateAsync: deleteStatusDoc, isPending: isDeleting } = useDeleteDocument("timelineStatuses");

  // 1. Strictly deduplicate statuses per project by name
  const projectStatuses = useMemo(() => {
    const list = allStatuses.filter((s) => {
      if (explicitProjectId) {
        return s.projectId === explicitProjectId;
      }
      return isItemInActiveProject(s.projectId);
    });

    const seen = new Set<string>();
    const uniqueList: TaskStatus[] = [];

    for (const s of list) {
      const key = (s.name || "").trim().toUpperCase();
      if (!key) continue;
      if (!seen.has(key)) {
        seen.add(key);
        uniqueList.push(s);
      }
    }

    if (uniqueList.length === 0) {
      // Return default virtual statuses if none created yet
      return DEFAULT_TASK_STATUSES.map((s, index) => ({
        id: `default-${index}`,
        ...s,
        projectId: currentProjectId,
        isDefault: true,
      })) as TaskStatus[];
    }

    return uniqueList.sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || (a.name || "").localeCompare(b.name || ""));
  }, [allStatuses, explicitProjectId, isItemInActiveProject, currentProjectId]);

  // 2. Auto-clean any duplicate records existing in Firestore database
  useEffect(() => {
    if (allStatuses.length === 0) return;
    const projectItems = allStatuses.filter((s) => isItemInActiveProject(s.projectId));
    const seenNames = new Map<string, string>(); // name -> first doc id
    const duplicateIds: string[] = [];

    for (const item of projectItems) {
      const key = (item.name || "").trim().toUpperCase();
      if (!key) continue;
      if (seenNames.has(key)) {
        duplicateIds.push(item.id);
      } else {
        seenNames.set(key, item.id);
      }
    }

    if (duplicateIds.length > 0) {
      // Delete duplicate records silently
      duplicateIds.forEach((dupId) => {
        deleteStatusDoc(dupId).catch((err) => {
          console.warn("Failed to clean up duplicate status doc:", err);
        });
      });
    }
  }, [allStatuses, isItemInActiveProject, deleteStatusDoc]);

  const hasCustomStatuses = useMemo(() => {
    return allStatuses.some((s) => {
      if (explicitProjectId) return s.projectId === explicitProjectId;
      return isItemInActiveProject(s.projectId);
    });
  }, [allStatuses, explicitProjectId, isItemInActiveProject]);

  const getStatusColor = (statusName?: string): string => {
    if (!statusName) return DEFAULT_STATUS_COLORS["TODO"];
    const normalized = statusName.trim().toUpperCase();
    
    // Check in project custom statuses first
    const found = projectStatuses.find((s) => s.name.trim().toUpperCase() === normalized);
    if (found?.color) return found.color;

    // Fallback to default dictionary
    if (DEFAULT_STATUS_COLORS[normalized]) return DEFAULT_STATUS_COLORS[normalized];

    // Default neutral color
    return "#94a3b8";
  };

  const getStatusBadgeStyle = (statusName?: string) => {
    const color = getStatusColor(statusName);
    return {
      backgroundColor: `${color}18`, // subtle tint background
      color: color,
      borderColor: `${color}40`,
      borderWidth: "1px",
      borderStyle: "solid",
    };
  };

  const isCompletedStatus = useCallback((statusName?: string): boolean => {
    return isStatusDone(statusName, projectStatuses);
  }, [projectStatuses]);

  const initializeDefaultStatuses = useCallback(async (targetProjectId?: string) => {
    const pid = targetProjectId || currentProjectId;
    if (!pid) return;

    if (globalInitializingProjects.has(pid)) return;
    globalInitializingProjects.add(pid);

    try {
      // Check existing statuses in allStatuses to never insert duplicates
      const existingNames = new Set(
        allStatuses
          .filter((s) => s.projectId === pid)
          .map((s) => (s.name || "").trim().toUpperCase())
      );

      for (let i = 0; i < DEFAULT_TASK_STATUSES.length; i++) {
        const s = DEFAULT_TASK_STATUSES[i];
        const key = s.name.trim().toUpperCase();
        if (!existingNames.has(key)) {
          existingNames.add(key);
          await addStatusDoc({
            name: s.name,
            color: s.color,
            order: s.order,
            isCompleted: Boolean(s.isCompleted),
            projectId: pid,
          });
        }
      }
    } finally {
      // Release lock after delay to allow query refetch to finish
      setTimeout(() => {
        globalInitializingProjects.delete(pid);
      }, 1500);
    }
  }, [currentProjectId, allStatuses, addStatusDoc]);

  // Auto-ensure standard default statuses (like TODO) exist in Firestore for active project
  useEffect(() => {
    if (isLoading || !currentProjectId) return;
    const projectItems = allStatuses.filter((s) => s.projectId === currentProjectId);
    if (projectItems.length === 0 && !globalInitializingProjects.has(currentProjectId)) {
      initializeDefaultStatuses(currentProjectId);
    }
  }, [isLoading, currentProjectId, allStatuses, initializeDefaultStatuses]);

  return {
    statuses: projectStatuses,
    hasCustomStatuses,
    isLoading,
    isAdding,
    isUpdating,
    isDeleting,
    getStatusColor,
    getStatusBadgeStyle,
    isCompletedStatus,
    addStatus: addStatusDoc,
    updateStatus: updateStatusDoc,
    deleteStatus: deleteStatusDoc,
    initializeDefaultStatuses,
    refetch,
  };
}
