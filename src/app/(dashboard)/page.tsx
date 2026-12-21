"use client";

import { 
  Panel, 
  PanelContent, 
  PanelHeader, 
  PanelTitle, 
  PanelDescription 
} from "@/components/ui/panel";
import { Bug, CheckSquare, Clock, CheckCircle2, ArrowRight, Layers, Lock, ShieldAlert } from "lucide-react";
import { useCollection } from "@/hooks/use-firestore";
import { useTaskStatuses } from "@/hooks/use-task-statuses";
import { formatDistanceToNow } from "date-fns";
import { useProject } from "@/components/project-context";
import { usePermissions } from "@/hooks/use-permissions";
import { useAuth } from "@/components/auth-context";
import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export default function Home() {
  const { projects, activeProject, isItemInActiveProject, isLoading } = useProject();
  const { canView } = usePermissions();
  const { isSuperAdmin } = useAuth();
  const { isCompletedStatus } = useTaskStatuses();

  const { data: allTasks } = useCollection<any>("timelineTasks", {
    projectId: activeProject?.id,
    enabled: Boolean(activeProject?.id),
  });
  const { data: allEpics } = useCollection<any>("timelineEpics", {
    projectId: activeProject?.id,
    enabled: Boolean(activeProject?.id),
  });
  const { data: allBugs } = useCollection<any>("bugReports", {
    projectId: activeProject?.id,
    enabled: Boolean(activeProject?.id),
  });

  // Show loading state while project data is loading
  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[300px]">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
      </div>
    );
  }

  // Check if role allows viewing dashboard
  if (!isSuperAdmin && !canView("dashboard")) {
    return (
      <div className="max-w-2xl mx-auto my-12 p-8 rounded-2xl border border-border bg-card text-center shadow-xs">
        <div className="w-12 h-12 rounded-xl bg-destructive/10 text-destructive flex items-center justify-center mx-auto mb-3">
          <Lock className="w-6 h-6" />
        </div>
        <h2 className="text-xl font-bold tracking-tight">Dashboard Overview Restricted</h2>
        <p className="text-sm text-muted-foreground mt-2 leading-relaxed">
          Your assigned role does not grant permission to view the Dashboard overview.
          Please use the sidebar menu to navigate to other features you have access to.
        </p>
      </div>
    );
  }

  // Check if user has no assigned projects
  if (!isSuperAdmin && projects.length === 0) {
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

  // Filter tasks, epics & bugs scoped to the active project
  const tasks = (allTasks || []).filter((t: any) => isItemInActiveProject(t.projectId));
  const epics = (allEpics || []).filter((e: any) => isItemInActiveProject(e.projectId));
  const bugs = (allBugs || []).filter((b: any) => isItemInActiveProject(b.projectId));

  const totalTasks = tasks.length;
  const inProgressTasks = tasks.filter(
    (t: any) =>
      t.status === "ON PROGRESS" ||
      t.status === "IN REVIEW" ||
      t.status === "ON REVIEW" ||
      t.status === "In Progress" ||
      t.status === "In Review" ||
      t.status === "Pending" ||
      t.status === "Doing"
  ).length;
  // "Done Category" from Task Status, same rule as the epic progress on Task Plan
  const completedTasks = tasks.filter((t: any) => isCompletedStatus(t.status)).length;
  const activeBugs = bugs.filter(
    (b: any) => b.status !== "Closed" && b.status !== "Resolved" && b.status !== "Done"
  ).length;

  const progressPercent = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

  const getTime = (doc: any) => {
    if (doc.createdAt?.toMillis) return doc.createdAt.toMillis();
    if (doc.createdAt?.seconds) return doc.createdAt.seconds * 1000;
    if (doc.createdAt) {
      const parsed = new Date(doc.createdAt).getTime();
      if (!isNaN(parsed)) return parsed;
    }
    if (doc.updatedAt?.toMillis) return doc.updatedAt.toMillis();
    if (doc.updatedAt?.seconds) return doc.updatedAt.seconds * 1000;
    if (doc.updatedAt) {
      const parsed = new Date(doc.updatedAt).getTime();
      if (!isNaN(parsed)) return parsed;
    }
    return 0;
  };

  const activities = [
    ...tasks.map((t: any) => ({ id: t.id, type: "task", title: `Task: ${t.name || t.task}`, time: getTime(t) })),
    ...epics.map((e: any) => ({ id: e.id, type: "epic", title: `Epic: ${e.name}`, time: getTime(e) })),
    ...bugs.map((b: any) => ({ id: b.id, type: "bug", title: `Bug: ${b.summary}`, time: getTime(b) })),
  ].sort((a, b) => b.time - a.time).slice(0, 6);

  return (
    <div className="space-y-6 max-w-7xl mx-auto w-full">
      {/* Active Project Header Banner */}
      <div className="p-4 sm:p-5 rounded-2xl border border-border bg-card shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center text-white shadow-xs font-bold shrink-0"
            style={{ backgroundColor: activeProject?.color || "#3b82f6" }}
          >
            {activeProject?.key || <Layers className="w-5 h-5" />}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg sm:text-xl font-bold tracking-tight">
                {activeProject?.name || "Main Workspace"}
              </h2>
              {activeProject?.status && (
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
                  {activeProject.status}
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              {activeProject?.description || "Project Workspace Overview & Analytics"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          {canView("projects") && (
            <Link
              href="/projects"
              className={cn(buttonVariants({ variant: "outline", size: "sm" }), "text-xs h-8 gap-1.5")}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Switch Project</span>
            </Link>
          )}
          {canView("timeline") && (
            <Link
              href="/timeline"
              className={cn(buttonVariants({ size: "sm" }), "text-xs h-8 gap-1.5")}
            >
              <span>View Timeline</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          )}
        </div>
      </div>

      {/* Metrics Grid */}
      <div className="grid gap-4 grid-cols-2 xl:grid-cols-4">
        <Panel className="mb-0">
          <PanelContent className="flex items-center gap-4 py-5">
            <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center text-primary shrink-0">
              <CheckSquare className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted-foreground truncate">Total Tasks</p>
              <h3 className="text-2xl font-bold text-secondary-foreground">{totalTasks}</h3>
            </div>
          </PanelContent>
        </Panel>

        <Panel className="mb-0">
          <PanelContent className="flex items-center gap-4 py-5">
            <div className="w-12 h-12 rounded-full bg-blue-500/10 flex items-center justify-center text-blue-500 shrink-0">
              <Clock className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted-foreground truncate">In Progress / Review</p>
              <h3 className="text-2xl font-bold text-secondary-foreground">{inProgressTasks}</h3>
            </div>
          </PanelContent>
        </Panel>

        <Panel className="mb-0">
          <PanelContent className="flex items-center gap-4 py-5">
            <div className="w-12 h-12 rounded-full bg-emerald-500/10 flex items-center justify-center text-emerald-500 shrink-0">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted-foreground truncate">Completed ({progressPercent}%)</p>
              <h3 className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">{completedTasks}</h3>
            </div>
          </PanelContent>
        </Panel>

        <Panel className="mb-0">
          <PanelContent className="flex items-center gap-4 py-5">
            <div className="w-12 h-12 rounded-full bg-destructive/10 flex items-center justify-center text-destructive shrink-0">
              <Bug className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted-foreground truncate">Active Bugs</p>
              <h3 className="text-2xl font-bold text-secondary-foreground">{activeBugs}</h3>
            </div>
          </PanelContent>
        </Panel>
      </div>

      {/* Recent Activity & Links */}
      <div className="grid gap-6 md:grid-cols-2">
        <Panel>
          <PanelHeader>
            <PanelTitle>Recent Activity</PanelTitle>
            <PanelDescription>Latest updates in {activeProject?.name || "this project"}.</PanelDescription>
          </PanelHeader>
          <PanelContent>
            <div className="space-y-3.5">
              {activities.length === 0 ? (
                <p className="text-sm text-muted-foreground py-4 text-center">No recent activity found for this project.</p>
              ) : (
                activities.map((activity) => (
                  <div key={`${activity.type}-${activity.id}`} className="flex items-center gap-3 border-b border-border/50 pb-3 last:border-0 last:pb-0">
                    <div className={`w-2 h-2 rounded-full shrink-0 ${
                      activity.type === 'task' ? 'bg-primary' : 
                      activity.type === 'epic' ? 'bg-indigo-500' : 'bg-destructive'
                    }`} />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">{activity.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {formatDistanceToNow(activity.time, { addSuffix: true })}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </PanelContent>
        </Panel>

        <Panel>
          <PanelHeader>
            <PanelTitle>Project Quick Navigation</PanelTitle>
            <PanelDescription>Jump straight to specific project modules.</PanelDescription>
          </PanelHeader>
          <PanelContent>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <Link
                href="/todo"
                className="p-3 rounded-lg border border-border bg-card hover:bg-accent/50 transition-colors flex items-center justify-between text-xs font-semibold group"
              >
                <span>Task Plan (Backlog)</span>
                <ArrowRight className="w-3.5 h-3.5 text-muted-foreground group-hover:text-foreground transition-transform group-hover:translate-x-0.5" />
              </Link>
              <Link
                href="/timeline"
                className="p-3 rounded-lg border border-border bg-card hover:bg-accent/50 transition-colors flex items-center justify-between text-xs font-semibold group"
              >
                <span>Timeline Gantt</span>
                <ArrowRight className="w-3.5 h-3.5 text-muted-foreground group-hover:text-foreground transition-transform group-hover:translate-x-0.5" />
              </Link>
              <Link
                href="/weekly-report"
                className="p-3 rounded-lg border border-border bg-card hover:bg-accent/50 transition-colors flex items-center justify-between text-xs font-semibold group"
              >
                <span>Weekly Report</span>
                <ArrowRight className="w-3.5 h-3.5 text-muted-foreground group-hover:text-foreground transition-transform group-hover:translate-x-0.5" />
              </Link>
              <Link
                href="/bugs"
                className="p-3 rounded-lg border border-border bg-card hover:bg-accent/50 transition-colors flex items-center justify-between text-xs font-semibold group"
              >
                <span>Bug & Report</span>
                <ArrowRight className="w-3.5 h-3.5 text-muted-foreground group-hover:text-foreground transition-transform group-hover:translate-x-0.5" />
              </Link>
            </div>

            <div className="mt-4 pt-3 border-t border-border flex items-center justify-between">
              <span className="text-xs text-muted-foreground">Personal Workspace:</span>
              <Link href="/notes" className="text-xs text-primary font-medium hover:underline flex items-center gap-1">
                Open Global Notes &rarr;
              </Link>
            </div>
          </PanelContent>
        </Panel>
      </div>
    </div>
  );
}
