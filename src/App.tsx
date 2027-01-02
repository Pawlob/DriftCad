import { AlertCircle, ArrowLeft, Box, Eye, Layers, PanelRight, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AdminDashboard } from './components/AdminDashboard';
import { AuthModal } from './components/AuthModal';
import { CalibrationModal } from './components/CalibrationModal';
import {
  CanvasWorkspace,
  type CanvasWorkspaceHandle,
} from './components/CanvasWorkspace';
import { HomePage } from './components/HomePage';
import { LeftToolDock } from './components/LeftToolDock';
import { LevelMetricsBar } from './components/LevelMetricsBar';
import { LocalFolderModal } from './components/LocalFolderModal';
import { NewProjectModal } from './components/NewProjectModal';
import { PresentationModal } from './components/PresentationModal';
import { ProgramMetricsDrawer } from './components/ProgramMetricsDrawer';
import { RightInspector } from './components/RightInspector';
import { SetbackModal } from './components/SetbackModal';
import { ShortcutsModal } from './components/ShortcutsModal';
import { StatusBar } from './components/StatusBar';
import { ThreeMassingPreview } from './components/ThreeMassingPreview';
import { TopToolbar } from './components/TopToolbar';
import { WorkspaceTour } from './components/WorkspaceTour';
import {
  PROJECT_TEMPLATES,
  type ProjectTemplateId,
} from './data/projectTemplates';
import { useCadStore } from './store/useCadStore';
import {
  getPlatformSettings,
  listActivityEvents,
  listCustomStarterTemplates,
  recordActivityEvent,
  type ActivityEvent,
  type CustomStarterTemplate,
  type PlatformSettings,
} from './utils/adminService';
import {
  getCurrentUser,
  isAdminUser,
  listUsers,
  logoutUser,
  type PublicUser,
} from './utils/authService';
import {
  getCadFileExtension,
  importCadVectorFile,
  isCadVectorFile,
} from './utils/cadVectorImport';
import {
  DEFAULT_SHEET_LAYER_FLAGS,
  sanitizeSlug,
  triggerTextDownload,
} from './utils/exportTypes';
import {
  buildProjectRecord,
  createBundleBackup,
  createEmptyDbIndex,
  deleteProjectFromFolder,
  generateProjectId,
  idbDeleteProject,
  idbGetAllProjects,
  idbGetProject,
  idbListProjects,
  idbPutProject,
  isFileSystemAccessSupported,
  loadSavedDirHandle,
  makeProjectFileName,
  parseBundleBackup,
  pickLocalFolder,
  queryFolderPermission,
  readFolderCatalog,
  readProjectFromFolder,
  requestFolderPermission,
  saveDirHandle,
  upsertDbIndexRecord,
  writeProjectToFolder,
  type FsDirectoryHandleLike,
  type LocalDbIndex,
  type LocalFolderBackend,
  type LocalFolderPermissionState,
  type LocalProjectRecord,
} from './utils/localFolderDb';
import { exportMultiPagePdf } from './utils/pdfExporter';
import {
  parseProjectFile,
  saveProjectToLocalStorage,
  serializeProjectFile,
} from './utils/projectStorage';
import {
  applyUserDeletionToProjects,
  deleteRecentProject,
  duplicateRecentProject,
  getRecentProjectSnapshot,
  listRecentProjects,
  renameRecentProject,
  saveRecentProject,
  seedDemoProjectsIfMissing,
  type RecentProjectEntry,
} from './utils/recentProjects';
import {
  hasSeenWorkspaceTour,
  markWorkspaceTourSeen,
} from './utils/tourState';

const DEMO_PROJECT_SEEDS: Array<{
  seedId: string;
  templateId: ProjectTemplateId;
  ownerId: string;
  hoursAgo: number;
}> = [
  {
    seedId: 'demo-seed-irregular-masterplan',
    templateId: 'irregular-masterplan',
    ownerId: 'user-maya-lin',
    hoursAgo: 5,
  },
  {
    seedId: 'demo-seed-commercial-corner',
    templateId: 'commercial-corner',
    ownerId: 'user-daniel-kalu',
    hoursAgo: 18,
  },
  {
    seedId: 'demo-seed-residential-villa',
    templateId: 'residential-20x30',
    ownerId: 'user-sora-takahashi',
    hoursAgo: 34,
  },
  {
    seedId: 'demo-seed-riverfront-survey',
    templateId: 'riverfront-demo',
    ownerId: 'user-admin-demo',
    hoursAgo: 56,
  },
  {
    seedId: 'demo-seed-bubble-program',
    templateId: 'bubble-program',
    ownerId: 'user-maya-lin',
    hoursAgo: 84,
  },
];

export default function App() {
  const canvasRef = useRef<CanvasWorkspaceHandle>(null);
  const [appScreen, setAppScreen] = useState<'home' | 'workspace' | 'admin'>('home');
  const [currentUser, setCurrentUser] = useState<PublicUser | null>(() =>
    getCurrentUser()
  );
  const [users, setUsers] = useState<PublicUser[]>(() => listUsers());
  const [activityEvents, setActivityEvents] = useState<ActivityEvent[]>(() =>
    listActivityEvents()
  );
  const [platformSettings, setPlatformSettings] = useState<PlatformSettings>(() =>
    getPlatformSettings()
  );
  const [customTemplates, setCustomTemplates] = useState<CustomStarterTemplate[]>(() =>
    listCustomStarterTemplates()
  );
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'signup'>('login');
  const [inspectingMeta, setInspectingMeta] = useState<{
    projectTitle: string;
    ownerName: string;
    ownerEmail: string;
  } | null>(null);
  const [tourOpen, setTourOpen] = useState(false);
  const [tourStepIndex, setTourStepIndex] = useState(0);
  const [recentProjects, setRecentProjects] = useState<RecentProjectEntry[]>(() => {
    const seededUsers = listUsers();
    const seeds = DEMO_PROJECT_SEEDS.flatMap((def) => {
      const tpl = PROJECT_TEMPLATES.find((t) => t.id === def.templateId);
      const owner = seededUsers.find((u) => u.id === def.ownerId);
      if (!tpl || !owner) return [];
      const built = tpl.build();
      const savedAt = new Date(Date.now() - def.hoursAgo * 3_600_000).toISOString();
      const snapshot = serializeProjectFile({
        projectTitle: built.projectTitle,
        pixelsPerMeter: built.pixelsPerMeter,
        levels: built.levels,
        activeLevelId: built.levels[0]?.id ?? 'level-0',
        structuralGrid: built.structuralGrid,
        layers: built.layers,
        baseMap: built.baseMap,
        entities: built.entities,
      });
      return [
        {
          id: def.seedId,
          owner: { id: owner.id, fullName: owner.fullName, email: owner.email },
          savedAt,
          snapshot,
        },
      ];
    });
    return seedDemoProjectsIfMissing(seeds);
  });
  const [polygonVertexCount, setPolygonVertexCount] = useState(0);
  const [connectorSourceLabel, setConnectorSourceLabel] = useState<string | null>(
    null
  );
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<{
    kind: 'error' | 'info';
    text: string;
  } | null>(null);

  // Local Folder Database state
  const fsSupported = isFileSystemAccessSupported();
  const dirHandleRef = useRef<FsDirectoryHandleLike | null>(null);
  const dbIndexRef = useRef<LocalDbIndex>(createEmptyDbIndex());
  const [dbBackend, setDbBackend] = useState<LocalFolderBackend>('browser');
  const [dbFolderName, setDbFolderName] = useState<string | null>(null);
  const [dbPermission, setDbPermission] =
    useState<LocalFolderPermissionState>(fsSupported ? 'prompt' : 'unsupported');
  const [dbRecords, setDbRecords] = useState<LocalProjectRecord[]>([]);
  const [dbBusy, setDbBusy] = useState(false);
  const [dbNotice, setDbNotice] = useState<{
    kind: 'info' | 'error';
    text: string;
  } | null>(null);

  const importBaseMap = useCadStore((s) => s.importBaseMap);
  const activeMode = useCadStore((s) => s.activeMode);
  const activeTool = useCadStore((s) => s.activeTool);
  const activeLevelId = useCadStore((s) => s.activeLevelId);
  const activeProjectId = useCadStore((s) => s.activeProjectId);
  const setActiveProjectId = useCadStore((s) => s.setActiveProjectId);
  const pixelsPerMeter = useCadStore((s) => s.pixelsPerMeter);
  const projectTitle = useCadStore((s) => s.projectTitle);
  const levels = useCadStore((s) => s.levels);
  const structuralGrid = useCadStore((s) => s.structuralGrid);
  const layers = useCadStore((s) => s.layers);
  const baseMap = useCadStore((s) => s.baseMap);
  const entities = useCadStore((s) => s.entities);
  const workspaceView = useCadStore((s) => s.workspaceView);
  const setWorkspaceView = useCadStore((s) => s.setWorkspaceView);
  const theme = useCadStore((s) => s.theme);
  const toggleTheme = useCadStore((s) => s.toggleTheme);
  const setSaveStatus = useCadStore((s) => s.setSaveStatus);
  const setProjectTitle = useCadStore((s) => s.setProjectTitle);
  const setActiveMode = useCadStore((s) => s.setActiveMode);
  const setActiveTool = useCadStore((s) => s.setActiveTool);
  const setNewProjectModalOpen = useCadStore((s) => s.setNewProjectModalOpen);
  const setLocalDbModalOpen = useCadStore((s) => s.setLocalDbModalOpen);
  const loadProjectData = useCadStore((s) => s.loadProjectData);
  const loadTemplate = useCadStore((s) => s.loadTemplate);

  const buildCurrentSnapshot = useCallback(
    () =>
      serializeProjectFile({
        projectTitle,
        pixelsPerMeter,
        levels,
        activeLevelId,
        structuralGrid,
        layers,
        baseMap,
        entities,
      }),
    [
      projectTitle,
      pixelsPerMeter,
      levels,
      activeLevelId,
      structuralGrid,
      layers,
      baseMap,
      entities,
    ]
  );

  const showToast = useCallback((kind: 'error' | 'info', text: string) => {
    setToastMessage({ kind, text });
  }, []);

  const currentOwnerPayload = useCallback(
    () =>
      currentUser
        ? {
            id: currentUser.id,
            fullName: currentUser.fullName,
            email: currentUser.email,
          }
        : undefined,
    [currentUser]
  );

  const refreshAdminData = useCallback(() => {
    const freshUser = getCurrentUser();
    setCurrentUser(freshUser);
    setUsers(listUsers());
    setRecentProjects(listRecentProjects());
    setActivityEvents(listActivityEvents());
    setPlatformSettings(getPlatformSettings());
    setCustomTemplates(listCustomStarterTemplates());
  }, []);

  const ensureCanEnterWorkspace = useCallback(() => {
    if (!platformSettings.allowGuestMode && !currentUser) {
      setAuthModalMode('login');
      setAuthModalOpen(true);
      showToast('info', 'Please sign in to access the workspace.');
      return false;
    }
    return true;
  }, [platformSettings.allowGuestMode, currentUser, showToast]);

  const handleOpenAuth = useCallback((mode: 'login' | 'signup' = 'login') => {
    setAuthModalMode(mode);
    setAuthModalOpen(true);
  }, []);

  const handleAuthenticated = useCallback(
    (user: PublicUser, isNewSignup: boolean) => {
      setCurrentUser(user);
      setUsers(listUsers());
      setActivityEvents(listActivityEvents());
      setAuthModalOpen(false);
      showToast(
        'info',
        isNewSignup
          ? `Welcome to Driftcad, ${user.fullName}!`
          : `Signed in as ${user.fullName}${user.systemRole === 'admin' ? ' (Admin)' : ''}.`
      );
    },
    [showToast]
  );

  const handleLogout = useCallback(() => {
    logoutUser();
    setCurrentUser(null);
    setInspectingMeta(null);
    if (appScreen === 'admin') {
      setAppScreen('home');
      if (window.location.hash === '#admin') {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
    }
    showToast('info', 'Signed out.');
  }, [appScreen, showToast]);

  const handleOpenAdminPanel = useCallback(() => {
    const fresh = getCurrentUser();
    if (!isAdminUser(fresh)) {
      showToast('error', 'Administrator access is required to open the Admin Panel.');
      setAppScreen('home');
      if (window.location.hash === '#admin') {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
      return;
    }
    setCurrentUser(fresh);
    setInspectingMeta(null);
    refreshAdminData();
    setAppScreen('admin');
    if (window.location.hash !== '#admin') {
      window.history.replaceState(null, '', '#admin');
    }
  }, [refreshAdminData, showToast]);

  // Guard direct #admin navigation and react to auth changes
  useEffect(() => {
    const checkHash = () => {
      if (window.location.hash === '#admin') {
        const fresh = getCurrentUser();
        if (isAdminUser(fresh)) {
          setCurrentUser(fresh);
          setInspectingMeta(null);
          refreshAdminData();
          setAppScreen('admin');
        } else {
          setAppScreen('home');
          window.history.replaceState(null, '', window.location.pathname + window.location.search);
          showToast('error', 'Admin Panel is restricted to administrator accounts.');
        }
      }
    };
    checkHash();
    window.addEventListener('hashchange', checkHash);
    return () => window.removeEventListener('hashchange', checkHash);
  }, [refreshAdminData, showToast]);

  // If user loses admin privileges while inside Admin screen, redirect home
  useEffect(() => {
    if (appScreen === 'admin' && !isAdminUser(currentUser)) {
      setAppScreen('home');
      if (window.location.hash === '#admin') {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
    }
  }, [appScreen, currentUser]);

  const handleStartTour = useCallback(() => {
    setWorkspaceView('2d');
    setTourStepIndex(0);
    setTourOpen(true);
  }, [setWorkspaceView]);

  const handleCompleteTour = useCallback(() => {
    markWorkspaceTourSeen('completed');
    setTourOpen(false);
    showToast('info', 'Tour complete — replay anytime from the Tour button below.');
  }, [showToast]);

  const handleSkipTour = useCallback(() => {
    markWorkspaceTourSeen('skipped');
    setTourOpen(false);
  }, []);

  // Auto-launch the interactive walkthrough the very first time a user enters the workspace
  useEffect(() => {
    if (appScreen !== 'workspace') {
      setTourOpen(false);
      return;
    }
    if (inspectingMeta || hasSeenWorkspaceTour()) return;
    const timer = window.setTimeout(() => {
      setWorkspaceView('2d');
      setTourStepIndex(0);
      setTourOpen(true);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [appScreen, inspectingMeta, setWorkspaceView]);

  // Auto-dismiss transient toast notifications
  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 4500);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  // Sync Tailwind v4 class-based dark mode on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  // Restore saved local folder handle or browser IndexedDB catalog on mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const savedHandle = await loadSavedDirHandle();
      if (cancelled) return;
      if (savedHandle) {
        dirHandleRef.current = savedHandle;
        setDbBackend('filesystem');
        setDbFolderName(savedHandle.name);
        const perm = await queryFolderPermission(savedHandle);
        if (cancelled) return;
        setDbPermission(perm);
        if (perm === 'granted') {
          try {
            const { index, records } = await readFolderCatalog(savedHandle);
            if (!cancelled) {
              dbIndexRef.current = index;
              setDbRecords(records);
            }
            return;
          } catch {
            // Fall through to IndexedDB list
          }
        }
      }
      const list = await idbListProjects();
      if (!cancelled) {
        dbIndexRef.current = {
          ...createEmptyDbIndex(),
          projects: list,
        };
        setDbRecords(list);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Helper to persist a snapshot into IndexedDB + linked folder (if connected & granted)
  const persistSnapshotToDatabase = useCallback(
    async (
      id: string,
      snapshot: ReturnType<typeof serializeProjectFile>,
      preferredFileName?: string
    ): Promise<LocalProjectRecord> => {
      const existing = dbIndexRef.current.projects.find((p) => p.id === id);
      const fileName =
        preferredFileName ||
        existing?.fileName ||
        makeProjectFileName(snapshot.projectTitle, id);
      const record = buildProjectRecord(id, fileName, snapshot);

      // Always mirror into browser IndexedDB for offline resilience
      await idbPutProject(record, snapshot);

      // Write directly into the linked local folder when permission is active
      if (dirHandleRef.current && dbBackend === 'filesystem' && dbPermission === 'granted') {
        try {
          const nextIndex = await writeProjectToFolder(
            dirHandleRef.current,
            record,
            snapshot,
            dbIndexRef.current
          );
          dbIndexRef.current = nextIndex;
          setDbRecords(nextIndex.projects);
          return record;
        } catch {
          // Keep IndexedDB mirror up to date even if folder access changed
        }
      }

      const nextIndex = upsertDbIndexRecord(dbIndexRef.current, record);
      dbIndexRef.current = nextIndex;
      setDbRecords(nextIndex.projects);
      return record;
    },
    [dbBackend, dbPermission]
  );

  // Global '?' shortcut works in both 2D Canvas and 3D Preview views
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isEditable) return;
      if (e.key === '?') {
        e.preventDefault();
        const st = useCadStore.getState();
        st.setShortcutsModalOpen(!st.shortcutsModalOpen);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Debounced auto-save to localStorage + IndexedDB + linked local folder on disk
  // Paused whenever an admin is inspecting another user's project in Read-Only mode.
  const hasMountedRef = useRef(false);
  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      return;
    }
    if (inspectingMeta) {
      return;
    }
    setSaveStatus('saving');
    const timer = window.setTimeout(async () => {
      const snapshot = buildCurrentSnapshot();
      const result = saveProjectToLocalStorage(snapshot);
      if (snapshot.entities.length > 0 || snapshot.baseMap) {
        setRecentProjects(saveRecentProject(activeProjectId, snapshot, currentOwnerPayload()));
      }
      try {
        await persistSnapshotToDatabase(activeProjectId, snapshot);
      } catch {
        // Ignore background folder write hiccups; localStorage stays intact
      }
      if (result.ok) {
        setSaveStatus('saved', snapshot.savedAt);
      } else {
        setSaveStatus('error');
      }
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [
    activeProjectId,
    buildCurrentSnapshot,
    currentOwnerPayload,
    inspectingMeta,
    persistSnapshotToDatabase,
    setSaveStatus,
  ]);

  const handleImportImageFile = useCallback(
    (file: File, options?: { activateCalibrate?: boolean }) => {
      const maxBytes = Math.max(1, platformSettings.maxUploadSizeMb) * 1024 * 1024;
      if (file.size > maxBytes) {
        showToast(
          'error',
          `"${file.name}" exceeds the ${platformSettings.maxUploadSizeMb} MB upload limit.`
        );
        return;
      }
      if (isCadVectorFile(file)) {
        const ext = getCadFileExtension(file.name)?.toUpperCase() ?? 'CAD';
        showToast('info', `Importing ${ext} vector file "${file.name}"…`);
        importCadVectorFile(file)
          .then((result) => {
            importBaseMap({
              src: result.src,
              fileName: result.fileName,
              naturalWidth: result.naturalWidth,
              naturalHeight: result.naturalHeight,
              pixelsPerMeter: result.pixelsPerMeter,
              isCalibrated: result.isCalibrated,
              sourceFormat: result.sourceFormat,
              unitLabel: result.unitLabel,
              entityCount: result.entityCount,
              layerCount: result.layerCount,
            });
            if (options?.activateCalibrate) {
              setActiveMode('site-analysis');
              setActiveTool('calibrate');
            }
            const unitNote = result.isCalibrated
              ? `scaled from ${result.unitLabel}`
              : 'unitless — calibrate scale if needed';
            const warnNote =
              result.warnings.length > 0 ? ` · ${result.warnings[0]}` : '';
            showToast(
              'info',
              `Imported ${result.fileName} (${result.entityCount.toLocaleString()} entities, ${result.layerCount} layers, ${unitNote})${warnNote}`
            );
            requestAnimationFrame(() => {
              canvasRef.current?.fitToScreen();
            });
          })
          .catch((err) => {
            const msg =
              err instanceof Error ? err.message : 'Unable to parse CAD file.';
            showToast('error', msg);
          });
        return;
      }

      const reader = new FileReader();
      reader.onload = () => {
        const src = String(reader.result);
        const img = new Image();
        img.onload = () => {
          importBaseMap({
            src,
            fileName: file.name,
            naturalWidth: img.naturalWidth || 1200,
            naturalHeight: img.naturalHeight || 800,
            sourceFormat: 'image',
          });
          if (options?.activateCalibrate) {
            setActiveMode('site-analysis');
            setActiveTool('calibrate');
            showToast('info', 'Scale Calibration active — click two known points on your site map.');
          }
          requestAnimationFrame(() => {
            canvasRef.current?.fitToScreen();
          });
        };
        img.onerror = () => {
          showToast('error', `Could not load "${file.name}" as a basemap image.`);
        };
        img.src = src;
      };
      reader.readAsDataURL(file);
    },
    [importBaseMap, platformSettings.maxUploadSizeMb, setActiveMode, setActiveTool, showToast]
  );

  const handleSaveProjectFile = useCallback(() => {
    const snapshot = serializeProjectFile({
      projectTitle,
      pixelsPerMeter,
      levels,
      activeLevelId,
      structuralGrid,
      layers,
      baseMap,
      entities,
    });
    const fileName = `${sanitizeSlug(projectTitle)}.archflow`;
    triggerTextDownload(
      JSON.stringify(snapshot, null, 2),
      fileName,
      'application/json;charset=utf-8'
    );
    setSaveStatus('saved', snapshot.savedAt);
    showToast('info', `Saved ${fileName}`);
  }, [
    projectTitle,
    pixelsPerMeter,
    levels,
    activeLevelId,
    structuralGrid,
    layers,
    baseMap,
    entities,
    setSaveStatus,
    showToast,
  ]);

  const handleOpenProjectFile = useCallback(
    (file: File) => {
      if (!ensureCanEnterWorkspace()) return;
      const reader = new FileReader();
      reader.onload = () => {
        const parsed = parseProjectFile(String(reader.result ?? ''));
        if (!parsed.ok) {
          showToast('error', `Could not open project file: ${parsed.error}`);
          return;
        }
        setInspectingMeta(null);
        loadProjectData(parsed.data);
        const nextId = useCadStore.getState().activeProjectId;
        setRecentProjects(saveRecentProject(nextId, parsed.data, currentOwnerPayload()));
        setActivityEvents(
          recordActivityEvent({
            type: 'project_created',
            actorName: currentUser?.fullName ?? 'Guest User',
            actorEmail: currentUser?.email,
            summary: `Imported project "${parsed.data.projectTitle}"`,
          })
        );
        setSaveStatus('saved', parsed.data.savedAt);
        setAppScreen('workspace');
        requestAnimationFrame(() => {
          canvasRef.current?.fitToScreen();
        });
        showToast('info', `Opened "${parsed.data.projectTitle}"`);
      };
      reader.onerror = () => {
        showToast('error', 'Failed to read the selected project file.');
      };
      reader.readAsText(file);
    },
    [currentOwnerPayload, currentUser, ensureCanEnterWorkspace, loadProjectData, setSaveStatus, showToast]
  );

  // Immediately flush auto-save and return to the Home / Projects dashboard
  const handleGoHome = useCallback(async () => {
    if (!inspectingMeta) {
      const snapshot = buildCurrentSnapshot();
      saveProjectToLocalStorage(snapshot);
      if (snapshot.entities.length > 0 || snapshot.baseMap) {
        setRecentProjects(saveRecentProject(activeProjectId, snapshot, currentOwnerPayload()));
      } else {
        setRecentProjects(listRecentProjects());
      }
      try {
        await persistSnapshotToDatabase(activeProjectId, snapshot);
      } catch {
        // Ignore background folder write hiccups
      }
      setSaveStatus('saved', snapshot.savedAt);
    } else {
      setInspectingMeta(null);
      setRecentProjects(listRecentProjects());
    }
    setActivityEvents(listActivityEvents());
    if (window.location.hash === '#admin') {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    setAppScreen('home');
  }, [
    activeProjectId,
    buildCurrentSnapshot,
    currentOwnerPayload,
    inspectingMeta,
    persistSnapshotToDatabase,
    setSaveStatus,
  ]);

  const handleHomeStartFromSiteMap = useCallback(
    (file: File) => {
      if (!ensureCanEnterWorkspace()) return;
      const maxBytes = Math.max(1, platformSettings.maxUploadSizeMb) * 1024 * 1024;
      if (file.size > maxBytes) {
        showToast(
          'error',
          `"${file.name}" exceeds the ${platformSettings.maxUploadSizeMb} MB upload limit.`
        );
        return;
      }
      setInspectingMeta(null);
      loadTemplate('blank-canvas');
      const stem = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim();
      if (stem) {
        setProjectTitle(stem);
      }
      setActiveMode('site-analysis');
      setWorkspaceView('2d');
      setAppScreen('workspace');
      setActivityEvents(
        recordActivityEvent({
          type: 'project_created',
          actorName: currentUser?.fullName ?? 'Guest User',
          actorEmail: currentUser?.email,
          summary: `Started site map project "${stem || file.name}"`,
        })
      );
      // Defer import slightly so CanvasWorkspace mounts and fits cleanly
      requestAnimationFrame(() => {
        handleImportImageFile(file, { activateCalibrate: true });
      });
    },
    [
      currentUser,
      ensureCanEnterWorkspace,
      handleImportImageFile,
      loadTemplate,
      platformSettings.maxUploadSizeMb,
      setActiveMode,
      setProjectTitle,
      setWorkspaceView,
      showToast,
    ]
  );

  const handleHomeStartBlank = useCallback(() => {
    if (!ensureCanEnterWorkspace()) return;
    setInspectingMeta(null);
    loadTemplate('blank-canvas');
    setWorkspaceView('2d');
    setActivityEvents(
      recordActivityEvent({
        type: 'project_created',
        actorName: currentUser?.fullName ?? 'Guest User',
        actorEmail: currentUser?.email,
        summary: 'Created blank architectural workspace',
      })
    );
    setAppScreen('workspace');
    requestAnimationFrame(() => canvasRef.current?.fitToScreen());
  }, [currentUser, ensureCanEnterWorkspace, loadTemplate, setWorkspaceView]);

  const handleHomeOpenTemplate = useCallback(
    (templateId: ProjectTemplateId) => {
      if (!ensureCanEnterWorkspace()) return;
      setInspectingMeta(null);
      loadTemplate(templateId);
      const st = useCadStore.getState();
      const snapshot = serializeProjectFile({
        projectTitle: st.projectTitle,
        pixelsPerMeter: st.pixelsPerMeter,
        levels: st.levels,
        activeLevelId: st.activeLevelId,
        structuralGrid: st.structuralGrid,
        layers: st.layers,
        baseMap: st.baseMap,
        entities: st.entities,
      });
      if (snapshot.entities.length > 0 || snapshot.baseMap) {
        setRecentProjects(saveRecentProject(st.activeProjectId, snapshot, currentOwnerPayload()));
      }
      setActivityEvents(
        recordActivityEvent({
          type: 'project_created',
          actorName: currentUser?.fullName ?? 'Guest User',
          actorEmail: currentUser?.email,
          summary: `Started from template "${st.projectTitle}"`,
        })
      );
      setWorkspaceView('2d');
      setAppScreen('workspace');
      requestAnimationFrame(() => canvasRef.current?.fitToScreen());
    },
    [currentOwnerPayload, currentUser, ensureCanEnterWorkspace, loadTemplate, setWorkspaceView]
  );

  const handleHomeOpenCustomTemplate = useCallback(
    (template: CustomStarterTemplate) => {
      if (!ensureCanEnterWorkspace()) return;
      setInspectingMeta(null);
      const newId = generateProjectId(template.name);
      const freshSnapshot = {
        ...structuredClone(template.snapshot),
        projectTitle: template.name,
        savedAt: new Date().toISOString(),
      };
      loadProjectData(freshSnapshot, newId);
      setRecentProjects(saveRecentProject(newId, freshSnapshot, currentOwnerPayload()));
      setActivityEvents(
        recordActivityEvent({
          type: 'project_created',
          actorName: currentUser?.fullName ?? 'Guest User',
          actorEmail: currentUser?.email,
          summary: `Started from featured template "${template.name}"`,
        })
      );
      setWorkspaceView('2d');
      setAppScreen('workspace');
      requestAnimationFrame(() => canvasRef.current?.fitToScreen());
      showToast('info', `Opened template "${template.name}"`);
    },
    [
      currentOwnerPayload,
      currentUser,
      ensureCanEnterWorkspace,
      loadProjectData,
      setWorkspaceView,
      showToast,
    ]
  );

  const handleHomeOpenRecentProject = useCallback(
    async (entry: RecentProjectEntry) => {
      if (!ensureCanEnterWorkspace()) return;
      let snapshot = entry.snapshot ?? getRecentProjectSnapshot(entry.id);
      if (!snapshot) {
        const stored = await idbGetProject(entry.id);
        snapshot = stored?.snapshot ?? null;
      }
      if (!snapshot) {
        showToast('error', `Could not load "${entry.projectTitle}".`);
        return;
      }
      setInspectingMeta(null);
      loadProjectData(snapshot, entry.id);
      saveProjectToLocalStorage(snapshot);
      setWorkspaceView('2d');
      setAppScreen('workspace');
      requestAnimationFrame(() => canvasRef.current?.fitToScreen());
      showToast('info', `Opened "${snapshot.projectTitle}"`);
    },
    [ensureCanEnterWorkspace, loadProjectData, setWorkspaceView, showToast]
  );

  const handleHomeRenameRecentProject = useCallback(
    (id: string, title: string) => {
      setRecentProjects(renameRecentProject(id, title));
      if (id === activeProjectId) {
        setProjectTitle(title);
      }
    },
    [activeProjectId, setProjectTitle]
  );

  const handleHomeDuplicateRecentProject = useCallback(
    (id: string) => {
      const { list, created } = duplicateRecentProject(id, currentOwnerPayload());
      setRecentProjects(list);
      if (created) {
        setActivityEvents(
          recordActivityEvent({
            type: 'project_created',
            actorName: currentUser?.fullName ?? 'Guest User',
            actorEmail: currentUser?.email,
            summary: `Duplicated "${created.projectTitle}"`,
          })
        );
      }
    },
    [currentOwnerPayload, currentUser]
  );

  const handleHomeExportRecentProject = useCallback(
    async (entry: RecentProjectEntry) => {
      let snapshot = entry.snapshot ?? getRecentProjectSnapshot(entry.id);
      if (!snapshot) {
        const stored = await idbGetProject(entry.id);
        snapshot = stored?.snapshot ?? null;
      }
      if (!snapshot) {
        showToast('error', `Could not export "${entry.projectTitle}".`);
        return;
      }
      triggerTextDownload(
        JSON.stringify(snapshot, null, 2),
        `${sanitizeSlug(entry.projectTitle)}.json`,
        'application/json;charset=utf-8'
      );
      setActivityEvents(
        recordActivityEvent({
          type: 'export',
          actorName: currentUser?.fullName ?? 'Guest User',
          actorEmail: currentUser?.email,
          exportFormat: 'JSON',
          summary: `Exported "${entry.projectTitle}" as JSON`,
        })
      );
      showToast('info', `Exported ${sanitizeSlug(entry.projectTitle)}.json`);
    },
    [currentUser, showToast]
  );

  const handleHomeDeleteRecentProject = useCallback(
    async (id: string) => {
      const target = recentProjects.find((p) => p.id === id);
      setRecentProjects(deleteRecentProject(id));
      try {
        await idbDeleteProject(id);
      } catch {
        // Ignore IndexedDB cleanup errors
      }
      if (target) {
        setActivityEvents(
          recordActivityEvent({
            type: 'project_deleted',
            actorName: currentUser?.fullName ?? 'Guest User',
            actorEmail: currentUser?.email,
            summary: `Deleted project "${target.projectTitle}"`,
          })
        );
      }
    },
    [currentUser, recentProjects]
  );

  const handleAdminInspectProject = useCallback(
    async (entry: RecentProjectEntry, view: '2d' | '3d') => {
      let snapshot = entry.snapshot ?? getRecentProjectSnapshot(entry.id);
      if (!snapshot) {
        const stored = await idbGetProject(entry.id);
        snapshot = stored?.snapshot ?? null;
      }
      if (!snapshot) {
        showToast('error', `Could not load "${entry.projectTitle}" for inspection.`);
        return;
      }
      setInspectingMeta({
        projectTitle: entry.projectTitle,
        ownerName: entry.ownerName ?? 'Unassigned',
        ownerEmail: entry.ownerEmail ?? 'unassigned',
      });
      loadProjectData(snapshot, entry.id);
      setWorkspaceView(view);
      setAppScreen('workspace');
      if (view === '2d') {
        requestAnimationFrame(() => canvasRef.current?.fitToScreen());
      }
      showToast('info', `Inspecting "${entry.projectTitle}" in ${view.toUpperCase()} view (read-only).`);
    },
    [loadProjectData, setWorkspaceView, showToast]
  );

  const handleAdminExportProjectPdf = useCallback(
    async (entry: RecentProjectEntry) => {
      let snapshot = entry.snapshot ?? getRecentProjectSnapshot(entry.id);
      if (!snapshot) {
        const stored = await idbGetProject(entry.id);
        snapshot = stored?.snapshot ?? null;
      }
      if (!snapshot) {
        showToast('error', `Could not export PDF for "${entry.projectTitle}".`);
        return;
      }
      try {
        exportMultiPagePdf({
          paperSize: 'A3',
          orientation: 'landscape',
          layerFlags: { ...DEFAULT_SHEET_LAYER_FLAGS },
          titleBlock: {
            clientName: entry.ownerName ?? 'Studio Member',
            designerName: currentUser?.fullName ?? 'Admin Inspector',
            date: new Date().toISOString().slice(0, 10),
            sheetNumber: 'A-101',
            autoScale: true,
            scaleDenominator: 200,
          },
          projectTitle: snapshot.projectTitle,
          entities: snapshot.entities,
          levels: snapshot.levels,
          structuralGrid: snapshot.structuralGrid,
          baseMap: snapshot.baseMap,
          pixelsPerMeter: snapshot.pixelsPerMeter,
        });
        setActivityEvents(
          recordActivityEvent({
            type: 'export',
            actorName: currentUser?.fullName ?? 'Admin',
            actorEmail: currentUser?.email,
            exportFormat: 'PDF',
            summary: `Admin exported "${entry.projectTitle}" PDF packet`,
          })
        );
        showToast('info', `Exported PDF packet for "${entry.projectTitle}".`);
      } catch (err) {
        showToast(
          'error',
          err instanceof Error ? err.message : 'PDF export failed.'
        );
      }
    },
    [currentUser, showToast]
  );

  const handleAdminDeleteUserProjects = useCallback(
    async (userId: string, deleteProjects: boolean) => {
      const targetIds = deleteProjects
        ? recentProjects.filter((p) => p.ownerId === userId).map((p) => p.id)
        : [];
      const updated = applyUserDeletionToProjects(userId, deleteProjects);
      setRecentProjects(updated);
      for (const pid of targetIds) {
        try {
          await idbDeleteProject(pid);
        } catch {
          // Ignore IndexedDB cleanup errors
        }
      }
      setActivityEvents(listActivityEvents());
    },
    [recentProjects]
  );

  const handleChooseLocalFolder = useCallback(async () => {
    setDbNotice(null);
    setDbBusy(true);
    try {
      const picked = await pickLocalFolder();
      if (!picked.ok) {
        if (!picked.cancelled) {
          setDbNotice({ kind: 'error', text: picked.reason });
        }
        return;
      }
      const handle = picked.handle;
      dirHandleRef.current = handle;
      await saveDirHandle(handle);
      setDbBackend('filesystem');
      setDbFolderName(handle.name);
      setDbPermission('granted');

      const { index, records } = await readFolderCatalog(handle);
      dbIndexRef.current = index;
      setDbRecords(records);

      // Save the active project right into the newly linked folder
      const snapshot = buildCurrentSnapshot();
      const existing = index.projects.find((p) => p.id === activeProjectId);
      const record = buildProjectRecord(
        activeProjectId,
        existing?.fileName || makeProjectFileName(snapshot.projectTitle, activeProjectId),
        snapshot
      );
      await idbPutProject(record, snapshot);
      const nextIndex = await writeProjectToFolder(handle, record, snapshot, index);
      dbIndexRef.current = nextIndex;
      setDbRecords(nextIndex.projects);
      setSaveStatus('saved', snapshot.savedAt);
      setDbNotice({
        kind: 'info',
        text: `Linked "${handle.name}" — auto-saving projects to projects/*.archflow.`,
      });
    } catch (err) {
      setDbNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not link folder.',
      });
    } finally {
      setDbBusy(false);
    }
  }, [activeProjectId, buildCurrentSnapshot, setSaveStatus]);

  const handleReconnectFolder = useCallback(async () => {
    if (!dirHandleRef.current) return;
    setDbBusy(true);
    setDbNotice(null);
    try {
      const perm = await requestFolderPermission(dirHandleRef.current);
      setDbPermission(perm);
      if (perm === 'granted') {
        const { index, records } = await readFolderCatalog(dirHandleRef.current);
        dbIndexRef.current = index;
        setDbRecords(records);
        setDbNotice({ kind: 'info', text: `Reconnected to "${dirHandleRef.current.name}".` });
      } else {
        setDbNotice({ kind: 'error', text: 'Folder write permission was denied.' });
      }
    } finally {
      setDbBusy(false);
    }
  }, []);

  const handleSyncFolder = useCallback(async () => {
    if (!dirHandleRef.current || dbPermission !== 'granted') return;
    setDbBusy(true);
    setDbNotice(null);
    try {
      const { index, records } = await readFolderCatalog(dirHandleRef.current);
      dbIndexRef.current = index;
      setDbRecords(records);
      setDbNotice({
        kind: 'info',
        text: `Synced ${records.length} ${records.length === 1 ? 'project' : 'projects'} from "${dirHandleRef.current.name}".`,
      });
    } catch (err) {
      setDbNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to sync folder.',
      });
    } finally {
      setDbBusy(false);
    }
  }, [dbPermission]);

  const handleUnlinkFolder = useCallback(async () => {
    dirHandleRef.current = null;
    await saveDirHandle(null);
    setDbBackend('browser');
    setDbFolderName(null);
    setDbPermission(fsSupported ? 'prompt' : 'unsupported');
    const list = await idbListProjects();
    dbIndexRef.current = { ...createEmptyDbIndex(), projects: list };
    setDbRecords(list);
    setDbNotice({ kind: 'info', text: 'Unlinked local folder. Switched back to Browser Local Storage.' });
  }, [fsSupported]);

  const handleDbSaveCurrent = useCallback(async () => {
    setDbBusy(true);
    setDbNotice(null);
    try {
      const snapshot = buildCurrentSnapshot();
      saveProjectToLocalStorage(snapshot);
      const record = await persistSnapshotToDatabase(activeProjectId, snapshot);
      setSaveStatus('saved', snapshot.savedAt);
      setDbNotice({ kind: 'info', text: `Saved ${record.fileName}.` });
    } catch (err) {
      setDbNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not save project.',
      });
    } finally {
      setDbBusy(false);
    }
  }, [activeProjectId, buildCurrentSnapshot, persistSnapshotToDatabase, setSaveStatus]);

  const handleDbSaveAsNew = useCallback(async () => {
    setDbBusy(true);
    setDbNotice(null);
    try {
      const snapshot = buildCurrentSnapshot();
      const newId = generateProjectId(snapshot.projectTitle);
      setActiveProjectId(newId);
      const record = await persistSnapshotToDatabase(
        newId,
        snapshot,
        makeProjectFileName(snapshot.projectTitle, newId)
      );
      setSaveStatus('saved', snapshot.savedAt);
      setDbNotice({ kind: 'info', text: `Saved new copy: ${record.fileName}.` });
    } catch (err) {
      setDbNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not save project copy.',
      });
    } finally {
      setDbBusy(false);
    }
  }, [buildCurrentSnapshot, persistSnapshotToDatabase, setActiveProjectId, setSaveStatus]);

  const resolveSnapshotForRecord = useCallback(
    async (record: LocalProjectRecord) => {
      if (dirHandleRef.current && dbBackend === 'filesystem' && dbPermission === 'granted') {
        const res = await readProjectFromFolder(dirHandleRef.current, record.fileName);
        if (res.ok) return res;
      }
      const stored = await idbGetProject(record.id);
      if (stored) return { ok: true as const, snapshot: stored.snapshot };
      return { ok: false as const, error: `Could not locate ${record.fileName}.` };
    },
    [dbBackend, dbPermission]
  );

  const handleDbOpenRecord = useCallback(
    async (record: LocalProjectRecord) => {
      setDbBusy(true);
      setDbNotice(null);
      try {
        const res = await resolveSnapshotForRecord(record);
        if (!res.ok) {
          setDbNotice({ kind: 'error', text: res.error });
          return;
        }
        loadProjectData(res.snapshot, record.id);
        saveProjectToLocalStorage(res.snapshot);
        setRecentProjects(saveRecentProject(record.id, res.snapshot));
        setAppScreen('workspace');
        requestAnimationFrame(() => canvasRef.current?.fitToScreen());
        showToast('info', `Opened "${res.snapshot.projectTitle}"`);
      } finally {
        setDbBusy(false);
      }
    },
    [loadProjectData, resolveSnapshotForRecord, showToast]
  );

  const handleDbDuplicateRecord = useCallback(
    async (record: LocalProjectRecord) => {
      setDbBusy(true);
      setDbNotice(null);
      try {
        const res = await resolveSnapshotForRecord(record);
        if (!res.ok) {
          setDbNotice({ kind: 'error', text: res.error });
          return;
        }
        const copyTitle = `${res.snapshot.projectTitle} (Copy)`;
        const copyId = generateProjectId(copyTitle);
        const copySnapshot = {
          ...res.snapshot,
          projectTitle: copyTitle,
          savedAt: new Date().toISOString(),
        };
        await persistSnapshotToDatabase(
          copyId,
          copySnapshot,
          makeProjectFileName(copyTitle, copyId)
        );
        setDbNotice({ kind: 'info', text: `Duplicated "${copyTitle}".` });
      } finally {
        setDbBusy(false);
      }
    },
    [persistSnapshotToDatabase, resolveSnapshotForRecord]
  );

  const handleDbDeleteRecord = useCallback(
    async (record: LocalProjectRecord) => {
      setDbBusy(true);
      setDbNotice(null);
      try {
        await idbDeleteProject(record.id);
        if (dirHandleRef.current && dbBackend === 'filesystem' && dbPermission === 'granted') {
          const nextIndex = await deleteProjectFromFolder(
            dirHandleRef.current,
            record,
            dbIndexRef.current
          );
          dbIndexRef.current = nextIndex;
          setDbRecords(nextIndex.projects);
        } else {
          const projects = dbIndexRef.current.projects.filter((p) => p.id !== record.id);
          dbIndexRef.current = { ...dbIndexRef.current, projects };
          setDbRecords(projects);
        }
        setDbNotice({ kind: 'info', text: `Removed "${record.projectTitle}".` });
      } finally {
        setDbBusy(false);
      }
    },
    [dbBackend, dbPermission]
  );

  const handleDbDownloadRecord = useCallback(
    async (record: LocalProjectRecord) => {
      const res = await resolveSnapshotForRecord(record);
      if (!res.ok) {
        setDbNotice({ kind: 'error', text: res.error });
        return;
      }
      triggerTextDownload(
        JSON.stringify(res.snapshot, null, 2),
        record.fileName,
        'application/json;charset=utf-8'
      );
      showToast('info', `Downloaded ${record.fileName}`);
    },
    [resolveSnapshotForRecord, showToast]
  );

  const handleImportFolderFiles = useCallback(
    async (files: FileList) => {
      setDbBusy(true);
      setDbNotice(null);
      let imported = 0;
      try {
        for (const file of Array.from(files)) {
          if (!file.name.endsWith('.archflow') && !file.name.endsWith('.json')) continue;
          if (file.name === 'index.json') continue;
          try {
            const text = await file.text();
            const parsed = parseProjectFile(text);
            if (!parsed.ok) continue;
            const id = generateProjectId(parsed.data.projectTitle);
            await persistSnapshotToDatabase(id, parsed.data, file.name);
            imported++;
          } catch {
            // Skip invalid files
          }
        }
        setDbNotice({
          kind: imported > 0 ? 'info' : 'error',
          text:
            imported > 0
              ? `Imported ${imported} project ${imported === 1 ? 'file' : 'files'} into local database.`
              : 'No valid .archflow or .json project files found in that folder.',
        });
      } finally {
        setDbBusy(false);
      }
    },
    [persistSnapshotToDatabase]
  );

  const handleExportBackup = useCallback(async () => {
    setDbBusy(true);
    try {
      const entries: Array<{
        record: LocalProjectRecord;
        snapshot: ReturnType<typeof serializeProjectFile>;
      }> = [];
      for (const rec of dbRecords) {
        const res = await resolveSnapshotForRecord(rec);
        if (res.ok) entries.push({ record: rec, snapshot: res.snapshot });
      }
      if (entries.length === 0) {
        const allStored = await idbGetAllProjects();
        for (const s of allStored) entries.push({ record: s.record, snapshot: s.snapshot });
      }
      const backup = createBundleBackup(entries);
      const stamp = new Date().toISOString().slice(0, 10);
      triggerTextDownload(
        JSON.stringify(backup, null, 2),
        `driftcad-backup-${stamp}.json`,
        'application/json;charset=utf-8'
      );
      setDbNotice({
        kind: 'info',
        text: `Exported backup with ${entries.length} ${entries.length === 1 ? 'project' : 'projects'}.`,
      });
    } finally {
      setDbBusy(false);
    }
  }, [dbRecords, resolveSnapshotForRecord]);

  const handleImportBackup = useCallback(
    async (file: File) => {
      setDbBusy(true);
      setDbNotice(null);
      try {
        const parsed = parseBundleBackup(await file.text());
        if (!parsed.ok) {
          setDbNotice({ kind: 'error', text: parsed.error });
          return;
        }
        for (const entry of parsed.entries) {
          await persistSnapshotToDatabase(
            entry.record.id,
            entry.snapshot,
            entry.record.fileName
          );
        }
        setDbNotice({
          kind: 'info',
          text: `Restored ${parsed.entries.length} ${parsed.entries.length === 1 ? 'project' : 'projects'} from backup.`,
        });
      } finally {
        setDbBusy(false);
      }
    },
    [persistSnapshotToDatabase]
  );

  return (
    <>
      {appScreen === 'admin' && isAdminUser(currentUser) && currentUser ? (
        <AdminDashboard
          currentUser={currentUser}
          users={users}
          projects={recentProjects}
          events={activityEvents}
          settings={platformSettings}
          customTemplates={customTemplates}
          theme={theme}
          onToggleTheme={toggleTheme}
          onGoHome={() => {
            if (window.location.hash === '#admin') {
              window.history.replaceState(null, '', window.location.pathname + window.location.search);
            }
            refreshAdminData();
            setAppScreen('home');
          }}
          onRefreshAll={refreshAdminData}
          onNotify={showToast}
          onInspectProject={handleAdminInspectProject}
          onExportProjectJson={handleHomeExportRecentProject}
          onExportProjectPdf={handleAdminExportProjectPdf}
          onDeleteProject={(entry) => void handleHomeDeleteRecentProject(entry.id)}
          onDeleteUserProjects={(userId, del) => void handleAdminDeleteUserProjects(userId, del)}
          onSettingsChanged={(next) => {
            setPlatformSettings(next);
            setActivityEvents(listActivityEvents());
          }}
          onCustomTemplatesChanged={(list) => {
            setCustomTemplates(list);
            setPlatformSettings(getPlatformSettings());
            setActivityEvents(listActivityEvents());
          }}
        />
      ) : appScreen === 'home' ? (
        <HomePage
          recentProjects={recentProjects}
          activeProjectTitle={projectTitle}
          activeEntityCount={entities.length}
          theme={theme}
          currentUser={currentUser}
          platformSettings={platformSettings}
          customTemplates={customTemplates}
          onToggleTheme={toggleTheme}
          onOpenAuth={handleOpenAuth}
          onLogout={handleLogout}
          onOpenAdminPanel={handleOpenAdminPanel}
          onResumeWorkspace={() => {
            if (!ensureCanEnterWorkspace()) return;
            setInspectingMeta(null);
            setAppScreen('workspace');
            requestAnimationFrame(() => canvasRef.current?.fitToScreen());
          }}
          onStartFromSiteMap={handleHomeStartFromSiteMap}
          onStartBlank={handleHomeStartBlank}
          onOpenProjectFile={handleOpenProjectFile}
          onOpenRecentProject={handleHomeOpenRecentProject}
          onRenameRecentProject={handleHomeRenameRecentProject}
          onDuplicateRecentProject={handleHomeDuplicateRecentProject}
          onExportRecentProject={handleHomeExportRecentProject}
          onDeleteRecentProject={handleHomeDeleteRecentProject}
          onOpenTemplate={handleHomeOpenTemplate}
          onOpenCustomTemplate={handleHomeOpenCustomTemplate}
          onOpenAllTemplates={() => {
            if (!ensureCanEnterWorkspace()) return;
            setNewProjectModalOpen(true);
          }}
          onOpenLocalFolderDb={() => setLocalDbModalOpen(true)}
          localFolderName={dbFolderName}
        />
      ) : (
        <div
          className="h-screen w-screen flex flex-col overflow-hidden bg-[#f4f5f7] dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors"
          data-mode={activeMode}
          data-tool={activeTool}
          data-level={activeLevelId}
          data-view={workspaceView}
          data-theme={theme}
          data-ppm={pixelsPerMeter.toFixed(2)}
          data-entities={entities.length}
        >
          {inspectingMeta && (
            <div className="shrink-0 bg-amber-50 dark:bg-amber-950/60 border-b border-amber-200 dark:border-amber-800/80 px-3 sm:px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950 dark:text-amber-100">
              <div className="flex items-center gap-2 min-w-0">
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-200/80 dark:bg-amber-900 text-amber-950 dark:text-amber-100 font-semibold uppercase tracking-wide text-[10px] shrink-0">
                  <Eye className="w-3 h-3" />
                  Inspector · Read-Only
                </span>
                <span className="font-semibold truncate">{inspectingMeta.projectTitle}</span>
                <span className="hidden sm:inline text-amber-800/80 dark:text-amber-300/80 truncate">
                  by {inspectingMeta.ownerName} ({inspectingMeta.ownerEmail}) — changes are not saved
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setWorkspaceView('2d');
                    requestAnimationFrame(() => canvasRef.current?.fitToScreen());
                  }}
                  className={`h-6 px-2 rounded border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                    workspaceView === '2d'
                      ? 'bg-amber-900 text-white border-amber-900 dark:bg-amber-200 dark:text-amber-950 dark:border-amber-200'
                      : 'bg-white dark:bg-slate-900 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-100'
                  }`}
                >
                  <Layers className="w-3 h-3" />
                  2D
                </button>
                <button
                  type="button"
                  onClick={() => setWorkspaceView('3d')}
                  className={`h-6 px-2 rounded border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                    workspaceView === '3d'
                      ? 'bg-amber-900 text-white border-amber-900 dark:bg-amber-200 dark:text-amber-950 dark:border-amber-200'
                      : 'bg-white dark:bg-slate-900 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-100'
                  }`}
                >
                  <Box className="w-3 h-3" />
                  3D
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setInspectingMeta(null);
                    handleOpenAdminPanel();
                  }}
                  className="h-6 px-2.5 rounded bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer hover:opacity-90"
                >
                  <ArrowLeft className="w-3 h-3" />
                  Back to Admin Panel
                </button>
              </div>
            </div>
          )}

          <TopToolbar
            onZoomIn={() => canvasRef.current?.zoomIn()}
            onZoomOut={() => canvasRef.current?.zoomOut()}
            onFitToScreen={() => canvasRef.current?.fitToScreen()}
            onSaveProjectFile={handleSaveProjectFile}
            onOpenProjectFile={handleOpenProjectFile}
            onGoHome={handleGoHome}
            currentUser={currentUser}
            onOpenAuth={() => handleOpenAuth('login')}
            onLogout={handleLogout}
            onOpenAdminPanel={handleOpenAdminPanel}
            localFolderName={dbFolderName}
            localFolderConnected={dbBackend === 'filesystem' && dbPermission === 'granted'}
          />

          {workspaceView === '2d' && <LevelMetricsBar />}

          <main className="flex-1 min-h-0 flex relative overflow-hidden">
            {workspaceView === '3d' ? (
              <ThreeMassingPreview />
            ) : (
              <>
                <LeftToolDock onImportImageFile={handleImportImageFile} />

                <CanvasWorkspace
                  ref={canvasRef}
                  onImportImageFile={handleImportImageFile}
                  onPolygonVertexCountChange={setPolygonVertexCount}
                  onConnectorSourceLabelChange={setConnectorSourceLabel}
                />

                {/* Desktop Inspector Sidebar */}
                <div className="hidden lg:flex h-full">
                  <RightInspector onImportImageFile={handleImportImageFile} />
                </div>

                {/* Mobile/Tablet Inspector Toggle & Drawer */}
                <button
                  type="button"
                  onClick={() => setMobileInspectorOpen((v) => !v)}
                  aria-label="Toggle inspector panel"
                  aria-expanded={mobileInspectorOpen}
                  className="lg:hidden absolute top-3 right-3 z-20 h-9 px-2.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-sm text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
                >
                  <PanelRight className="w-4 h-4" />
                  <span>Inspector</span>
                </button>

                {mobileInspectorOpen && (
                  <div className="lg:hidden absolute inset-y-0 right-0 z-30 flex shadow-xl">
                    <RightInspector onImportImageFile={handleImportImageFile} />
                  </div>
                )}
              </>
            )}

            {/* Inline Toast Banner (avoids window.alert) */}
            {toastMessage && (
              <div
                role="status"
                aria-live="polite"
                className={`absolute top-3 left-1/2 -translate-x-1/2 z-40 px-3 py-2 rounded-md border shadow-md text-xs font-medium flex items-center gap-2 ${
                  toastMessage.kind === 'error'
                    ? 'bg-red-50 dark:bg-red-950 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100'
                }`}
              >
                {toastMessage.kind === 'error' && (
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{toastMessage.text}</span>
                <button
                  type="button"
                  onClick={() => setToastMessage(null)}
                  aria-label="Dismiss notification"
                  className="ml-1 text-current opacity-60 hover:opacity-100 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </main>

          {workspaceView === '2d' && <ProgramMetricsDrawer />}

          <StatusBar
            polygonVertexCount={polygonVertexCount}
            connectorSourceLabel={connectorSourceLabel}
            onStartTour={handleStartTour}
          />
        </div>
      )}

      {/* Global Dialogs accessible from both Home Page & Workspace */}
      <CalibrationModal onCalibrated={() => canvasRef.current?.fitToScreen()} />
      <SetbackModal />
      <NewProjectModal
        onTemplateLoaded={() => {
          const st = useCadStore.getState();
          const snapshot = serializeProjectFile({
            projectTitle: st.projectTitle,
            pixelsPerMeter: st.pixelsPerMeter,
            levels: st.levels,
            activeLevelId: st.activeLevelId,
            structuralGrid: st.structuralGrid,
            layers: st.layers,
            baseMap: st.baseMap,
            entities: st.entities,
          });
          if (snapshot.entities.length > 0 || snapshot.baseMap) {
            setRecentProjects(saveRecentProject(st.activeProjectId, snapshot));
          }
          setAppScreen('workspace');
          requestAnimationFrame(() => canvasRef.current?.fitToScreen());
        }}
      />
      <LocalFolderModal
        backend={dbBackend}
        folderName={dbFolderName}
        permission={dbPermission}
        fsSupported={fsSupported}
        records={dbRecords}
        busy={dbBusy}
        notice={dbNotice}
        onChooseFolder={handleChooseLocalFolder}
        onReconnectFolder={handleReconnectFolder}
        onSyncFolder={handleSyncFolder}
        onUnlinkFolder={handleUnlinkFolder}
        onSaveCurrent={handleDbSaveCurrent}
        onSaveAsNew={handleDbSaveAsNew}
        onOpenRecord={handleDbOpenRecord}
        onDuplicateRecord={handleDbDuplicateRecord}
        onDeleteRecord={handleDbDeleteRecord}
        onDownloadRecord={handleDbDownloadRecord}
        onImportFolderFiles={handleImportFolderFiles}
        onExportBackup={handleExportBackup}
        onImportBackup={handleImportBackup}
      />
      <ShortcutsModal />
      <PresentationModal
        onExportViewportPng={(opts) => canvasRef.current?.exportPng(opts)}
      />
      <AuthModal
        open={authModalOpen}
        allowGuestMode={platformSettings.allowGuestMode}
        initialMode={authModalMode}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={handleAuthenticated}
      />
      <WorkspaceTour
        open={tourOpen && appScreen === 'workspace'}
        stepIndex={tourStepIndex}
        onStepChange={setTourStepIndex}
        onComplete={handleCompleteTour}
        onSkip={handleSkipTour}
      />
    </>
  );
}
