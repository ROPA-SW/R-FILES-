import { useEffect, useState, useCallback, useRef } from 'react';
import { adapter } from './core/fs/adapter';
import { useAppStore, hydratePrefs } from './core/store/state';
import { taskManager } from './core/tasks/manager';
import type { FilterKey, NavDirection, Node, SpatialOrigin } from './types';
import { Sidebar } from './ui/components/Sidebar';
import { BottomNav } from './ui/components/BottomNav';
import { Breadcrumbs } from './ui/components/Breadcrumbs';
import { HomeView } from './ui/views/HomeView';
import { BrowserView } from './ui/views/BrowserView';
import { CollectionsView } from './ui/views/CollectionsView';
import { ToolsView } from './ui/views/ToolsView';
import { DuplicatesView } from './ui/views/DuplicatesView';
import { LabView } from './ui/views/LabView';
import { SettingsView, type SettingsViewHandle } from './ui/views/SettingsView';
import { StorageView } from './ui/views/StorageView';
import { CategoriesView } from './ui/views/CategoriesView';
import { ActivityView } from './ui/views/ActivityView';
import { CleanupView } from './ui/views/CleanupView';
import { CompareView } from './ui/views/CompareView';
import { FolderPicker } from './ui/components/FolderPicker';
import { BatchRenameDialog } from './ui/components/BatchRenameDialog';
import { TaskIndicator } from './ui/components/TaskIndicator';
import { UndoToast } from './ui/components/UndoToast';
import { SpatialTransitionLayer } from './ui/components/SpatialTransitionLayer';
import { descendantIds } from './core/fs/compare';
import { ErrorBoundary } from './ui/components/ErrorBoundary';
import { opBatchRename } from './core/fs/operations';
import { formatErrorMessage } from './core/fs/errors';
import { registerAndroidBackButton, requestPersistentStorage } from './ui/utils/android';
import { IconAlertTriangle, IconRefresh } from './ui/components/Icons';

const MAIN_SESSIONS: FilterKey[] = ['home', 'files', 'tools', 'settings'];

const SWIPE_MIN_DISTANCE_PX = 64;
const SWIPE_RATIO = 1.6;
const SWIPE_MIN_VELOCITY = 0.25; // px/ms

function sessionIndex(filter: FilterKey): number {
  if (filter === 'home') return 0;
  if (['files', 'all', 'recent', 'favorites', 'categories', 'collections', 'saved-searches', 'trash'].includes(filter)) return 1;
  if (['tools', 'duplicates', 'large', 'storage', 'cleanup', 'archives', 'activity', 'lab'].includes(filter)) return 2;
  if (filter === 'settings') return 3;
  return 0;
}

function isInteractiveSwipeTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(
    target.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"], [role="tablist"], .modal, .modal-overlay, .modal-backdrop, .inspector, .sidebar, .selection-toolbar, .home-recent-scroll, .breadcrumbs, .sheet-backdrop, .quick-peek-backdrop, .recent-context-menu, .context-menu, .table-wrap'),
  );
}

interface PendingNav {
  filter: FilterKey;
  keepFolder?: boolean;
  direction?: NavDirection;
  origin?: SpatialOrigin | null;
}

function AppContent() {
  const {
    sidebarOpen, setSidebarOpen,
    activeFilter, setActiveFilter,
    navDirection, compareA, compareB, batchRenameIds,
    inspectorOpen,
    spatialOrigin,
    currentFolderId,
    inspectorId,
    quickPeekNode,
    workspaceMenu,
  } = useAppStore();

  const [ready, setReady] = useState(false);
  const [startupError, setStartupError] = useState<string | null>(null);
  const [allNodes, setAllNodes] = useState<Node[]>([]);
  const [pendingNav, setPendingNav] = useState<PendingNav | null>(null);
  const [unsavedSaving, setUnsavedSaving] = useState(false);
  const [lastNonSettingsFilter, setLastNonSettingsFilter] = useState<FilterKey>('home');

  const settingsRef = useRef<SettingsViewHandle | null>(null);
  const swipeStartRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const lastDetailsOriginRef = useRef<SpatialOrigin | null>(null);
  const prevInspectorOpenRef = useRef(inspectorOpen);
  const [closingSpatial, setClosingSpatial] = useState<{ origin: SpatialOrigin; key: string } | null>(null);

  useEffect(() => {
    if (inspectorOpen && spatialOrigin && spatialOrigin.kind === 'details') {
      lastDetailsOriginRef.current = spatialOrigin;
      setClosingSpatial(null);
    } else if (!inspectorOpen && prevInspectorOpenRef.current && lastDetailsOriginRef.current) {
      setClosingSpatial({
        origin: lastDetailsOriginRef.current,
        key: `close:${lastDetailsOriginRef.current.nodeId ?? 'item'}:${Date.now()}`,
      });
    }
    prevInspectorOpenRef.current = inspectorOpen;
  }, [inspectorOpen, spatialOrigin]);

  const reloadNodes = useCallback(async () => {
    try {
      setAllNodes(await adapter.listAll(false));
    } catch (err) {
      console.error('Failed to refresh node snapshot:', formatErrorMessage(err));
    }
  }, []);

  const performNavigation = useCallback((nav: PendingNav) => {
    if (nav.filter !== 'settings' && activeFilter === 'settings') {
      // Clear cleanly out of settings into destination
    } else if (activeFilter !== 'settings' && nav.filter === 'settings') {
      setLastNonSettingsFilter(activeFilter);
    }
    const dir =
      nav.direction ??
      (sessionIndex(nav.filter) > sessionIndex(activeFilter)
        ? 'left'
        : sessionIndex(nav.filter) < sessionIndex(activeFilter)
          ? 'right'
          : 'none');

    setActiveFilter(nav.filter, {
      keepFolder: nav.keepFolder,
      direction: dir,
      origin: nav.origin ?? null,
    });
  }, [activeFilter, setActiveFilter]);

  /**
   * Single unified navigation gate used by BottomNav, Sidebar, HomeView,
   * Swipe navigation, Settings Back button, and internal shortcuts.
   */
  const requestNavigate = useCallback((
    filter: FilterKey,
    options?: { keepFolder?: boolean; direction?: NavDirection; origin?: SpatialOrigin | null },
  ) => {
    if (filter === activeFilter && !options?.keepFolder) {
      return;
    }
    // Check unsaved changes ONLY when leaving Settings
    if (activeFilter === 'settings' && settingsRef.current?.isDirty()) {
      setPendingNav({ filter, ...options });
      return;
    }
    performNavigation({ filter, ...options });
  }, [activeFilter, performNavigation]);

  const bootstrap = useCallback(async () => {
    setStartupError(null);
    setReady(false);
    try {
      hydratePrefs();
      await Promise.all([
        adapter.seedIfEmpty(),
        taskManager.init(),
        requestPersistentStorage(),
      ]);
      await reloadNodes();
      setReady(true);
    } catch (err) {
      setStartupError(formatErrorMessage(err));
    }
  }, [reloadNodes]);

  useEffect(() => {
    void bootstrap();

    const handleSettings = () => requestNavigate('settings');
    const handleRefresh = () => { void reloadNodes(); };
    window.addEventListener('rfiles:open-settings', handleSettings);
    window.addEventListener('rfiles:refresh', handleRefresh);
    return () => {
      window.removeEventListener('rfiles:open-settings', handleSettings);
      window.removeEventListener('rfiles:refresh', handleRefresh);
    };
  }, [bootstrap, reloadNodes, requestNavigate]);

  useEffect(() => {
    if (ready && (compareA || batchRenameIds)) {
      void reloadNodes();
    }
  }, [ready, compareA, batchRenameIds, reloadNodes]);

  // Global horizontal swipe navigation across Home -> Files -> Tools -> Settings
  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) {
      swipeStartRef.current = null;
      return;
    }
    if (inspectorOpen || sidebarOpen || pendingNav || compareA || batchRenameIds || quickPeekNode || workspaceMenu) {
      swipeStartRef.current = null;
      return;
    }
    if (isInteractiveSwipeTarget(e.target)) {
      swipeStartRef.current = null;
      return;
    }
    const t = e.touches[0];
    swipeStartRef.current = { x: t.clientX, y: t.clientY, time: Date.now() };
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (!start || e.changedTouches.length !== 1) return;

    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    const dt = Math.max(1, Date.now() - start.time);
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);
    const velocity = absX / dt;

    if (absX < SWIPE_MIN_DISTANCE_PX) return;
    if (absX < absY * SWIPE_RATIO) return;
    if (velocity < SWIPE_MIN_VELOCITY) return;

    const curIdx = sessionIndex(activeFilter);
    if (dx < 0 && curIdx < MAIN_SESSIONS.length - 1) {
      // Swipe left -> next session
      requestNavigate(MAIN_SESSIONS[curIdx + 1], { direction: 'left' });
    } else if (dx > 0 && curIdx > 0) {
      // Swipe right -> previous session
      requestNavigate(MAIN_SESSIONS[curIdx - 1], { direction: 'right' });
    }
  };

  const handleUnsavedSave = async () => {
    if (!pendingNav || !settingsRef.current || unsavedSaving) return;
    setUnsavedSaving(true);
    try {
      const ok = await settingsRef.current.save();
      if (ok) {
        const next = pendingNav;
        setPendingNav(null);
        performNavigation(next);
      }
    } finally {
      setUnsavedSaving(false);
    }
  };

  useEffect(() => {
    if (!pendingNav) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !unsavedSaving) {
        e.stopPropagation();
        setPendingNav(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pendingNav, unsavedSaving]);

  // Android hardware Back button handling (no-op on standard web browsers)
  useEffect(() => {
    return registerAndroidBackButton(() => {
      const state = useAppStore.getState();
      if (pendingNav) {
        if (!unsavedSaving) setPendingNav(null);
        return true;
      }
      if (state.compareA) {
        state.closeCompare();
        return true;
      }
      if (state.batchRenameIds) {
        state.closeBatchRename();
        return true;
      }
      if (state.quickPeekNode) {
        state.closeQuickPeek();
        return true;
      }
      if (state.workspaceMenu) {
        state.closeWorkspaceMenu();
        return true;
      }
      if (state.inspectorOpen) {
        state.setInspectorOpen(false);
        return true;
      }
      if (state.sidebarOpen && window.innerWidth < 768) {
        state.setSidebarOpen(false);
        return true;
      }
      if (state.mobileSelectMode || state.selectedIds.size > 0) {
        state.resetSelection();
        return true;
      }
      if (state.historyIndex > 0) {
        state.navigateBack();
        return true;
      }
      if (state.activeFilter !== 'home') {
        requestNavigate('home', { direction: 'right' });
        return true;
      }
      return false; // Let Android minimize/exit at Home root
    });
  }, [pendingNav, unsavedSaving, requestNavigate]);

  const handleUnsavedDiscard = () => {
    if (!pendingNav) return;
    settingsRef.current?.discard();
    const next = pendingNav;
    setPendingNav(null);
    performNavigation(next);
  };

  if (startupError) {
    return (
      <div className="recovery-screen">
        <div className="recovery-card">
          <IconAlertTriangle size={36} />
          <h2>Unable to open R-FILES</h2>
          <p>{startupError}</p>
          <button className="btn btn-primary" onClick={() => void bootstrap()}>
            <IconRefresh size={16} /> Retry startup
          </button>
        </div>
      </div>
    );
  }

  if (!ready) {
    return <div className="app-loading">Loading R-FILES…</div>;
  }

  const excludedIds = compareA ? descendantIds(allNodes, compareA.id) : new Set<string>();
  const animClass = navDirection === 'left' ? 'session-enter-left' : navDirection === 'right' ? 'session-enter-right' : '';

  const renderMain = () => {
    switch (activeFilter) {
      case 'home':
        return (
          <HomeView
            onNavigate={(f, opts) => requestNavigate(f, opts)}
            onOpenDrawer={(origin) => setSidebarOpen(true, origin)}
          />
        );
      case 'settings':
        return (
          <SettingsView
            ref={settingsRef}
            onBack={() => requestNavigate(lastNonSettingsFilter === 'settings' ? 'home' : lastNonSettingsFilter)}
          />
        );
      case 'duplicates':
        return <DuplicatesView />;
      case 'collections':
        return <CollectionsView />;
      case 'tools':
        return <ToolsView />;
      case 'lab':
        return <LabView />;
      case 'storage':
        return <StorageView />;
      case 'categories':
        return <CategoriesView onOpenCategory={() => requestNavigate('files')} />;
      case 'activity':
        return <ActivityView />;
      case 'cleanup':
        return <CleanupView />;
      default:
        return (
          <>
            <Breadcrumbs />
            <BrowserView />
          </>
        );
    }
  };

  return (
    <div
      className={`app app-shell ${sidebarOpen ? 'sidebar-open' : 'sidebar-closed'}`}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={() => { swipeStartRef.current = null; }}
    >
      <Sidebar onNavigate={(f) => requestNavigate(f)} />
      <main key={activeFilter} className={`main-content main-area ${animClass}`}>
        {renderMain()}
      </main>
      <BottomNav onNavigate={(f) => requestNavigate(f)} />
      <TaskIndicator />
      <UndoToast />
      <SpatialTransitionLayer
        origin={closingSpatial ? closingSpatial.origin : spatialOrigin}
        direction={closingSpatial || navDirection === 'right' ? 'contract' : 'expand'}
        triggerKey={
          closingSpatial
            ? closingSpatial.key
            : spatialOrigin
              ? `${spatialOrigin.kind}:${spatialOrigin.nodeId ?? ''}:${currentFolderId ?? ''}:${inspectorId ?? ''}:${activeFilter}`
              : null
        }
      />

      {pendingNav && (
        <div className="modal-backdrop" onClick={() => setPendingNav(null)}>
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="unsaved-settings-title" onClick={e => e.stopPropagation()}>
            <h3 id="unsaved-settings-title">Unsaved Settings</h3>
            <p className="text-secondary text-sm" style={{ marginTop: 8, marginBottom: 16 }}>
              You have unsaved changes in Settings. Would you like to save them before leaving?
            </p>
            <div className="modal-actions">
              <button className="btn btn-secondary" onClick={() => setPendingNav(null)} disabled={unsavedSaving}>
                Cancel
              </button>
              <button className="btn btn-secondary" onClick={handleUnsavedDiscard} disabled={unsavedSaving}>
                Discard Changes
              </button>
              <button className="btn btn-primary" onClick={() => void handleUnsavedSave()} disabled={unsavedSaving}>
                {unsavedSaving ? 'Saving…' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      )}

      {compareA && !compareB && (
        <FolderPicker
          title={`Compare ${compareA.name} with...`}
          confirmLabel="Compare"
          excludeIds={excludedIds}
          onConfirm={async (folderId) => {
            if (!folderId) return;
            const folder = await adapter.getNode(folderId);
            if (folder) useAppStore.getState().setCompareB(folder);
          }}
          onClose={() => useAppStore.getState().closeCompare()}
        />
      )}
      {compareA && compareB && (
        <CompareView
          folderA={compareA}
          folderB={compareB}
          onClose={() => useAppStore.getState().closeCompare()}
          onSwap={() => {
            useAppStore.setState({ compareA: compareB, compareB: compareA });
          }}
        />
      )}

      {batchRenameIds && (
        <BatchRenameDialog
          nodes={allNodes.filter(n => batchRenameIds.includes(n.id))}
          onApply={async (previews) => {
            await opBatchRename(previews);
            useAppStore.getState().closeBatchRename();
          }}
          onClose={() => useAppStore.getState().closeBatchRename()}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}
