"use client";

import { useCallback } from "react";
import { useUpdateBatch, useUpdateDocument } from "@/hooks/use-firestore";

const CHUNK = 400; // Firestore limits a batch to 500 writes

export function useArchive() {
  const { mutateAsync: updateTask } = useUpdateDocument("timelineTasks");
  const { mutateAsync: updateEpic } = useUpdateDocument("timelineEpics");
  const { mutateAsync: batchTasks } = useUpdateBatch("timelineTasks");

  const batch = useCallback(
    async (ids: string[], data: Record<string, unknown>) => {
      for (let i = 0; i < ids.length; i += CHUNK) {
        await batchTasks(ids.slice(i, i + CHUNK).map((id) => ({ id, data })));
      }
    },
    [batchTasks]
  );

  const archiveTask = useCallback(
    (id: string) => updateTask({ id, data: { archived: true, archivedAt: new Date().toISOString() } }),
    [updateTask]
  );

  const restoreTask = useCallback(
    (id: string) => updateTask({ id, data: { archived: false, archivedWithEpic: false } }),
    [updateTask]
  );

  /** Hides the epic and the tasks in it; tasks archived on their own keep their own flag. */
  const archiveEpic = useCallback(
    async (epicId: string, tasks: any[]) => {
      await batch(tasks.filter((t) => t.epicId === epicId && !t.archived).map((t) => t.id), { archivedWithEpic: true });
      await updateEpic({ id: epicId, data: { archived: true, archivedAt: new Date().toISOString() } });
    },
    [batch, updateEpic]
  );

  const restoreEpic = useCallback(
    async (epicId: string, allTasks: any[]) => {
      await updateEpic({ id: epicId, data: { archived: false } });
      await batch(allTasks.filter((t) => t.epicId === epicId && t.archivedWithEpic).map((t) => t.id), { archivedWithEpic: false });
    },
    [batch, updateEpic]
  );

  return { archiveTask, restoreTask, archiveEpic, restoreEpic };
}
