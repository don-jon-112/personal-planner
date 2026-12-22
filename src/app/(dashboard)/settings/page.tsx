"use client";

import { useEffect, useState, useRef } from "react";
import { Panel, PanelHeader, PanelTitle, PanelDescription, PanelContent } from "@/components/ui/panel";
import { Settings as SettingsIcon, Eye, EyeOff } from "lucide-react";
import { useDocument, useSetDocument } from "@/hooks/use-firestore";
import { menuItems, DEFAULT_HIDDEN_MENUS } from "@/config/menu";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { CloudUpload, CloudDownload, Server, ServerOff, Database, FileDown, FileUp, Loader2, Clock, RefreshCw, Zap } from "lucide-react";
import { enableNetwork, disableNetwork, waitForPendingWrites, getDocs, collection, doc, writeBatch, terminate, clearIndexedDbPersistence, setDoc, getDoc } from "firebase/firestore";
import { db } from "@/firebase/config";
import { useQueryClient } from "@tanstack/react-query";
import { useConfirm, useAlertModal } from "@/components/confirm-dialog-provider";
import { syncAllProjectsCacheToRedis, checkRedisStatus, RedisHealthStatus } from "@/lib/cache-client";
import { cn } from "@/lib/utils";
import { DatabaseProviderSection } from "./database-provider-section";
import { getActiveDatabaseProvider, getActivePostgresUrl } from "@/lib/db-config";
import { Input } from "@/components/ui/input";
import { ChevronDown, ChevronUp, Copy, Check } from "lucide-react";

const ALL_COLLECTIONS = [
  "appSettings",
  "projects",
  "todos",
  "notes",
  "bugReports",
  "timelineHolidays",
  "timelineEpics",
  "timelineTasks",
  "timelinePics",
  "timelineStatuses",
  "weeklyReports",
  "secretKeys",
  "users",
  "roles",
  "assignmentLogs"
];

// Helper to sanitize undefined values so Firestore never throws unsupported field errors
function cleanUndefined(obj: any): any {
  if (obj === null || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(cleanUndefined);
  if (obj.constructor && obj.constructor.name !== 'Object') return obj;
  
  const clean: any = {};
  for (const [key, val] of Object.entries(obj)) {
    if (val !== undefined) {
      clean[key] = cleanUndefined(val);
    }
  }
  return clean;
}

const SETTINGS_TABS = [
  { key: "database", label: "Database" },
  { key: "backup", label: "Backup & Restore" },
  { key: "sync", label: "Synchronization" },
  { key: "menu", label: "Menu Visibility" },
  { key: "about", label: "About" },
] as const;

type SettingsTabKey = (typeof SETTINGS_TABS)[number]["key"];

export default function SettingsPage() {
  const [activeTab, setActiveTab] = useState<SettingsTabKey>("database");
  const confirm = useConfirm();
  const alertModal = useAlertModal();
  const queryClient = useQueryClient();
  const { data: menuSettings, isLoading } = useDocument<any>("appSettings", "menu");
  const { mutate: setMenuSettings } = useSetDocument("appSettings");
  
  const [hiddenMenus, setHiddenMenus] = useState<string[]>(DEFAULT_HIDDEN_MENUS);
  const [isSyncingUp, setIsSyncingUp] = useState(false);
  const [isSyncingDown, setIsSyncingDown] = useState(false);
  const [isOnline, setIsOnline] = useState(false);
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(() => {
    if (typeof window !== "undefined") {
      return localStorage.getItem("lastSyncedAt");
    }
    return null;
  });
  const [isFetchingSyncStatus, setIsFetchingSyncStatus] = useState(false);
  const [redisStatus, setRedisStatus] = useState<RedisHealthStatus | null>(null);
  const [isRedisConfigOpen, setIsRedisConfigOpen] = useState(false);
  const [redisPrimaryUrl, setRedisPrimaryUrl] = useState(() => {
    if (typeof window !== "undefined") return localStorage.getItem("custom_redis_primary") || "";
    return "";
  });
  const [redisSecondaryUrl, setRedisSecondaryUrl] = useState(() => {
    if (typeof window !== "undefined") return localStorage.getItem("custom_redis_secondary") || "";
    return "";
  });
  const [isTestingRedis, setIsTestingRedis] = useState(false);
  const [redisTestMessage, setRedisTestMessage] = useState<{ success: boolean; text: string } | null>(null);
  const [isUpdatingRedisVercel, setIsUpdatingRedisVercel] = useState(false);

  const handleTestRedisCustom = async () => {
    if (!redisPrimaryUrl.trim() && !redisSecondaryUrl.trim()) {
      await alertModal({
        title: "URL Redis Belum Diisi",
        description: "Masukkan setidaknya Primary Redis URL (REDIS_URL) untuk menguji koneksi.",
        variant: "warning",
      });
      return;
    }

    try {
      setIsTestingRedis(true);
      setRedisTestMessage(null);
      const res = await fetch("/api/cache/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          primaryUrl: redisPrimaryUrl.trim() || undefined,
          secondaryUrl: redisSecondaryUrl.trim() || undefined,
        }),
      });
      const data = await res.json();
      setRedisStatus(data);
      if (data.connected) {
        setRedisTestMessage({
          success: true,
          text: `Koneksi Redis Berhasil! ${data.primary?.connected ? "Primary Online." : ""} ${data.secondary?.connected ? "Backup Online." : ""}`,
        });
      } else {
        setRedisTestMessage({
          success: false,
          text: `Koneksi Gagal: ${data.primary?.message || data.secondary?.message || "Tidak dapat menjangkau server Redis."}`,
        });
      }
    } catch (err: any) {
      setRedisTestMessage({
        success: false,
        text: `Error: ${err.message || "Gagal menguji koneksi Redis."}`,
      });
    } finally {
      setIsTestingRedis(false);
    }
  };

  const handlePushRedisToVercel = async () => {
    if (!redisPrimaryUrl.trim()) {
      await alertModal({
        title: "Primary Redis URL Wajib Diisi",
        description: "Masukkan Primary Redis URL (REDIS_URL) sebelum melakukan push ke Vercel.",
        variant: "warning",
      });
      return;
    }

    const ok = await confirm({
      title: "Push Konfigurasi Redis ke Vercel?",
      description: "Sistem akan menyimpan variabel REDIS_URL dan REDIS_URL_2 (jika diisi) ke Environment Variables Vercel dan memicu Redeploy otomatis. Lanjutkan?",
      confirmText: "Ya, Push ke Vercel & Deploy",
      cancelText: "Batal",
      variant: "primary",
    });

    if (!ok) return;

    try {
      setIsUpdatingRedisVercel(true);
      const envs = [
        { key: "REDIS_URL", value: redisPrimaryUrl.trim() },
      ];
      if (redisSecondaryUrl.trim()) {
        envs.push({ key: "REDIS_URL_2", value: redisSecondaryUrl.trim() });
      }

      const res = await fetch("/api/vercel/update-env", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          envs,
          triggerDeploy: true,
        }),
      });

      const data = await res.json();
      if (data.success) {
        if (typeof window !== "undefined") {
          localStorage.setItem("custom_redis_primary", redisPrimaryUrl.trim());
          if (redisSecondaryUrl.trim()) {
            localStorage.setItem("custom_redis_secondary", redisSecondaryUrl.trim());
          }
        }
        await alertModal({
          title: "Redis Berhasil Disimpan di Vercel!",
          description: "Environment variables REDIS_URL berhasil disimpan di Vercel dan auto-deploy sedang berjalan. Server akan segera aktif dengan Redis baru ini.",
          variant: "success",
        });
        setTimeout(() => {
          checkRedisStatus().then(setRedisStatus).catch(() => {});
        }, 3000);
      } else {
        await alertModal({
          title: "Gagal Update Vercel",
          description: data.error || "Gagal menyimpan variabel Redis ke Vercel.",
          variant: "error",
        });
      }
    } catch (err: any) {
      await alertModal({
        title: "Error Vercel",
        description: err.message || "Terjadi kesalahan saat menghubungi API Vercel.",
        variant: "error",
      });
    } finally {
      setIsUpdatingRedisVercel(false);
    }
  };
  const [isSyncingRedis, setIsSyncingRedis] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    checkRedisStatus().then(setRedisStatus).catch(() => {});
  }, []);

  useEffect(() => {
    if (menuSettings?.hiddenMenus) {
      setHiddenMenus(menuSettings.hiddenMenus);
    }
    const mode = localStorage.getItem('syncMode');
    setIsOnline(mode === 'online');
  }, [menuSettings]);

  useEffect(() => {
    const checkPendingSync = async () => {
      if (localStorage.getItem('pendingSyncDown') === 'true') {
        localStorage.removeItem('pendingSyncDown');
        setIsSyncingDown(true);
        try {
          await enableNetwork(db);
          const fetchPromises = ALL_COLLECTIONS.map(col => getDocs(collection(db, col)));
          await Promise.all(fetchPromises);
          await queryClient.invalidateQueries();
          if (localStorage.getItem('syncMode') !== 'online') {
            await disableNetwork(db);
          }
          await alertModal({
            title: "Download Berhasil",
            description: "Berhasil mengunduh data terbaru dari Firebase. Data lokal telah diperbarui!",
            variant: "success",
          });
        } catch (e) {
          console.error(e);
          await alertModal({
            title: "Gagal Mengunduh",
            description: "Terjadi kesalahan saat mengambil data dari Firebase.",
            variant: "error",
          });
        } finally {
          setIsSyncingDown(false);
        }
      }
    };
    checkPendingSync();
  }, [queryClient, alertModal]);

  const toggleNetworkMode = async () => {
    try {
      if (isOnline) {
        await disableNetwork(db);
        localStorage.setItem('syncMode', 'local');
        window.dispatchEvent(new Event('syncModeChanged'));
        setIsOnline(false);
      } else {
        await enableNetwork(db);
        localStorage.setItem('syncMode', 'online');
        window.dispatchEvent(new Event('syncModeChanged'));
        setIsOnline(true);
      }
    } catch (e) {
      console.error(e);
      await alertModal({
        title: "Gagal Mengubah Mode",
        description: "Gagal mengubah mode jaringan.",
        variant: "error",
      });
    }
  };

  const syncAllDataToRedis = async () => {
    try {
      const activeDb = getActiveDatabaseProvider();
      let epics: any[] = [];
      let tasks: any[] = [];

      if (activeDb === 'postgres') {
        const customUrl = getActivePostgresUrl();
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (customUrl) headers['x-custom-db-url'] = customUrl;

        const [epicsRes, tasksRes] = await Promise.all([
          fetch('/api/db/query?collection=timelineEpics', { headers, cache: 'no-store' }),
          fetch('/api/db/query?collection=timelineTasks', { headers, cache: 'no-store' }),
        ]);

        const epicsJson = await epicsRes.json();
        const tasksJson = await tasksRes.json();
        epics = epicsJson.data || [];
        tasks = tasksJson.data || [];
      } else {
        const [epicsSnap, tasksSnap] = await Promise.all([
          getDocs(collection(db, "timelineEpics")),
          getDocs(collection(db, "timelineTasks")),
        ]);
        epics = epicsSnap.docs.map(d => ({ id: d.id, ...d.data() }));
        tasks = tasksSnap.docs.map(d => ({ id: d.id, ...d.data() }));
      }

      const projectsData: Record<string, { tasks: any[]; epics: any[] }> = {};
      epics.forEach((e: any) => {
        const pid = e.projectId || "_global_";
        if (!projectsData[pid]) projectsData[pid] = { tasks: [], epics: [] };
        projectsData[pid].epics.push(e);
      });
      tasks.forEach((t: any) => {
        const pid = t.projectId || "_global_";
        if (!projectsData[pid]) projectsData[pid] = { tasks: [], epics: [] };
        projectsData[pid].tasks.push(t);
      });

      return await syncAllProjectsCacheToRedis(projectsData);
    } catch (err) {
      console.warn("Failed to sync cache to Redis from active database:", err);
      return false;
    }
  };

  const handleSyncToFirebase = async () => {
    const ok = await confirm({
      title: "Push Data to Cloud Firebase?",
      description: "Are you sure you want to push all local changes to Firebase? Server conflicts will be overwritten with local data.",
      confirmText: "Push to Firebase",
      cancelText: "Cancel",
      variant: "warning",
      icon: "warning",
    });

    if (!ok) return;

    try {
      setIsSyncingUp(true);
      await enableNetwork(db);
      await waitForPendingWrites(db);

      // Save sync timestamp metadata to Firestore Cloud & localStorage
      const syncTime = new Date().toISOString();
      setLastSyncedAt(syncTime);
      if (typeof window !== "undefined") {
        localStorage.setItem("lastSyncedAt", syncTime);
      }
      await setDoc(doc(db, "appSettings", "syncMetadata"), {
        lastSyncedAt: syncTime,
        updatedBy: "Admin",
      }, { merge: true }).catch(err => console.warn("Failed to record sync metadata:", err));

      // Also sync all tasks and epics to Redis Cache for viewer fast loading
      const redisSynced = await syncAllDataToRedis();

      // Brief delay to ensure connections settle
      await new Promise(r => setTimeout(r, 1000));
      if (!isOnline) await disableNetwork(db);
      await alertModal({
        title: "Sync Successful",
        description: `Local changes have been successfully synced to Firebase Cloud${redisSynced ? " and Redis Cache" : ""} on ${new Date(syncTime).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "medium" })}!`,
        variant: "success",
      });
    } catch (e) {
      console.error(e);
      await alertModal({
        title: "Sync Failed",
        description: "An error occurred while syncing to Firebase.",
        variant: "error",
      });
    } finally {
      setIsSyncingUp(false);
    }
  };

  const handleManualSyncToRedis = async () => {
    const ok = await confirm({
      title: "Sync Cache to Redis?",
      description: "This will push all current tasks and epics to Redis cache so viewers can load data immediately.",
      confirmText: "Sync to Redis",
      cancelText: "Cancel",
      variant: "primary",
    });

    if (!ok) return;

    try {
      setIsSyncingRedis(true);
      const success = await syncAllDataToRedis();
      const status = await checkRedisStatus();
      setRedisStatus(status);

      if (success) {
        await alertModal({
          title: "Redis Sync Berhasil",
          description: "Seluruh task dan epic berhasil disinkronkan ke Redis cache!",
          variant: "success",
        });
      } else {
        await alertModal({
          title: "Redis Sync Gagal",
          description: "Tidak dapat menyinkronkan data ke Redis. Pastikan koneksi REDIS_URL aktif.",
          variant: "error",
        });
      }
    } catch (err: any) {
      await alertModal({
        title: "Redis Sync Error",
        description: err.message || "Terjadi kesalahan saat sync ke Redis.",
        variant: "error",
      });
    } finally {
      setIsSyncingRedis(false);
    }
  };

  const handleSyncFromFirebase = async () => {
    const ok = await confirm({
      title: "Overwrite Data from Cloud?",
      description: "Are you sure you want to overwrite all local data with data from Cloud? Your local database will be cleared and unsynced local changes will be lost.",
      confirmText: "Overwrite Local Data",
      cancelText: "Cancel",
      variant: "destructive",
      icon: "warning",
    });

    if (!ok) return;

    try {
      setIsSyncingDown(true);
      
      // Terminate and clear local database
      await terminate(db);
      await clearIndexedDbPersistence(db);
      
      // Set flag and reload to re-initialize safely
      localStorage.setItem('pendingSyncDown', 'true');
      window.location.reload();
    } catch (e) {
      console.error(e);
      await alertModal({
        title: "Gagal Membersihkan Database",
        description: "Terjadi kesalahan saat membersihkan database lokal.",
        variant: "error",
      });
      setIsSyncingDown(false);
    }
  };

  const handleFetchCloudSyncStatus = async () => {
    setIsFetchingSyncStatus(true);
    try {
      await enableNetwork(db).catch(() => {});
      const syncDocRef = doc(db, "appSettings", "syncMetadata");
      const snap = await getDoc(syncDocRef);
      if (snap.exists() && snap.data().lastSyncedAt) {
        const ts = snap.data().lastSyncedAt;
        setLastSyncedAt(ts);
        if (typeof window !== "undefined") {
          localStorage.setItem("lastSyncedAt", ts);
        }
        const dateObj = new Date(ts);
        const formattedDate = dateObj.toLocaleDateString("id-ID", {
          day: "2-digit",
          month: "long",
          year: "numeric",
        });
        const formattedTime = dateObj.toLocaleTimeString("id-ID", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        });
        await alertModal({
          title: "Status Sinkronisasi Firebase Cloud",
          description: `Data paling baru di Firebase Cloud disinkronkan pada:\nTanggal: ${formattedDate}\nJam: ${formattedTime} WIB`,
          variant: "info",
        });
      } else {
        await alertModal({
          title: "Status Sinkronisasi Firebase Cloud",
          description: "Belum ada catatan waktu sinkronisasi di Firebase Cloud.",
          variant: "info",
        });
      }
    } catch (err: any) {
      console.error("Error fetching cloud sync status:", err);
      await alertModal({
        title: "Gagal Memeriksa Status",
        description: "Terjadi kesalahan saat memeriksa status sinkronisasi di Firebase Cloud.",
        variant: "error",
      });
    } finally {
      setIsFetchingSyncStatus(false);
      if (typeof window !== "undefined" && localStorage.getItem("syncMode") !== "online") {
        await disableNetwork(db).catch(() => {});
      }
    }
  };

  const toggleMenu = (href: string) => {
    const newHidden = hiddenMenus.includes(href)
      ? hiddenMenus.filter(h => h !== href)
      : [...hiddenMenus, href];
      
    setHiddenMenus(newHidden);
    setMenuSettings({ id: "menu", data: { hiddenMenus: newHidden } });
  };

  const handleBackupToFile = async () => {
    try {
      setIsBackingUp(true);

      const backupCollections: Record<string, any[]> = {};
      let totalCount = 0;
      const stats: Record<string, number> = {};

      for (const col of ALL_COLLECTIONS) {
        const snap = await getDocs(collection(db, col));
        const items: any[] = [];
        snap.forEach((d) => {
          items.push({ id: d.id, ...d.data() });
        });
        backupCollections[col] = items;
        stats[col] = items.length;
        totalCount += items.length;
      }

      const backupPayload = {
        appName: "Personal Planner",
        version: "1.0",
        exportedAt: new Date().toISOString(),
        totalDocuments: totalCount,
        summary: stats,
        collections: backupCollections,
      };

      const jsonStr = JSON.stringify(backupPayload, null, 2);
      const blob = new Blob([jsonStr], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const now = new Date();
      const dateStr = now.toISOString().split("T")[0];
      const timeStr = `${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}`;

      const link = document.createElement("a");
      link.href = url;
      link.download = `personal-planner-backup-${dateStr}-${timeStr}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      await alertModal({
        title: "Backup Berhasil!",
        description: `Berhasil mengekspor ${totalCount} dokumen ke file "${link.download}". Simpan file ini di tempat yang aman sebagai arsip cadangan Anda.`,
        variant: "success",
      });
    } catch (err: any) {
      console.error("Backup error:", err);
      await alertModal({
        title: "Gagal Backup",
        description: err?.message || "Terjadi kesalahan saat mengekspor database.",
        variant: "error",
      });
    } finally {
      setIsBackingUp(false);
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      let parsed: any;
      try {
        parsed = JSON.parse(text);
      } catch (jsonErr) {
        await alertModal({
          title: "File Tidak Valid",
          description: "File yang Anda pilih bukan format JSON yang valid.",
          variant: "error",
        });
        return;
      }

      // Check format: support parsed.collections, parsed.data, or direct object
      const collections = parsed.collections || parsed.data || parsed;
      if (!collections || typeof collections !== "object") {
        await alertModal({
          title: "Unrecognized Backup Format",
          description: "This JSON file does not have a valid backup structure.",
          variant: "error",
        });
        return;
      }

      // Count items per collection
      const stats: string[] = [];
      let totalDocs = 0;

      for (const col of ALL_COLLECTIONS) {
        const items = collections[col];
        if (Array.isArray(items) && items.length > 0) {
          stats.push(`${col}: ${items.length}`);
          totalDocs += items.length;
        }
      }

      if (totalDocs === 0) {
        await alertModal({
          title: "Empty File",
          description: "No valid documents found in this backup file.",
          variant: "warning",
        });
        return;
      }

      const ok = await confirm({
        title: "Restore Data to Firebase?",
        description: `Found a total of ${totalDocs} document(s) (${stats.join(", ")}) from file "${file.name}". All of this data will be uploaded and saved to Firebase Cloud. Are you sure you want to proceed?`,
        confirmText: "Yes, Restore to Firebase",
        cancelText: "Cancel",
        variant: "warning",
        icon: "warning",
      });

      if (!ok) return;

      setIsRestoring(true);

      // 1. Enable network to push to Firebase Cloud
      await enableNetwork(db);

      // 2. Commit in safe batches (<= 400 ops per commit)
      let batch = writeBatch(db);
      let opCount = 0;
      let committedDocs = 0;

      for (const col of ALL_COLLECTIONS) {
        const items = collections[col];
        if (!Array.isArray(items)) continue;

        for (const item of items) {
          if (!item || typeof item !== "object") continue;
          const { id, ...data } = item;
          const sanitized = cleanUndefined(data);
          const docRef = id ? doc(db, col, id) : doc(collection(db, col));
          batch.set(docRef, sanitized, { merge: true });
          opCount++;

          if (opCount >= 400) {
            await batch.commit();
            committedDocs += opCount;
            batch = writeBatch(db);
            opCount = 0;
          }
        }
      }

      if (opCount > 0) {
        await batch.commit();
        committedDocs += opCount;
      }

      await waitForPendingWrites(db);

      // 3. Invalidate queries so all pages update immediately
      await queryClient.invalidateQueries();

      // 4. If user was in offline mode, restore offline state
      if (localStorage.getItem("syncMode") !== "online") {
        await disableNetwork(db);
      }

      await alertModal({
        title: "Restore Successful!",
        description: `Successfully restored ${committedDocs} document(s) from file to Firebase Cloud! All your project, task, and timeline data have been updated.`,
        variant: "success",
      });
    } catch (err: any) {
      console.error("Restore error:", err);
      await alertModal({
        title: "Restore Failed",
        description: err?.message || "An error occurred while restoring data to Firebase.",
        variant: "error",
      });
    } finally {
      setIsRestoring(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  return (
    <Panel className="h-full flex flex-col">
      <PanelHeader className="flex flex-col sm:flex-row items-start justify-between border-b-0 pb-2 gap-4">
        <div className="w-full sm:w-auto">
          <PanelTitle className="text-2xl font-bold text-secondary-foreground flex items-center gap-2">
            <SettingsIcon className="w-6 h-6 text-primary" /> Settings
          </PanelTitle>
          <PanelDescription className="mt-1">Manage your application preferences and menu visibility.</PanelDescription>
        </div>
      </PanelHeader>

            <PanelContent className="flex-1 overflow-auto p-4 sm:p-6 lg:p-8">
        <div className="w-full max-w-[1600px] mx-auto">
          <div role="tablist" aria-label="Settings sections" className="mb-6 flex flex-wrap gap-1 border-b">
            {SETTINGS_TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={activeTab === t.key}
                onClick={() => setActiveTab(t.key)}
                className={cn(
                  "px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors cursor-pointer",
                  activeTab === t.key
                    ? "border-primary text-primary"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-6 items-start max-w-4xl">
            
            {/* ==================== KOLOM KIRI ==================== */}
            <div className="space-y-6 empty:hidden">
              {activeTab === "database" && <DatabaseProviderSection />}

              {/* Local File Backup & Restore Section */}
          {activeTab === "backup" && (
          <section className="bg-card border rounded-xl p-6 shadow-sm space-y-6">
            <div>
              <h2 className="text-lg font-semibold flex items-center gap-2">
                <Database className="w-5 h-5 text-primary" />
                Local Backup & Restore (.JSON)
              </h2>
              <p className="text-sm text-muted-foreground mt-1 leading-relaxed">
                Simpan salinan database lengkap ke file JSON di komputer Anda (offline backup), atau pulihkan data dari file backup ke Firebase kapan saja.
              </p>
            </div>

            <div className="space-y-4">
              {/* Backup to File */}
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between p-4 rounded-xl border bg-muted/20 hover:bg-muted/30 transition-colors gap-4">
                <div className="space-y-1">
                  <p className="font-semibold text-sm flex items-center gap-2 text-foreground">
                    <FileDown className="w-4 h-4 text-primary" />
                    Backup Database ke File JSON
                  </p>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Unduh file JSON yang memuat seluruh project, task, timeline, PIC, catatan, dan bug Anda.
                  </p>
                </div>
                <Button 
                  onClick={handleBackupToFile} 
                  disabled={isBackingUp || isRestoring}
                  size="sm"
                  className="w-full sm:w-auto shrink-0 gap-2"
                >
                  {isBackingUp ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Mengekspor...
                    </>
                  ) : (
                    <>
                      <FileDown className="w-4 h-4" />
                      Backup ke File (.json)
                    </>
                  )}
                </Button>
              </div>

              {/* Restore from File */}
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between p-4 rounded-xl border bg-muted/20 hover:bg-muted/30 transition-colors gap-4">
                <div className="space-y-1">
                  <p className="font-semibold text-sm flex items-center gap-2 text-foreground">
                    <FileUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    Restore dari File JSON ke Firebase
                  </p>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Pilih file backup JSON dari komputer untuk mengunggah dan memulihkan seluruh data langsung ke Cloud Firebase.
                  </p>
                </div>
                <div>
                  <input
                    type="file"
                    ref={fileInputRef}
                    accept=".json,application/json"
                    onChange={handleFileSelected}
                    className="hidden"
                  />
                  <Button 
                    onClick={() => fileInputRef.current?.click()} 
                    disabled={isBackingUp || isRestoring}
                    variant="outline"
                    size="sm"
                    className="w-full sm:w-auto shrink-0 gap-2 border-emerald-500/40 hover:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 font-medium"
                  >
                    {isRestoring ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Memulihkan...
                      </>
                    ) : (
                      <>
                        <FileUp className="w-4 h-4" />
                        Pilih File & Restore
                      </>
                    )}
                  </Button>
                </div>
              </div>
            </div>
          </section>
          )}
            </div>

            {/* ==================== KOLOM KANAN ==================== */}
            <div className="space-y-6 empty:hidden">
          {activeTab === "sync" && (
              <section className="bg-card border rounded-xl p-6 shadow-sm">
            <div className="mb-6">
              <h2 className="text-lg font-semibold flex items-center gap-2">
                Data Synchronization
              </h2>
              <p className="text-sm text-muted-foreground mt-1">
                Your app is designed to work completely offline to save Firebase quota.
                Use the buttons below to manually sync your data with the cloud.
              </p>
            </div>

            <div className="space-y-4">
              {/* Last Synced Status Banner */}
              <div className="p-3.5 bg-primary/5 border border-primary/20 rounded-lg flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2.5">
                  <Clock className="w-4 h-4 text-primary shrink-0" />
                  <div>
                    <p className="font-semibold text-foreground">Waktu Terakhir Disinkronkan ke Cloud:</p>
                    <p className="text-muted-foreground font-mono mt-0.5">
                      {lastSyncedAt ? (
                        <span className="text-primary font-bold">
                          {new Date(lastSyncedAt).toLocaleString("id-ID", {
                            day: "2-digit",
                            month: "short",
                            year: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                            second: "2-digit"
                          })}
                        </span>
                      ) : (
                        <span className="italic">Belum Ada Riwayat Sync</span>
                      )}
                    </p>
                  </div>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleFetchCloudSyncStatus}
                  disabled={isFetchingSyncStatus}
                  className="h-8 gap-1.5 text-xs shrink-0 self-start sm:self-auto"
                  title="Cek waktu sinkronisasi paling baru di Firebase Cloud"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isFetchingSyncStatus ? "animate-spin" : ""}`} />
                  <span>Cek Waktu Status Cloud</span>
                </Button>
              </div>

              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between p-4 rounded-lg border bg-muted/20 gap-4">
                <div>
                  <p className="font-medium text-sm">Upload Local Changes</p>
                  <p className="text-xs text-muted-foreground">Push all changes you made while offline to Firebase.</p>
                </div>
                <Button 
                  onClick={handleSyncToFirebase} 
                  disabled={isSyncingUp || isSyncingDown}
                  size="sm"
                  className="w-full sm:w-auto"
                >
                  <CloudUpload className="w-4 h-4 mr-2" />
                  {isSyncingUp ? "Uploading..." : "Sync TO Firebase"}
                </Button>
              </div>

              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between p-4 rounded-lg border bg-muted/20 gap-4">
                <div>
                  <p className="font-medium text-sm">Download Cloud Data</p>
                  <p className="text-xs text-muted-foreground">Pull the latest data from Firebase to this device.</p>
                </div>
                <Button 
                  onClick={handleSyncFromFirebase} 
                  disabled={isSyncingUp || isSyncingDown}
                  variant="outline"
                  size="sm"
                  className="w-full sm:w-auto"
                >
                  <CloudDownload className="w-4 h-4 mr-2" />
                  {isSyncingDown ? "Downloading..." : "Sync FROM Firebase"}
                </Button>
              </div>

              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between p-4 rounded-lg border bg-muted/20 gap-4">
                <div>
                  <p className="font-medium text-sm">Always Online Mode</p>
                  <p className="text-xs text-muted-foreground">If enabled, the app will always sync in the background (uses Firebase quota).</p>
                </div>
                <Button 
                  onClick={toggleNetworkMode}
                  variant={isOnline ? "default" : "secondary"}
                  size="sm"
                  className="w-full sm:w-auto"
                >
                  {isOnline ? <Server className="w-4 h-4 mr-2" /> : <ServerOff className="w-4 h-4 mr-2" />}
                  {isOnline ? "Online Mode" : "Offline Mode"}
                </Button>
              </div>

              {/* Redis Cache Sync for Viewers */}
              <div className="rounded-xl border bg-emerald-500/5 border-emerald-500/20 p-4 space-y-3">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-semibold text-sm text-foreground flex items-center gap-1.5">
                        <Zap className="w-4 h-4 text-emerald-500" />
                        Redis Dual Cache (for Viewers)
                      </p>
                      <span
                        className={cn(
                          "text-[10px] font-bold px-2.5 py-0.5 rounded-full border",
                          redisStatus?.primary?.connected
                            ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                            : "bg-destructive/10 text-destructive border-destructive/20"
                        )}
                        title={redisStatus?.primary?.message || "Primary Redis"}
                      >
                        Primary: {redisStatus?.primary?.connected ? "Online" : "Offline"}
                      </span>
                      <span
                        className={cn(
                          "text-[10px] font-bold px-2.5 py-0.5 rounded-full border",
                          redisStatus?.secondary?.connected
                            ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                            : "bg-muted text-muted-foreground border-border"
                        )}
                        title={redisStatus?.secondary?.message || "Backup Redis"}
                      >
                        Backup: {redisStatus?.secondary?.connected ? "Online" : (redisStatus?.secondary?.configured ? "Offline" : "Not Set")}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Sync mengambil data dari database yang sedang aktif (<b>{typeof window !== "undefined" && getActiveDatabaseProvider() === "postgres" ? "PostgreSQL / Supabase" : "Firebase Bawaan"}</b>).
                    </p>
                  </div>

                  <div className="flex items-center gap-2 w-full sm:w-auto flex-wrap justify-end">
                    <Button 
                      type="button"
                      onClick={() => setIsRedisConfigOpen(!isRedisConfigOpen)} 
                      variant="outline"
                      size="sm"
                      className="text-xs h-8 gap-1.5 bg-background shadow-2xs w-full sm:w-auto"
                    >
                      <SettingsIcon className="w-3.5 h-3.5" />
                      <span>{isRedisConfigOpen ? "Tutup Form URI" : "Atur Redis URI"}</span>
                      {isRedisConfigOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </Button>

                    <Button 
                      type="button"
                      onClick={handleManualSyncToRedis} 
                      disabled={isSyncingRedis}
                      variant="outline"
                      size="sm"
                      className="text-xs h-8 gap-1.5 border-emerald-500/40 hover:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 bg-background font-medium shadow-2xs w-full sm:w-auto"
                      title="Sinkronkan task dan epic dari database aktif ke Redis cache"
                    >
                      <Zap className={`w-3.5 h-3.5 ${isSyncingRedis ? "animate-spin" : ""}`} />
                      <span>{isSyncingRedis ? "Syncing..." : "Sync Both Redis"}</span>
                    </Button>
                  </div>
                </div>

                {/* Form Input Redis URI & Push ke Vercel */}
                {isRedisConfigOpen && (
                  <div className="pt-3 border-t border-emerald-500/20 space-y-3 animate-in fade-in-50 duration-200">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                      <div className="space-y-1">
                        <label className="font-semibold text-foreground flex items-center justify-between">
                          <span>Primary Redis URI (REDIS_URL) *</span>
                          <span className="text-[10px] text-muted-foreground font-normal">Upstash / Layerbase / Redis Cloud</span>
                        </label>
                        <Input
                          type="password"
                          placeholder="rediss://default:PASSWORD@endpoint.upstash.io:6379"
                          value={redisPrimaryUrl}
                          onChange={(e) => setRedisPrimaryUrl(e.target.value)}
                          className="h-8 text-xs font-mono bg-background"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="font-semibold text-foreground flex items-center justify-between">
                          <span>Backup Redis URI (REDIS_URL_2)</span>
                          <span className="text-[10px] text-muted-foreground font-normal">Opsional (Failover)</span>
                        </label>
                        <Input
                          type="password"
                          placeholder="rediss://default:PASSWORD@backup.upstash.io:6379"
                          value={redisSecondaryUrl}
                          onChange={(e) => setRedisSecondaryUrl(e.target.value)}
                          className="h-8 text-xs font-mono bg-background"
                        />
                      </div>
                    </div>

                    {redisTestMessage && (
                      <div className={cn(
                        "p-2.5 rounded-lg border text-xs flex items-center gap-2",
                        redisTestMessage.success
                          ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300"
                          : "bg-destructive/10 border-destructive/30 text-destructive"
                      )}>
                        <span>{redisTestMessage.text}</span>
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleTestRedisCustom}
                        disabled={isTestingRedis || isUpdatingRedisVercel}
                        className="gap-2 text-xs h-8 bg-background shadow-2xs font-medium"
                      >
                        <RefreshCw className={cn("w-3.5 h-3.5", isTestingRedis && "animate-spin")} />
                        <span>{isTestingRedis ? "Menguji Koneksi..." : "Uji Koneksi Redis"}</span>
                      </Button>

                      <Button
                        type="button"
                        size="sm"
                        onClick={handlePushRedisToVercel}
                        disabled={isTestingRedis || isUpdatingRedisVercel}
                        className="gap-2 text-xs h-8 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-xs"
                        title="Simpan REDIS_URL ke Vercel dan redeploy otomatis"
                      >
                        <Zap className={cn("w-3.5 h-3.5", isUpdatingRedisVercel && "animate-spin")} />
                        <span>{isUpdatingRedisVercel ? "Menyimpan ke Vercel..." : "Push Redis ke Vercel & Deploy"}</span>
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </section>
          )}

          {activeTab === "menu" && (
              <section className="bg-card border rounded-xl p-6 shadow-sm">
            <div className="mb-6">
              <h2 className="text-lg font-semibold flex items-center gap-2">
                Menu Visibility
              </h2>
              <p className="text-sm text-muted-foreground mt-1">
                Choose which menus you want to display in the sidebar and mobile navigation.
              </p>
            </div>

            {isLoading ? (
              <p className="text-sm text-muted-foreground">Loading settings...</p>
            ) : (
              <div className="space-y-4">
                {menuItems.map((item) => {
                  if (item.children) {
                    return (
                      <div key={item.name} className="space-y-2">
                        <div className="flex items-center gap-2 px-1 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                          <item.icon className="w-3.5 h-3.5" />
                          <span>{item.name}</span>
                        </div>
                        <div className="space-y-2 pl-3 border-l-2 border-primary/30">
                          {item.children.map((subItem) => {
                            const isHidden = hiddenMenus.includes(subItem.href);
                            const SubIcon = subItem.icon || item.icon;

                            return (
                              <div key={subItem.href} className="flex items-center justify-between p-3 rounded-lg border bg-muted/20 hover:bg-muted/40 transition-colors">
                                <div className="flex items-center gap-3">
                                  <div className="p-2 rounded bg-background shadow-sm border">
                                    <SubIcon className="w-4 h-4 text-primary" />
                                  </div>
                                  <div>
                                    <p className="font-medium text-sm">{subItem.name}</p>
                                    <p className="text-xs text-muted-foreground">{subItem.href}</p>
                                  </div>
                                </div>
                                
                                <div className="flex items-center gap-4">
                                  <span className="text-xs font-medium flex items-center gap-1 sm:min-w-[60px] justify-end">
                                    {isHidden ? (
                                      <><EyeOff className="w-4 h-4 sm:w-3 sm:h-3 text-muted-foreground" /> <span className="text-muted-foreground hidden sm:inline">Hidden</span></>
                                    ) : (
                                      <><Eye className="w-4 h-4 sm:w-3 sm:h-3 text-primary" /> <span className="text-primary hidden sm:inline">Visible</span></>
                                    )}
                                  </span>
                                  <Switch 
                                    checked={!isHidden} 
                                    onCheckedChange={() => toggleMenu(subItem.href)}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  }

                  const isHidden = hiddenMenus.includes(item.href || "");
                  // Cannot hide dashboard
                  const isDisabled = item.href === "/";
                  
                  return (
                    <div key={item.href || item.name} className="flex items-center justify-between p-3 rounded-lg border bg-muted/20 hover:bg-muted/40 transition-colors">
                      <div className="flex items-center gap-3">
                        <div className="p-2 rounded bg-background shadow-sm border">
                          <item.icon className="w-4 h-4 text-primary" />
                        </div>
                        <div>
                          <p className="font-medium text-sm">{item.name}</p>
                          <p className="text-xs text-muted-foreground">{item.href}</p>
                        </div>
                      </div>
                      
                      <div className="flex items-center gap-4">
                        <span className="text-xs font-medium flex items-center gap-1 sm:min-w-[60px] justify-end">
                          {isHidden ? (
                            <><EyeOff className="w-4 h-4 sm:w-3 sm:h-3 text-muted-foreground" /> <span className="text-muted-foreground hidden sm:inline">Hidden</span></>
                          ) : (
                            <><Eye className="w-4 h-4 sm:w-3 sm:h-3 text-primary" /> <span className="text-primary hidden sm:inline">Visible</span></>
                          )}
                        </span>
                        <Switch 
                          checked={!isHidden} 
                          onCheckedChange={() => toggleMenu(item.href || "")}
                          disabled={isDisabled}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
          )}

              {/* Application Credit Section */}
          {activeTab === "about" && (
          <section className="bg-card border rounded-xl p-6 shadow-sm">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-full bg-primary/10 border border-primary/20 text-primary flex items-center justify-center font-extrabold text-base shrink-0">
                JA
              </div>
              <div>
                <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Application Credit</p>
                <p className="text-base font-bold text-foreground mt-0.5">
                  Created by <span className="text-primary">Jonathan Alva</span>
                </p>
                <a 
                  href="mailto:jonathan.alva97@yahoo.com" 
                  className="text-xs text-muted-foreground hover:text-primary transition-colors font-mono inline-block mt-0.5"
                >
                  jonathan.alva97@yahoo.com
                </a>
              </div>
            </div>
          </section>
          )}
            </div>

          </div>
        </div>
      </PanelContent>
    </Panel>
  );
}
