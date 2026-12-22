"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSidebar } from "@/components/sidebar-context";
import { 
  Bug, 
  Settings,
  Cloud,
  CloudOff,
  ChevronDown,
  ChevronRight,
  ShieldCheck,
  KeyRound
} from "lucide-react";
import { cn } from "@/lib/utils";

import { projectMenuItems, globalMenuItems, MenuItem, resolveHiddenMenus } from "@/config/menu";
import { useDocument } from "@/hooks/use-firestore";
import { useEffect, useState, useMemo } from "react";
import { ProjectSwitcher } from "@/components/project-switcher";
import { usePermissions } from "@/hooks/use-permissions";
import { useAuth } from "@/components/auth-context";

export function Sidebar() {
  const { isSidebarHidden } = useSidebar();
  const pathname = usePathname();
  const { data: menuSettings } = useDocument<any>("appSettings", "menu");
  const { canView, activeProjectRoles } = usePermissions();
  const { currentUser, isSuperAdmin } = useAuth();
  
  const [isOnline, setIsOnline] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    "Project Plan": true,
  });

  const displayName = currentUser?.name || currentUser?.username || "Admin";
  const initials = displayName
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase() || "AD";

  const roleBadge = useMemo(() => {
    if (isSuperAdmin) return "Super Admin";
    if (activeProjectRoles.length > 0) {
      return activeProjectRoles.map((r) => r.name).join(", ");
    }
    return "Member";
  }, [isSuperAdmin, activeProjectRoles]);

  useEffect(() => {
    const checkMode = () => {
      setIsOnline(localStorage.getItem('syncMode') === 'online');
    };
    checkMode();
    window.addEventListener('storage', checkMode);
    window.addEventListener('syncModeChanged', checkMode);
    return () => {
      window.removeEventListener('storage', checkMode);
      window.removeEventListener('syncModeChanged', checkMode);
    };
  }, []);

  // Auto-expand group if a child item is active
  useEffect(() => {
    [...projectMenuItems, ...globalMenuItems].forEach((item) => {
      if (item.children) {
        const hasActiveChild = item.children.some(
          (c) => pathname === c.href || pathname.startsWith(`${c.href}/`)
        );
        if (hasActiveChild) {
          setOpenGroups((prev) => ({ ...prev, [item.name]: true }));
        }
      }
    });
  }, [pathname]);

  const toggleGroup = (name: string) => {
    setOpenGroups((prev) => ({ ...prev, [name]: !prev[name] }));
  };

  const hiddenMenus = resolveHiddenMenus(menuSettings?.hiddenMenus);

  if (isSidebarHidden) return null;

  const renderMenuItem = (item: MenuItem) => {
    // Case 1: Group with Submenu
    if (item.children) {
      const visibleChildren = item.children.filter((c) => {
        if (hiddenMenus.includes(c.href)) return false;
        if (c.permissionKey && !canView(c.permissionKey)) return false;
        return true;
      });
      if (visibleChildren.length === 0) return null;

      const isGroupActive = visibleChildren.some(
        (c) => pathname === c.href || pathname.startsWith(`${c.href}/`)
      );
      const isOpen = openGroups[item.name] ?? isGroupActive;

      return (
        <div key={item.name} className="space-y-1">
          <button
            type="button"
            onClick={() => toggleGroup(item.name)}
            className={cn(
              "w-full flex items-center justify-between px-3 py-2 rounded-lg transition-all duration-200 group text-sidebar-foreground/80 hover:text-sidebar-accent-foreground hover:bg-sidebar-accent/50",
              isGroupActive && "text-sidebar-accent-foreground font-medium"
            )}
          >
            <div className="flex items-center gap-2.5">
              <item.icon className="w-4 h-4 text-primary opacity-90 group-hover:opacity-100 transition-opacity" />
              <span className="text-sm">{item.name}</span>
            </div>
            {isOpen ? (
              <ChevronDown className="w-4 h-4 text-sidebar-foreground/50 group-hover:text-sidebar-accent-foreground transition-colors" />
            ) : (
              <ChevronRight className="w-4 h-4 text-sidebar-foreground/50 group-hover:text-sidebar-accent-foreground transition-colors" />
            )}
          </button>

          {/* Submenu items */}
          {isOpen && (
            <div className="pl-3 space-y-1 border-l border-sidebar-accent/40 ml-4 my-1">
              {visibleChildren.map((subItem) => {
                const isSubActive =
                  pathname === subItem.href || pathname.startsWith(`${subItem.href}/`);
                const SubIcon = subItem.icon;

                return (
                  <Link
                    key={subItem.name}
                    href={subItem.href}
                    className={cn(
                      "flex items-center gap-2.5 px-3 py-1.5 rounded text-xs transition-all duration-200 group relative",
                      isSubActive
                        ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium"
                        : "text-sidebar-foreground/70 hover:text-sidebar-accent-foreground hover:bg-sidebar-accent/40"
                    )}
                  >
                    {isSubActive && (
                      <span className="sr-only">(current)</span>
                    )}
                    {SubIcon && <SubIcon className="w-3.5 h-3.5 text-primary opacity-90 group-hover:opacity-100" />}
                    <span>{subItem.name}</span>
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      );
    }

    // Case 2: Standard Single Menu Item
    if (hiddenMenus.includes(item.href || "")) return null;
    if (item.permissionKey && !canView(item.permissionKey)) return null;

    const isActive = pathname === item.href || (item.href !== "/" && pathname.startsWith(`${item.href}/`));
    const isReallyActive = item.href === "/" ? pathname === "/" : isActive;

    return (
      <Link
        key={item.name}
        href={item.href || "/"}
        className={cn(
          "flex items-center gap-2.5 px-3 py-2 rounded-lg transition-all duration-200 group relative text-sm",
          isReallyActive
            ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium"
            : "text-sidebar-foreground/80 hover:text-sidebar-accent-foreground hover:bg-sidebar-accent/50"
        )}
      >
        {/* Active Indicator Bar */}
        {isReallyActive && (
          <span className="sr-only">(current)</span>
        )}
        <item.icon className="w-4 h-4 text-primary opacity-90 group-hover:opacity-100 transition-opacity" />
        <span>{item.name}</span>
      </Link>
    );
  };

  return (
    <aside className="hidden md:flex w-64 bg-sidebar backdrop-blur-xl text-sidebar-foreground flex-col h-screen sticky top-0 border-r border-sidebar-border z-20 shrink-0">
      {/* Site Title */}
      <div className="p-4 flex items-center gap-3 border-b border-sidebar-accent/50">
        <div className="w-8 h-8 rounded-lg bg-primary text-white flex items-center justify-center font-bold">
          <Bug className="w-5 h-5" />
        </div>
        <h1 className="text-base font-semibold">Planner Web</h1>
      </div>
      
      {/* Profile Quick Info */}
      <div className="p-3.5 flex items-center gap-3 border-b border-sidebar-accent/50">
        <div className="w-10 h-10 rounded-full border-2 border-sidebar-accent/50 p-0.5 overflow-hidden flex items-center justify-center bg-primary shrink-0">
          <span className="text-white font-bold text-sm">{initials}</span>
        </div>
        <div className="min-w-0">
          <p className="text-[11px] text-sidebar-foreground/70 flex items-center gap-1">
            Welcome,
            {isOnline ? (
              <span title="Online Mode"><Cloud className="w-3 h-3 text-green-500" /></span>
            ) : (
              <span title="Offline Mode"><CloudOff className="w-3 h-3 text-muted-foreground" /></span>
            )}
          </p>
          <h2 className="text-sm font-semibold truncate">{displayName}</h2>
          <span className="inline-flex items-center gap-1 text-[10px] text-sidebar-foreground/80 bg-sidebar-accent/50 px-1.5 py-0.5 rounded font-medium truncate max-w-[140px]" title={roleBadge}>
            {isSuperAdmin && <ShieldCheck className="w-3 h-3 text-primary flex-shrink-0" />}
            <span className="truncate">{roleBadge}</span>
          </span>
        </div>
      </div>

      {/* Active Project Switcher */}
      <div className="p-3 border-b border-sidebar-accent/40 bg-sidebar-accent/15">
        <div className="text-[10px] uppercase font-bold text-sidebar-foreground/50 tracking-wider mb-1.5 px-0.5">
          Active Project
        </div>
        <ProjectSwitcher variant="sidebar" />
      </div>

      <div className="px-3 py-3 overflow-y-auto flex-1 space-y-4">
        {/* Section 1: Project Workspace */}
        <div>
          <h3 className="text-[10px] uppercase font-bold text-sidebar-foreground/50 tracking-wider mb-1 px-1">
            Project Workspace
          </h3>
          <nav className="space-y-0.5">
            {projectMenuItems.map(renderMenuItem)}
          </nav>
        </div>

        {/* Section 2: Personal & Global */}
        <div className="pt-2 border-t border-sidebar-accent/30">
          <h3 className="text-[10px] uppercase font-bold text-sidebar-foreground/50 tracking-wider mb-1 px-1">
            Personal & Global
          </h3>
          <nav className="space-y-0.5">
            {globalMenuItems.map(renderMenuItem)}
          </nav>
        </div>
      </div>

      {/* Footer Navigation */}
      <div className="p-3 border-t border-sidebar-accent/50 space-y-1">
        <Link
          href="/change-password"
          className={cn(
            "flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-all duration-200 group text-sidebar-foreground/80 hover:text-sidebar-accent-foreground hover:bg-sidebar-accent/50",
            pathname === "/change-password" && "bg-sidebar-accent text-sidebar-accent-foreground font-medium"
          )}
        >
          <KeyRound className="w-4 h-4 opacity-80 group-hover:opacity-100 transition-opacity" />
          <span>Ganti Password</span>
        </Link>
        {canView("settings") && (
          <Link
            href="/settings"
            className={cn(
              "flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-all duration-200 group text-sidebar-foreground/80 hover:text-sidebar-accent-foreground hover:bg-sidebar-accent/50",
              pathname === "/settings" && "bg-sidebar-accent text-sidebar-accent-foreground font-medium"
            )}
          >
            <Settings className="w-4 h-4 opacity-80 group-hover:opacity-100 transition-opacity" />
            <span>Settings</span>
          </Link>
        )}
      </div>
    </aside>
  );
}
