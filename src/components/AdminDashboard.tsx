import {
  Activity,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Box,
  Download,
  Eye,
  FileDown,
  FolderKanban,
  Grid2x2,
  HardDrive,
  KeyRound,
  LayoutDashboard,
  List,
  Megaphone,
  Menu,
  Moon,
  Pencil,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  UserCheck,
  Users,
  UserX,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  PROJECT_TEMPLATES,
  type ProjectTemplateId,
} from '../data/projectTemplates';
import {
  BUILTIN_HOME_LABELS,
  deleteCustomStarterTemplate,
  estimateStorageUsageBytes,
  formatBytes,
  formatSiteArea,
  moveTemplateConfig,
  promoteProjectToTemplate,
  recordActivityEvent,
  toggleTemplateConfig,
  updatePlatformSettings,
  type ActivityEvent,
  type ActivityEventType,
  type CustomStarterTemplate,
  type ExportFormatCode,
  type PlatformSettings,
} from '../utils/adminService';
import {
  deleteUserAccount,
  resetUserPassword,
  setUserStatus,
  setUserSystemRole,
  updateUserDetails,
  type AccountStatus,
  type PublicUser,
  type StudioRole,
  type SystemRole,
} from '../utils/authService';
import {
  formatRelativeTime,
  type RecentProjectEntry,
} from '../utils/recentProjects';
import { DriftcadLogo } from './DriftcadLogo';
import { ProjectThumbnail } from './ProjectThumbnail';

type AdminTab = 'overview' | 'users' | 'projects' | 'settings';

const STUDIO_ROLES: StudioRole[] = [
  'Student',
  'Architect',
  'Urban Planner',
  'Interior Designer',
  'Instructor',
];

const EVENT_TYPE_LABEL: Record<ActivityEventType, string> = {
  signup: 'Signup',
  login: 'Login',
  project_created: 'Project',
  project_deleted: 'Deleted',
  export: 'Export',
  template_promoted: 'Template',
  user_updated: 'User Admin',
  settings_updated: 'Settings',
};

const EVENT_BADGE_STYLE: Record<ActivityEventType, string> = {
  signup: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70',
  login: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  project_created: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800/70',
  project_deleted: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800/70',
  export: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800/70',
  template_promoted: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70',
  user_updated: 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/50 dark:text-violet-300 dark:border-violet-800/70',
  settings_updated: 'bg-cyan-50 text-cyan-800 border-cyan-200 dark:bg-cyan-950/50 dark:text-cyan-300 dark:border-cyan-800/70',
};

interface AdminDashboardProps {
  currentUser: PublicUser;
  users: PublicUser[];
  projects: RecentProjectEntry[];
  events: ActivityEvent[];
  settings: PlatformSettings;
  customTemplates: CustomStarterTemplate[];
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onGoHome: () => void;
  onRefreshAll: () => void;
  onNotify: (kind: 'info' | 'error', text: string) => void;
  onInspectProject: (entry: RecentProjectEntry, view: '2d' | '3d') => void;
  onExportProjectJson: (entry: RecentProjectEntry) => void;
  onExportProjectPdf: (entry: RecentProjectEntry) => void;
  onDeleteProject: (entry: RecentProjectEntry) => void;
  onDeleteUserProjects: (userId: string, deleteProjects: boolean) => void;
  onSettingsChanged: (settings: PlatformSettings) => void;
  onCustomTemplatesChanged: (list: CustomStarterTemplate[]) => void;
}

export function AdminDashboard({
  currentUser,
  users,
  projects,
  events,
  settings,
  customTemplates,
  theme,
  onToggleTheme,
  onGoHome,
  onRefreshAll,
  onNotify,
  onInspectProject,
  onExportProjectJson,
  onExportProjectPdf,
  onDeleteProject,
  onDeleteUserProjects,
  onSettingsChanged,
  onCustomTemplatesChanged,
}: AdminDashboardProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Overview state
  const [eventFilter, setEventFilter] = useState<ActivityEventType | 'all'>('all');

  // Users tab state
  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState<StudioRole | 'all'>('all');
  const [userAccessFilter, setUserAccessFilter] = useState<SystemRole | 'all'>('all');
  const [userStatusFilter, setUserStatusFilter] = useState<AccountStatus | 'all'>('all');
  const [editingUser, setEditingUser] = useState<PublicUser | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editStudio, setEditStudio] = useState('');
  const [editRole, setEditRole] = useState<StudioRole>('Architect');
  const [resetUser, setResetUser] = useState<PublicUser | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [deletingUser, setDeletingUser] = useState<PublicUser | null>(null);
  const [deleteOwnedProjects, setDeleteOwnedProjects] = useState(false);

  // Projects tab state
  const [projectSearch, setProjectSearch] = useState('');
  const [projectOwnerFilter, setProjectOwnerFilter] = useState<string>('all');
  const [projectViewMode, setProjectViewMode] = useState<'grid' | 'table'>('grid');
  const [confirmDeleteProjectId, setConfirmDeleteProjectId] = useState<string | null>(null);

  // Settings tab local draft for announcement text
  const [announcementDraft, setAnnouncementDraft] = useState(settings.announcementText);

  const storageStats = useMemo(
    () => estimateStorageUsageBytes(),
    [users.length, projects.length, events.length, customTemplates.length, settings]
  );

  const projectCountsByOwner = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of projects) {
      if (p.ownerId) {
        map.set(p.ownerId, (map.get(p.ownerId) ?? 0) + 1);
      }
    }
    return map;
  }, [projects]);

  // KPI metrics
  const kpis = useMemo(() => {
    const studentCount = users.filter((u) => u.role === 'Student').length;
    const architectCount = users.filter((u) => u.role === 'Architect').length;
    const plannerCount = users.filter((u) => u.role === 'Urban Planner').length;
    const activeUsersCount = users.filter((u) => u.status === 'active').length;

    const exportEvents = events.filter((e) => e.type === 'export');
    const formatCounts: Record<ExportFormatCode, number> = {
      PNG: 0,
      PDF: 0,
      DXF: 0,
      DAE: 0,
      OBJ: 0,
      MTL: 0,
      JSON: 0,
    };
    for (const ev of exportEvents) {
      if (ev.exportFormat) {
        formatCounts[ev.exportFormat] = (formatCounts[ev.exportFormat] ?? 0) + 1;
      }
    }

    const weekAgoMs = Date.now() - 7 * 86_400_000;
    const activeThisWeek = projects.filter((p) => Date.parse(p.savedAt) >= weekAgoMs).length;

    return {
      studentCount,
      architectCount,
      plannerCount,
      activeUsersCount,
      totalExports: exportEvents.length,
      formatCounts,
      activeThisWeek,
    };
  }, [users, projects, events]);

  const filteredEvents = useMemo(
    () =>
      eventFilter === 'all'
        ? events
        : events.filter((e) => e.type === eventFilter),
    [events, eventFilter]
  );

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      if (userRoleFilter !== 'all' && u.role !== userRoleFilter) return false;
      if (userAccessFilter !== 'all' && u.systemRole !== userAccessFilter) return false;
      if (userStatusFilter !== 'all' && u.status !== userStatusFilter) return false;
      if (q) {
        const hay = `${u.fullName} ${u.email} ${u.studioOrUniversity} ${u.role}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [users, userSearch, userRoleFilter, userAccessFilter, userStatusFilter]);

  const filteredProjects = useMemo(() => {
    const q = projectSearch.trim().toLowerCase();
    return projects.filter((p) => {
      if (projectOwnerFilter === 'unassigned') {
        if (p.ownerId) return false;
      } else if (projectOwnerFilter !== 'all' && p.ownerId !== projectOwnerFilter) {
        return false;
      }
      if (q) {
        const hay = `${p.projectTitle} ${p.ownerName ?? ''} ${p.ownerEmail ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [projects, projectSearch, projectOwnerFilter]);

  const openEditModal = (user: PublicUser) => {
    setEditingUser(user);
    setEditName(user.fullName);
    setEditEmail(user.email);
    setEditStudio(user.studioOrUniversity);
    setEditRole(user.role);
  };

  const handleSaveUserEdit = () => {
    if (!editingUser) return;
    const res = updateUserDetails(currentUser.id, editingUser.id, {
      fullName: editName,
      email: editEmail,
      studioOrUniversity: editStudio,
      role: editRole,
    });
    if (!res.ok) {
      onNotify('error', res.error);
      return;
    }
    recordActivityEvent({
      type: 'user_updated',
      actorName: currentUser.fullName,
      actorEmail: currentUser.email,
      summary: `Updated profile for ${res.data.fullName}`,
      detail: `${res.data.role} · ${res.data.studioOrUniversity}`,
    });
    setEditingUser(null);
    onRefreshAll();
    onNotify('info', `Updated ${res.data.fullName}.`);
  };

  const handleResetPasswordSubmit = () => {
    if (!resetUser) return;
    const res = resetUserPassword(currentUser.id, resetUser.id, newPassword);
    if (!res.ok) {
      onNotify('error', res.error);
      return;
    }
    recordActivityEvent({
      type: 'user_updated',
      actorName: currentUser.fullName,
      actorEmail: currentUser.email,
      summary: `Reset password for ${res.data.fullName}`,
    });
    setResetUser(null);
    setNewPassword('');
    onRefreshAll();
    onNotify('info', `Password reset for ${res.data.fullName}.`);
  };

  const handleToggleAdminRole = (target: PublicUser) => {
    const nextRole: SystemRole = target.systemRole === 'admin' ? 'user' : 'admin';
    const res = setUserSystemRole(currentUser.id, target.id, nextRole);
    if (!res.ok) {
      onNotify('error', res.error);
      return;
    }
    recordActivityEvent({
      type: 'user_updated',
      actorName: currentUser.fullName,
      actorEmail: currentUser.email,
      summary:
        nextRole === 'admin'
          ? `Promoted ${target.fullName} to Admin`
          : `Demoted ${target.fullName} to Standard User`,
    });
    onRefreshAll();
    onNotify('info', `${target.fullName} is now ${nextRole === 'admin' ? 'an Admin' : 'a Standard User'}.`);
  };

  const handleToggleStatus = (target: PublicUser) => {
    const nextStatus: AccountStatus = target.status === 'active' ? 'suspended' : 'active';
    const res = setUserStatus(currentUser.id, target.id, nextStatus);
    if (!res.ok) {
      onNotify('error', res.error);
      return;
    }
    recordActivityEvent({
      type: 'user_updated',
      actorName: currentUser.fullName,
      actorEmail: currentUser.email,
      summary: `${nextStatus === 'suspended' ? 'Suspended' : 'Activated'} account ${target.fullName}`,
    });
    onRefreshAll();
    onNotify(
      'info',
      `${target.fullName} has been ${nextStatus === 'suspended' ? 'suspended' : 'reactivated'}.`
    );
  };

  const handleConfirmDeleteUser = () => {
    if (!deletingUser) return;
    const res = deleteUserAccount(currentUser.id, deletingUser.id);
    if (!res.ok) {
      onNotify('error', res.error);
      return;
    }
    onDeleteUserProjects(deletingUser.id, deleteOwnedProjects);
    recordActivityEvent({
      type: 'user_updated',
      actorName: currentUser.fullName,
      actorEmail: currentUser.email,
      summary: `Deleted user ${deletingUser.fullName}`,
      detail: deleteOwnedProjects ? 'Deleted owned projects' : 'Retained projects as unassigned',
    });
    setDeletingUser(null);
    setDeleteOwnedProjects(false);
    onRefreshAll();
    onNotify('info', `Deleted ${deletingUser.fullName}.`);
  };

  const handlePromoteTemplate = (entry: RecentProjectEntry) => {
    if (!entry.snapshot) {
      onNotify('error', 'This project has no saved geometry snapshot to promote.');
      return;
    }
    const res = promoteProjectToTemplate({
      sourceProjectId: entry.id,
      title: entry.projectTitle,
      ownerName: entry.ownerName ?? 'Studio Member',
      promotedBy: currentUser.fullName,
      snapshot: entry.snapshot,
    });
    onSettingsChanged(res.settings);
    onCustomTemplatesChanged([res.template, ...customTemplates]);
    onRefreshAll();
    onNotify('info', `Promoted "${entry.projectTitle}" to Home Page Starter Templates.`);
  };

  const handleUpdateSettings = (patch: Partial<PlatformSettings>, note: string) => {
    const next = updatePlatformSettings(patch);
    onSettingsChanged(next);
    recordActivityEvent({
      type: 'settings_updated',
      actorName: currentUser.fullName,
      actorEmail: currentUser.email,
      summary: note,
    });
    onRefreshAll();
    onNotify('info', note);
  };

  const navItems: Array<{ id: AdminTab; label: string; icon: typeof LayoutDashboard; count?: number }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'users', label: 'Users Management', icon: Users, count: users.length },
    { id: 'projects', label: 'All Projects', icon: FolderKanban, count: projects.length },
    { id: 'settings', label: 'Site & Templates', icon: Settings },
  ];

  const storagePct = Math.min(
    100,
    Math.round((storageStats.totalBytes / storageStats.quotaEstimateBytes) * 100)
  );

  return (
    <div
      data-testid="admin-dashboard"
      className="h-screen w-screen flex bg-[#f7f8fa] dark:bg-[#0b1220] text-slate-900 dark:text-slate-100 overflow-hidden transition-colors"
    >
      {/* Mobile Sidebar Overlay */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/50 lg:hidden"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      {/* Left Sidebar */}
      <aside
        className={`fixed lg:static inset-y-0 left-0 z-50 w-64 shrink-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col transition-transform lg:translate-x-0 ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-14 px-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onGoHome}
            className="flex items-center gap-2 text-sm font-bold tracking-tight text-slate-900 dark:text-slate-100 cursor-pointer"
          >
            <DriftcadLogo size={24} />
            <span>Driftcad Admin</span>
          </button>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close navigation menu"
            className="lg:hidden p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav aria-label="Admin sections" className="flex-1 p-3 space-y-1 overflow-y-auto studio-scroll">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`admin-tab-${item.id}`}
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileNavOpen(false);
                }}
                className={`w-full h-9 px-3 rounded-md text-xs font-medium flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                  active
                    ? 'bg-slate-900 dark:bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {item.count !== undefined && (
                  <span
                    className={`font-mono text-[10px] tabular-nums px-1.5 py-0.5 rounded ${
                      active
                        ? 'bg-white/20 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <div className="flex items-center gap-2.5 px-2 py-1.5">
            <div className="w-8 h-8 rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-800 dark:text-indigo-200 border border-indigo-200 dark:border-indigo-800 flex items-center justify-center text-xs font-bold shrink-0">
              {currentUser.fullName.slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                {currentUser.fullName}
              </div>
              <div className="text-[10px] text-indigo-700 dark:text-indigo-400 font-medium flex items-center gap-1">
                <ShieldCheck className="w-3 h-3" />
                <span>Administrator</span>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onGoHome}
            className="w-full h-8 px-3 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Home</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
        {/* Top Header */}
        <header className="h-14 shrink-0 px-4 sm:px-6 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-1.5 rounded-md border border-slate-200 dark:border-slate-700 cursor-pointer"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 truncate">
                {activeTab === 'overview' && 'Platform Analytics Overview'}
                {activeTab === 'users' && 'Users Management'}
                {activeTab === 'projects' && 'All Projects Inspector & Moderation'}
                {activeTab === 'settings' && 'Site Settings & Template Manager'}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800/80">
              <Shield className="w-3 h-3" />
              <span>Admin Access</span>
            </span>
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Toggle theme"
              className="w-8 h-8 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-amber-300 cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {/* Scrollable Body */}
        <main className="flex-1 min-h-0 overflow-y-auto studio-scroll p-4 sm:p-6">
          <div className="max-w-7xl mx-auto space-y-6">
            {/* ============== TAB 1: OVERVIEW ============== */}
            {activeTab === 'overview' && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                    <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                      <span>Total Registered Users</span>
                      <Users className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    </div>
                    <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-50">
                      {users.length}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      <span>{kpis.studentCount} Student</span>
                      <span>·</span>
                      <span>{kpis.architectCount} Architect</span>
                      <span>·</span>
                      <span>{kpis.plannerCount} Planner</span>
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                    <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                      <span>Total Created Projects</span>
                      <FolderKanban className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    </div>
                    <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-50">
                      {projects.length}
                    </div>
                    <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                        {kpis.activeThisWeek}
                      </span>{' '}
                      active this week
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                    <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                      <span>Total Exported Files</span>
                      <FileDown className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                    </div>
                    <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-50">
                      {kpis.totalExports}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5 text-[10px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      <span>PNG {kpis.formatCounts.PNG}</span>
                      <span>·</span>
                      <span>PDF {kpis.formatCounts.PDF}</span>
                      <span>·</span>
                      <span>DXF {kpis.formatCounts.DXF}</span>
                      <span>·</span>
                      <span>3D {kpis.formatCounts.DAE + kpis.formatCounts.OBJ}</span>
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                    <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                      <span>Browser Storage Used</span>
                      <HardDrive className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                    </div>
                    <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-50">
                      {formatBytes(storageStats.totalBytes)}
                    </div>
                    <div className="mt-2">
                      <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-slate-900 dark:bg-blue-500 transition-all"
                          style={{ width: `${Math.max(2, storagePct)}%` }}
                        />
                      </div>
                      <div className="mt-1 text-[10px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        {storagePct}% of ~5 MB local quota
                      </div>
                    </div>
                  </div>
                </div>

                {/* Exports & Storage Breakdown + Activity Log Feed */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                  <section className="lg:col-span-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5">
                    <div>
                      <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Export Format Breakdown
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Live counts from project export actions
                      </p>
                      <div className="mt-4 space-y-2.5">
                        {(['PNG', 'PDF', 'DXF', 'DAE', 'OBJ', 'JSON'] as ExportFormatCode[]).map((fmt) => {
                          const count = kpis.formatCounts[fmt] ?? 0;
                          const pct = kpis.totalExports > 0 ? Math.round((count / kpis.totalExports) * 100) : 0;
                          return (
                            <div key={fmt} className="space-y-1">
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-mono font-medium text-slate-700 dark:text-slate-300">
                                  {fmt}
                                </span>
                                <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                  {count}
                                </span>
                              </div>
                              <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-blue-600 dark:bg-blue-500"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
                      <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-2.5">
                        Storage Allocation
                      </h3>
                      <div className="space-y-1.5">
                        {storageStats.breakdown.map((row) => (
                          <div key={row.label} className="flex items-center justify-between text-xs">
                            <span className="text-slate-600 dark:text-slate-400">{row.label}</span>
                            <span className="font-mono tabular-nums text-slate-900 dark:text-slate-200">
                              {formatBytes(row.bytes)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </section>

                  <section className="lg:col-span-8 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col overflow-hidden">
                    <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <Activity className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          Activity Log Feed
                        </h2>
                      </div>
                      <select
                        value={eventFilter}
                        onChange={(e) => setEventFilter(e.target.value as ActivityEventType | 'all')}
                        aria-label="Filter activity events"
                        className="h-8 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-700 dark:text-slate-200"
                      >
                        <option value="all">All events ({events.length})</option>
                        <option value="signup">Signups</option>
                        <option value="login">Logins</option>
                        <option value="project_created">Projects created</option>
                        <option value="export">Exports</option>
                        <option value="template_promoted">Template promotions</option>
                        <option value="user_updated">User admin actions</option>
                        <option value="settings_updated">Settings updates</option>
                      </select>
                    </div>

                    <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[420px] overflow-y-auto studio-scroll">
                      {filteredEvents.length === 0 ? (
                        <div className="p-8 text-center text-xs text-slate-500">
                          No matching activity events yet.
                        </div>
                      ) : (
                        filteredEvents.map((ev) => (
                          <div key={ev.id} className="px-4 py-3 flex items-start justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold uppercase tracking-wide ${EVENT_BADGE_STYLE[ev.type]}`}
                                >
                                  {ev.exportFormat ? `${EVENT_TYPE_LABEL[ev.type]} · ${ev.exportFormat}` : EVENT_TYPE_LABEL[ev.type]}
                                </span>
                                <span className="text-xs font-medium text-slate-900 dark:text-slate-100">
                                  {ev.summary}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {ev.actorName}
                                {ev.actorEmail ? ` (${ev.actorEmail})` : ''}
                                {ev.detail ? ` · ${ev.detail}` : ''}
                              </div>
                            </div>
                            <span className="font-mono text-[10px] text-slate-400 whitespace-nowrap shrink-0 mt-0.5">
                              {formatRelativeTime(ev.timestamp)}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </section>
                </div>
              </>
            )}

            {/* ============== TAB 2: USERS MANAGEMENT ============== */}
            {activeTab === 'users' && (
              <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2.5">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Search by name, email, or studio..."
                      className="w-full h-9 pl-8 pr-3 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <select
                    value={userRoleFilter}
                    onChange={(e) => setUserRoleFilter(e.target.value as StudioRole | 'all')}
                    className="h-9 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                  >
                    <option value="all">All Roles</option>
                    {STUDIO_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                  <select
                    value={userAccessFilter}
                    onChange={(e) => setUserAccessFilter(e.target.value as SystemRole | 'all')}
                    className="h-9 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                  >
                    <option value="all">All Access</option>
                    <option value="admin">Admin</option>
                    <option value="user">User</option>
                  </select>
                  <select
                    value={userStatusFilter}
                    onChange={(e) => setUserStatusFilter(e.target.value as AccountStatus | 'all')}
                    className="h-9 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                  >
                    <option value="all">All Status</option>
                    <option value="active">Active</option>
                    <option value="suspended">Suspended</option>
                  </select>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/50 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        <th className="py-2.5 px-4">User</th>
                        <th className="py-2.5 px-3">Studio / University</th>
                        <th className="py-2.5 px-3">Role</th>
                        <th className="py-2.5 px-3">System Access</th>
                        <th className="py-2.5 px-3 text-right">Projects</th>
                        <th className="py-2.5 px-3">Joined</th>
                        <th className="py-2.5 px-3">Status</th>
                        <th className="py-2.5 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                      {filteredUsers.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="py-10 text-center text-slate-500">
                            No users match your filters.
                          </td>
                        </tr>
                      ) : (
                        filteredUsers.map((u) => {
                          const pCount = projectCountsByOwner.get(u.id) ?? 0;
                          const isSelf = u.id === currentUser.id;
                          return (
                            <tr
                              key={u.id}
                              data-testid={`admin-user-row-${u.id}`}
                              className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40"
                            >
                              <td className="py-3 px-4">
                                <div className="font-semibold text-slate-900 dark:text-slate-100">
                                  {u.fullName}
                                  {isSelf && (
                                    <span className="ml-1.5 text-[10px] font-medium text-blue-600 dark:text-blue-400">
                                      (You)
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {u.email}
                                </div>
                              </td>
                              <td className="py-3 px-3 text-slate-700 dark:text-slate-300">
                                {u.studioOrUniversity}
                              </td>
                              <td className="py-3 px-3 text-slate-700 dark:text-slate-300">
                                {u.role}
                              </td>
                              <td className="py-3 px-3">
                                <button
                                  type="button"
                                  onClick={() => handleToggleAdminRole(u)}
                                  title={
                                    u.systemRole === 'admin'
                                      ? 'Click to demote to Standard User'
                                      : 'Click to promote to Admin'
                                  }
                                  className={`px-2 py-0.5 rounded border text-[11px] font-semibold cursor-pointer transition-colors ${
                                    u.systemRole === 'admin'
                                      ? 'bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800'
                                      : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                                  }`}
                                >
                                  {u.systemRole === 'admin' ? 'Admin' : 'User'}
                                </button>
                              </td>
                              <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                                {pCount}
                              </td>
                              <td className="py-3 px-3 font-mono text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                {new Date(u.joinedAt).toLocaleDateString()}
                              </td>
                              <td className="py-3 px-3">
                                <span
                                  className={`inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-medium ${
                                    u.status === 'active'
                                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70'
                                      : 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800/70'
                                  }`}
                                >
                                  {u.status === 'active' ? 'Active' : 'Suspended'}
                                </span>
                              </td>
                              <td className="py-3 px-4">
                                <div className="flex items-center justify-end gap-1">
                                  <button
                                    type="button"
                                    onClick={() => openEditModal(u)}
                                    title="Edit user details"
                                    className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setResetUser(u);
                                      setNewPassword('');
                                    }}
                                    title="Reset password"
                                    className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
                                  >
                                    <KeyRound className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isSelf}
                                    onClick={() => handleToggleStatus(u)}
                                    title={u.status === 'active' ? 'Suspend account' : 'Activate account'}
                                    className="p-1.5 rounded hover:bg-amber-50 dark:hover:bg-amber-950/40 text-amber-700 dark:text-amber-400 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                                  >
                                    {u.status === 'active' ? (
                                      <UserX className="w-3.5 h-3.5" />
                                    ) : (
                                      <UserCheck className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isSelf}
                                    onClick={() => {
                                      setDeletingUser(u);
                                      setDeleteOwnedProjects(false);
                                    }}
                                    title="Delete user"
                                    className="p-1.5 rounded hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {/* ============== TAB 3: ALL PROJECTS INSPECTOR ============== */}
            {activeTab === 'projects' && (
              <div className="space-y-4">
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 flex flex-wrap items-center gap-2.5">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={projectSearch}
                      onChange={(e) => setProjectSearch(e.target.value)}
                      placeholder="Search project title, owner name, or email..."
                      className="w-full h-9 pl-8 pr-3 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                    />
                  </div>
                  <select
                    value={projectOwnerFilter}
                    onChange={(e) => setProjectOwnerFilter(e.target.value)}
                    className="h-9 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                  >
                    <option value="all">All Owners ({projects.length})</option>
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.fullName} ({projectCountsByOwner.get(u.id) ?? 0})
                      </option>
                    ))}
                    <option value="unassigned">Unassigned / Guest</option>
                  </select>
                  <div className="flex items-center p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700">
                    <button
                      type="button"
                      onClick={() => setProjectViewMode('grid')}
                      aria-label="Grid view"
                      className={`p-1.5 rounded cursor-pointer ${
                        projectViewMode === 'grid'
                          ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-500'
                      }`}
                    >
                      <Grid2x2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setProjectViewMode('table')}
                      aria-label="Table view"
                      className={`p-1.5 rounded cursor-pointer ${
                        projectViewMode === 'table'
                          ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-500'
                      }`}
                    >
                      <List className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {filteredProjects.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 py-14 text-center text-xs text-slate-500">
                    No projects match your current filter.
                  </div>
                ) : projectViewMode === 'grid' ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                    {filteredProjects.map((entry) => {
                      const isConfirmDel = confirmDeleteProjectId === entry.id;
                      return (
                        <article
                          key={entry.id}
                          data-testid={`admin-project-card-${entry.id}`}
                          className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col"
                        >
                          <ProjectThumbnail
                            geometry={entry.thumbnail}
                            alt={`Preview of ${entry.projectTitle}`}
                            className="h-36"
                          />
                          <div className="p-4 flex-1 flex flex-col gap-2.5">
                            <div>
                              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                {entry.projectTitle}
                              </h3>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                {entry.ownerName ?? 'Guest / Local'} · {entry.ownerEmail ?? 'unassigned'}
                              </p>
                              <div className="mt-1.5 flex flex-wrap gap-x-2 gap-y-0.5 font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-400">
                                <span>{formatSiteArea(entry.siteAreaSqM, settings.defaultUnitSystem)}</span>
                                <span>·</span>
                                <span>{entry.levelCount} {entry.levelCount === 1 ? 'level' : 'levels'}</span>
                                <span>·</span>
                                <span>{formatRelativeTime(entry.savedAt)}</span>
                              </div>
                            </div>

                            <div className="mt-auto pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                              <div className="grid grid-cols-2 gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => onInspectProject(entry, '2d')}
                                  className="h-8 px-2.5 rounded bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 text-white text-[11px] font-medium flex items-center justify-center gap-1 cursor-pointer"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  <span>Inspect 2D</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onInspectProject(entry, '3d')}
                                  className="h-8 px-2.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-medium flex items-center justify-center gap-1 cursor-pointer"
                                >
                                  <Box className="w-3.5 h-3.5" />
                                  <span>Inspect 3D</span>
                                </button>
                              </div>
                              <div className="flex items-center justify-between gap-1">
                                <button
                                  type="button"
                                  onClick={() => handlePromoteTemplate(entry)}
                                  className="h-7 px-2 rounded border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 text-amber-800 dark:text-amber-300 text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                                >
                                  <Sparkles className="w-3 h-3" />
                                  <span>Promote Template</span>
                                </button>
                                <div className="flex items-center gap-0.5">
                                  <button
                                    type="button"
                                    onClick={() => onExportProjectJson(entry)}
                                    title="Export JSON"
                                    className="px-1.5 py-1 rounded text-[10px] font-mono font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                  >
                                    JSON
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onExportProjectPdf(entry)}
                                    title="Export PDF"
                                    className="px-1.5 py-1 rounded text-[10px] font-mono font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                  >
                                    PDF
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (isConfirmDel) {
                                        onDeleteProject(entry);
                                        setConfirmDeleteProjectId(null);
                                      } else {
                                        setConfirmDeleteProjectId(entry.id);
                                      }
                                    }}
                                    onBlur={() => {
                                      if (isConfirmDel) setConfirmDeleteProjectId(null);
                                    }}
                                    className={`px-1.5 py-1 rounded text-[11px] font-medium flex items-center gap-1 cursor-pointer ${
                                      isConfirmDel
                                        ? 'bg-red-600 text-white'
                                        : 'text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40'
                                    }`}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    {isConfirmDel && <span>Confirm?</span>}
                                  </button>
                                </div>
                              </div>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                ) : (
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          <th className="py-2.5 px-4">Project</th>
                          <th className="py-2.5 px-3">Owner</th>
                          <th className="py-2.5 px-3 text-right">Site Area</th>
                          <th className="py-2.5 px-3 text-right">Levels</th>
                          <th className="py-2.5 px-3">Updated</th>
                          <th className="py-2.5 px-4 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                        {filteredProjects.map((entry) => (
                          <tr key={entry.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                            <td className="py-2.5 px-4 font-semibold text-slate-900 dark:text-slate-100">
                              {entry.projectTitle}
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="text-slate-800 dark:text-slate-200">{entry.ownerName ?? 'Guest / Local'}</div>
                              <div className="text-[11px] text-slate-500">{entry.ownerEmail ?? 'unassigned'}</div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              {formatSiteArea(entry.siteAreaSqM, settings.defaultUnitSystem)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              {entry.levelCount}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                              {formatRelativeTime(entry.savedAt)}
                            </td>
                            <td className="py-2.5 px-4">
                              <div className="flex items-center justify-end gap-1">
                                <button
                                  type="button"
                                  onClick={() => onInspectProject(entry, '2d')}
                                  className="px-2 py-1 rounded bg-slate-900 dark:bg-blue-600 text-white text-[11px] font-medium cursor-pointer"
                                >
                                  2D
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onInspectProject(entry, '3d')}
                                  className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-medium cursor-pointer"
                                >
                                  3D
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handlePromoteTemplate(entry)}
                                  title="Promote to Starter Template"
                                  className="p-1.5 rounded text-amber-700 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer"
                                >
                                  <Sparkles className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onExportProjectJson(entry)}
                                  title="Export JSON"
                                  className="p-1.5 rounded text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDeleteProject(entry)}
                                  title="Delete project"
                                  className="p-1.5 rounded text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* ============== TAB 4: SITE & TEMPLATES ============== */}
            {activeTab === 'settings' && (
              <div className="space-y-6">
                {/* Announcement Banner Settings */}
                <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <Megaphone className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      <div>
                        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          Platform Announcement Banner
                        </h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Optional notice strip displayed across the top of the Home Page
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      data-testid="toggle-announcement-btn"
                      onClick={() =>
                        handleUpdateSettings(
                          { announcementEnabled: !settings.announcementEnabled },
                          settings.announcementEnabled
                            ? 'Disabled Home Page announcement banner'
                            : 'Enabled Home Page announcement banner'
                        )
                      }
                      className={`h-8 px-3 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                        settings.announcementEnabled
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {settings.announcementEnabled ? 'Enabled' : 'Disabled'}
                    </button>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={announcementDraft}
                      onChange={(e) => setAnnouncementDraft(e.target.value)}
                      maxLength={220}
                      placeholder="e.g. New: Irregular Site Polygons & 3D SketchUp Export now live!"
                      className="flex-1 h-9 px-3 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateSettings(
                          { announcementText: announcementDraft.trim() || settings.announcementText },
                          'Updated Home Page announcement message'
                        )
                      }
                      className="h-9 px-4 rounded-md bg-slate-900 dark:bg-blue-600 text-white text-xs font-semibold cursor-pointer shrink-0"
                    >
                      Save Banner
                    </button>
                  </div>

                  {settings.announcementEnabled && (
                    <div className="rounded-md bg-blue-700 text-white px-4 py-2 text-xs font-medium text-center">
                      Preview: {announcementDraft || settings.announcementText}
                    </div>
                  )}
                </section>

                {/* Feature Toggles */}
                <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Platform Feature Toggles
                  </h2>

                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    <div className="py-3 flex items-center justify-between gap-4">
                      <div>
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          Allow Guest Mode Access
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Let visitors launch the workspace without creating an account
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          handleUpdateSettings(
                            { allowGuestMode: !settings.allowGuestMode },
                            settings.allowGuestMode
                              ? 'Disabled Guest Mode access'
                              : 'Enabled Guest Mode access'
                          )
                        }
                        className={`h-8 px-3 rounded-md text-xs font-semibold cursor-pointer ${
                          settings.allowGuestMode
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {settings.allowGuestMode ? 'Allowed' : 'Restricted'}
                      </button>
                    </div>

                    <div className="py-3 flex items-center justify-between gap-4">
                      <div>
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          Default Unit System
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Display site areas on Home and Admin cards in Metric (m²) or Imperial (ft²)
                        </div>
                      </div>
                      <div className="flex items-center p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700">
                        {(['metric', 'imperial'] as const).map((unit) => (
                          <button
                            key={unit}
                            type="button"
                            onClick={() =>
                              handleUpdateSettings(
                                { defaultUnitSystem: unit },
                                `Set default unit system to ${unit === 'metric' ? 'Metric (m²)' : 'Imperial (ft²)'}`
                              )
                            }
                            className={`h-7 px-3 rounded text-xs font-medium capitalize cursor-pointer ${
                              settings.defaultUnitSystem === unit
                                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                                : 'text-slate-500'
                            }`}
                          >
                            {unit}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="py-3 flex items-center justify-between gap-4">
                      <div>
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          Max Site Map Upload Size
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Reject map screenshot uploads larger than this limit
                        </div>
                      </div>
                      <select
                        value={settings.maxUploadSizeMb}
                        onChange={(e) =>
                          handleUpdateSettings(
                            { maxUploadSizeMb: Number(e.target.value) },
                            `Updated max site map upload size to ${e.target.value} MB`
                          )
                        }
                        className="h-8 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono"
                      >
                        {[2, 5, 10, 15, 25, 50].map((mb) => (
                          <option key={mb} value={mb}>
                            {mb} MB
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </section>

                {/* Manage Starter Templates */}
                <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                  <div className="p-5 border-b border-slate-200 dark:border-slate-800">
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Manage Starter Templates ({settings.templateConfigs.length})
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Enable, disable, reorder, or delete templates shown in the Home Page gallery
                    </p>
                  </div>

                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {settings.templateConfigs.map((cfg, idx) => {
                      const customTpl =
                        cfg.source === 'custom'
                          ? customTemplates.find((t) => t.id === cfg.id)
                          : null;
                      const builtinTpl =
                        cfg.source === 'builtin'
                          ? PROJECT_TEMPLATES.find((t) => t.id === (cfg.id as ProjectTemplateId))
                          : null;
                      const label =
                        customTpl?.name ??
                        (builtinTpl ? BUILTIN_HOME_LABELS[builtinTpl.id]?.displayTitle ?? builtinTpl.name : cfg.id);
                      const subtitle =
                        customTpl?.subtitle ??
                        (builtinTpl ? BUILTIN_HOME_LABELS[builtinTpl.id]?.tagLine ?? builtinTpl.subtitle : '');

                      return (
                        <div
                          key={cfg.id}
                          className="px-5 py-3 flex flex-wrap items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-[10px] text-slate-400 w-5">
                                {String(idx + 1).padStart(2, '0')}
                              </span>
                              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                                {label}
                              </span>
                              <span
                                className={`px-1.5 py-0.5 rounded border text-[10px] font-medium ${
                                  cfg.source === 'custom'
                                    ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/70'
                                    : 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                                }`}
                              >
                                {cfg.source === 'custom' ? 'Promoted' : 'Built-in'}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 pl-7 truncate">
                              {subtitle}
                            </p>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => {
                                const next = moveTemplateConfig(cfg.id, 'up');
                                onSettingsChanged(next);
                              }}
                              aria-label="Move template up"
                              className="p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === settings.templateConfigs.length - 1}
                              onClick={() => {
                                const next = moveTemplateConfig(cfg.id, 'down');
                                onSettingsChanged(next);
                              }}
                              aria-label="Move template down"
                              className="p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const next = toggleTemplateConfig(cfg.id, !cfg.enabled);
                                onSettingsChanged(next);
                                onNotify('info', `${cfg.enabled ? 'Hidden' : 'Enabled'} template "${label}".`);
                              }}
                              className={`h-7 px-2.5 rounded text-[11px] font-medium cursor-pointer ${
                                cfg.enabled
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70'
                                  : 'bg-slate-100 text-slate-600 border border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
                              }`}
                            >
                              {cfg.enabled ? 'Visible' : 'Hidden'}
                            </button>
                            {cfg.source === 'custom' && (
                              <button
                                type="button"
                                onClick={() => {
                                  const next = deleteCustomStarterTemplate(cfg.id);
                                  onSettingsChanged(next);
                                  onCustomTemplatesChanged(
                                    customTemplates.filter((t) => t.id !== cfg.id)
                                  );
                                  onNotify('info', `Deleted custom template "${label}".`);
                                }}
                                aria-label="Delete custom template"
                                className="p-1.5 rounded text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              </div>
            )}
          </div>
        </main>
      </div>

      {/* Edit User Modal */}
      {editingUser && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Edit User Details</h3>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Full Name
                </label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full h-9 px-3 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Email
                </label>
                <input
                  type="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  className="w-full h-9 px-3 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Studio / University
                  </label>
                  <input
                    type="text"
                    value={editStudio}
                    onChange={(e) => setEditStudio(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Role
                  </label>
                  <select
                    value={editRole}
                    onChange={(e) => setEditRole(e.target.value as StudioRole)}
                    className="w-full h-9 px-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                  >
                    {STUDIO_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="h-8 px-3 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveUserEdit}
                className="h-8 px-4 rounded-md bg-slate-900 dark:bg-blue-600 text-white text-xs font-semibold cursor-pointer"
              >
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetUser && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-4 shadow-2xl">
            <h3 className="text-sm font-semibold">Reset Password — {resetUser.fullName}</h3>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                New Password (min. 6 characters)
              </label>
              <input
                type="password"
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Enter new password"
                className="w-full h-9 px-3 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetUser(null)}
                className="h-8 px-3 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleResetPasswordSubmit}
                className="h-8 px-4 rounded-md bg-slate-900 dark:bg-blue-600 text-white text-xs font-semibold cursor-pointer"
              >
                Update Password
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete User Confirmation Modal */}
      {deletingUser && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-4 shadow-2xl">
            <div>
              <h3 className="text-sm font-semibold text-red-700 dark:text-red-400">
                Delete User Account
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                Permanently remove <strong>{deletingUser.fullName}</strong> ({deletingUser.email})?
                They currently own {projectCountsByOwner.get(deletingUser.id) ?? 0} projects.
              </p>
            </div>

            <div className="space-y-2 text-xs">
              <label className="flex items-start gap-2.5 p-2.5 rounded-md border border-slate-200 dark:border-slate-700 cursor-pointer">
                <input
                  type="radio"
                  name="del-projects-mode"
                  checked={!deleteOwnedProjects}
                  onChange={() => setDeleteOwnedProjects(false)}
                  className="mt-0.5"
                />
                <span>
                  <strong className="block text-slate-900 dark:text-slate-100">
                    Keep their projects
                  </strong>
                  <span className="text-slate-500">
                    Reassign projects as &ldquo;Former User&rdquo; so designs remain inspectable.
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-2.5 p-2.5 rounded-md border border-red-200 dark:border-red-900/70 cursor-pointer">
                <input
                  type="radio"
                  name="del-projects-mode"
                  checked={deleteOwnedProjects}
                  onChange={() => setDeleteOwnedProjects(true)}
                  className="mt-0.5"
                />
                <span>
                  <strong className="block text-red-700 dark:text-red-400">
                    Delete all their projects
                  </strong>
                  <span className="text-slate-500">
                    Remove all projects owned by this account from storage.
                  </span>
                </span>
              </label>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingUser(null)}
                className="h-8 px-3 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteUser}
                className="h-8 px-4 rounded-md bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
              >
                Delete User
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
