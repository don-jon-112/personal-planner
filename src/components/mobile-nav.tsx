"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X, Bug, Settings, Cloud, CloudOff, ChevronDown, ChevronRight, KeyRound } from "lucide-react";
import { cn } from "@/lib/utils";

import { projectMenuItems, globalMenuItems, MenuItem, resolveHiddenMenus } from "@/config/menu";
import { useDocument } from "@/hooks/use-firestore";
import { ProjectSwitcher } from "@/components/project-switcher";
import { usePermissions } from "@/hooks/use-permissions";

export function MobileNav() {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const { data: menuSettings } = useDocument<any>("appSettings", "menu");
  const { canView } = usePermissions();
  const [isOnline, setIsOnline] = useState(false);

  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    "Project Plan": true,
  });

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

  // Auto-expand group if child is active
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

  const renderMenuItem = (item: MenuItem) => {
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
              "w-full flex items-center justify-between px-3 py-2.5 rounded-lg transition-all duration-200 group text-sidebar-foreground/80 hover:text-sidebar-accent-foreground hover:bg-sidebar-accent/50",
              isGroupActive && "text-sidebar-accent-foreground font-medium"
            )}
          >
            <div className="flex items-center gap-3">
              <item.icon className="w-5 h-5 opacity-80 group-hover:opacity-100 transition-opacity" />
              <span className="text-sm font-medium">{item.name}</span>
            </div>
            {isOpen ? (
              <ChevronDown className="w-4 h-4 text-sidebar-foreground/50 group-hover:text-sidebar-accent-foreground transition-colors" />
            ) : (
              <ChevronRight className="w-4 h-4 text-sidebar-foreground/50 group-hover:text-sidebar-accent-foreground transition-colors" />
            )}
          </button>

          {isOpen && (
            <div className="pl-4 space-y-1 border-l border-sidebar-accent/40 ml-4 my-1">
              {visibleChildren.map((subItem) => {
                const isSubActive =
                  pathname === subItem.href || pathname.startsWith(`${subItem.href}/`);
                const SubIcon = subItem.icon;

                return (
                  <Link
                    key={subItem.name}
                    href={subItem.href}
                    onClick={() => setOpen(false)}
                    className={cn(
                      "flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs transition-all duration-200 group relative",
                      isSubActive
                        ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium"
                        : "text-sidebar-foreground/70 hover:text-sidebar-accent-foreground hover:bg-sidebar-accent/40"
                    )}
                  >
                    {isSubActive && (
                      <span className="sr-only">(current)</span>
                    )}
                    {SubIcon && <SubIcon className="w-4 h-4 opacity-80 group-hover:opacity-100" />}
                    <span>{subItem.name}</span>
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      );
    }

    if (hiddenMenus.includes(item.href || "")) return null;
    if (item.permissionKey && !canView(item.permissionKey)) return null;

    const isActive = pathname === item.href || (item.href !== "/" && pathname.startsWith(`${item.href}/`));
    const isReallyActive = item.href === "/" ? pathname === "/" : isActive;

    return (
      <Link
        key={item.name}
        href={item.href || "/"}
        onClick={() => setOpen(false)}
        className={cn(
          "flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all duration-200 group relative text-sm",
          isReallyActive
            ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium"
            : "text-sidebar-foreground/80 hover:text-sidebar-accent-foreground hover:bg-sidebar-accent/50"
        )}
      >
        {isReallyActive && (
          <span className="sr-only">(current)</span>
        )}
        <item.icon className="w-5 h-5 opacity-80 group-hover:opacity-100 transition-opacity" />
        <span>{item.name}</span>
      </Link>
    );
  };

  return (
    <div className="md:hidden flex items-center">
      <button 
        onClick={() => setOpen(true)}
        className="p-2 -ml-2 mr-2 text-foreground/70 hover:text-foreground focus:outline-none"
      >
        <Menu className="w-6 h-6" />
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex">
          <div 
            className="fixed inset-0 bg-background/80 backdrop-blur-sm"
            onClick={() => setOpen(false)}
          />
          
          <div className="relative w-64 max-w-[80%] bg-sidebar backdrop-blur-xl text-sidebar-foreground h-full shadow-2xl flex flex-col z-50 animate-in slide-in-from-left duration-300">
            <div className="p-4 flex items-center justify-between border-b border-sidebar-accent/50">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-primary text-white flex items-center justify-center font-bold">
                  <Bug className="w-5 h-5" />
                </div>
                <div className="flex flex-col">
                  <div className="flex items-center gap-2">
                    <h1 className="text-base font-semibold">Planner</h1>
                    {isOnline ? (
                      <span title="Online Mode"><Cloud className="w-3 h-3 text-green-500" /></span>
                    ) : (
                      <span title="Offline Mode"><CloudOff className="w-3 h-3 text-muted-foreground" /></span>
                    )}
                  </div>
                </div>
              </div>
              <button 
                onClick={() => setOpen(false)}
                className="p-2 text-sidebar-foreground/70 hover:text-sidebar-accent-foreground focus:outline-none"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Active Project Switcher on Mobile */}
            <div className="p-3 border-b border-sidebar-accent/40 bg-sidebar-accent/15">
              <div className="text-[10px] uppercase font-bold text-sidebar-foreground/50 tracking-wider mb-1.5 px-0.5">
                Active Project
              </div>
              <ProjectSwitcher variant="sidebar" />
            </div>
            
            <div className="px-3 py-3 overflow-y-auto flex-1 space-y-4">
              <div>
                <h3 className="text-[10px] uppercase font-bold text-sidebar-foreground/50 tracking-wider mb-1 px-1">
                  Project Workspace
                </h3>
                <nav className="space-y-0.5">
                  {projectMenuItems.map(renderMenuItem)}
                </nav>
              </div>

              <div className="pt-2 border-t border-sidebar-accent/30">
                <h3 className="text-[10px] uppercase font-bold text-sidebar-foreground/50 tracking-wider mb-1 px-1">
                  Personal & Global
                </h3>
                <nav className="space-y-0.5">
                  {globalMenuItems.map(renderMenuItem)}
                </nav>
              </div>
            </div>

            <div className="p-3 border-t border-sidebar-accent/50 space-y-1">
              <Link
                href="/change-password"
                onClick={() => setOpen(false)}
                className={cn(
                  "flex items-center gap-3 px-3 py-2.5 rounded text-sm transition-all duration-200 group text-sidebar-foreground/80 hover:text-sidebar-accent-foreground hover:bg-sidebar-accent/50",
                  pathname === "/change-password" && "bg-sidebar-accent text-sidebar-accent-foreground font-medium"
                )}
              >
                <KeyRound className="w-5 h-5 opacity-80 group-hover:opacity-100 transition-opacity" />
                <span>Ganti Password</span>
              </Link>
              {canView("settings") && (
                <Link
                  href="/settings"
                  onClick={() => setOpen(false)}
                  className={cn(
                    "flex items-center gap-3 px-3 py-2.5 rounded text-sm transition-all duration-200 group text-sidebar-foreground/80 hover:text-sidebar-accent-foreground hover:bg-sidebar-accent/50",
                    pathname === "/settings" && "bg-sidebar-accent text-sidebar-accent-foreground font-medium"
                  )}
                >
                  <Settings className="w-5 h-5 opacity-80 group-hover:opacity-100 transition-opacity" />
                  <span>Settings</span>
                </Link>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
