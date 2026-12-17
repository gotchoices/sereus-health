import React, { useEffect, useMemo, useRef, useState } from 'react';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { ActivityIndicator, Alert, AppState, BackHandler, Linking, View } from 'react-native';
import LogHistory from './src/screens/LogHistory';
import { useVariantParams, VariantProvider } from './src/mock';
import EditEntry from './src/screens/EditEntry';
import type { EditEntryMode } from './src/data/editEntry';
import ConfigureCatalog from './src/screens/ConfigureCatalog';
import EditItem from './src/screens/EditItem';
import type { CatalogType } from './src/data/configureCatalog';
import EditBundle from './src/screens/EditBundle';
import Graphs from './src/screens/Graphs';
import GraphCreate from './src/screens/GraphCreate';
import { getGraphs, saveGraph, deleteGraph, type Graph } from './src/data/graphs';
import GraphView from './src/screens/GraphView';
import Settings from './src/screens/Settings';
import SereusConnections from './src/screens/SereusConnections';
import { onChangeFailed } from './src/sync/pendingChanges';
import { useT } from './src/i18n/useT';
import Reminders from './src/screens/Reminders';
import BackupRestore from './src/screens/BackupRestore';
import Assistant from './src/screens/Assistant';
import ApiKeys from './src/screens/ApiKeys';
import { isAssistantConfigured } from './src/data/apiKeys';
import GettingStarted from './src/screens/GettingStarted';
import { getTypeCount } from './src/data/catalogImport';
import { ensureDatabaseInitialized } from './src/db/init';
import {
  clearDeliveredReminders,
  getInitialReminderRoute,
  initReminders,
  onReminderPress,
  syncReminders,
} from './src/services/reminders/notifications';
import GlobalActivityIndicator from './src/components/GlobalActivityIndicator';
import { ThemeProvider } from './src/theme/useTheme';
import { listenForNodeCodes, nodeCodes } from './src/cadre/nodeCodes';
import { cadreService } from './src/services/CadreService';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { CATALOG_SET_UP_KEY } from './src/db/reset';
import { perfMark } from './src/db/perf';
import './src/db/perfWrite'; // dev-only: health://perf/write when HEALTH_PERF=1

type Tab = 'home' | 'assistant' | 'catalog' | 'settings';
type Screen =
  | 'LogHistory'
  | 'EditEntry'
  | 'ConfigureCatalog'
  | 'EditItem'
  | 'EditBundle'
  | 'Graphs'
  | 'GraphCreate'
  | 'GraphView'
  | 'Settings'
  | 'BackupRestore'
  | 'SereusConnections'
  | 'Reminders'
  | 'Assistant'
  | 'ApiKeys';

/**
 * Note: This is a minimal navigation shell to get back to a running baseline.
 * We intentionally avoid adding navigation framework dependencies until needed.
 */
export default function App() {
  return (
    <SafeAreaProvider>
      <KeyboardProvider>
        <ThemeProvider>
        <VariantProvider>
          <SafeAreaView style={{ flex: 1 }}>
            <AppContent />
            <GlobalActivityIndicator />
          </SafeAreaView>
        </VariantProvider>
        </ThemeProvider>
      </KeyboardProvider>
    </SafeAreaProvider>
  );
}

function AppContent() {
  const t = useT();
  const { route, params, linkSeq } = useVariantParams();
  // The deep link last applied to navigation (see the deep-link effect below).
  const [appliedLinkSeq, setAppliedLinkSeq] = useState(0);

  const [tab, setTab] = useState<Tab>('home');

  // Navigation stack (legacy parity): allows generic "back" without hardcoding destinations.
  const [screenStack, setScreenStack] = useState<Screen[]>(['LogHistory']);
  const screen = screenStack[screenStack.length - 1] ?? 'LogHistory';

  // Route params / transient state
  const [editMode, setEditMode] = useState<EditEntryMode>('new');
  const [editEntryId, setEditEntryId] = useState<string | undefined>(undefined);
  const [editItemId, setEditItemId] = useState<string | undefined>(undefined);
  const [editItemType, setEditItemType] = useState<CatalogType | undefined>(undefined);
  const [editBundleId, setEditBundleId] = useState<string | undefined>(undefined);
  const [editBundleType, setEditBundleType] = useState<CatalogType | undefined>(undefined);

  // Persistent graphs store (app-local via AsyncStorage; survives restarts).
  const [graphs, setGraphs] = useState<Graph[]>([]);
  const [graphsLoading, setGraphsLoading] = useState(false);
  const [graphsError, setGraphsError] = useState<string | null>(null);
  const [currentGraphId, setCurrentGraphId] = useState<string | null>(null);

  // Assistant configuration status
  const [assistantConfigured, setAssistantConfigured] = useState(false);

  // First-run onboarding: show GettingStarted when the catalog is empty (no types).
  const [catalogChecked, setCatalogChecked] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);

  useEffect(() => {
    let alive = true;
    // Never hold the splash hostage to the data layer.
    //
    // Strand founding can currently hang indefinitely in the optimystic stack
    // (see optimystic#8 / sereus#8): `ensureDatabaseInitialized()` then neither
    // resolves NOR rejects, so a plain `.finally()` never fires and the app sits
    // on a bare spinner forever with no way in.  Bound the wait instead: the
    // initialization keeps running in the background (so the app becomes fully
    // functional if/when it converges), but the UI renders either way and each
    // screen falls back to its own error/empty state.
    const STARTUP_DB_WAIT_MS = 20000;
    let settled = false;
    const proceed = (why: string) => {
      if (settled) return;
      settled = true;
      console.info(`[startup] rendering the app (${why})`);
      if (alive) setCatalogChecked(true);
    };
    const timer = setTimeout(() => {
      if (!settled) {
        console.warn(
          `[startup] database not ready after ${STARTUP_DB_WAIT_MS}ms — rendering the UI anyway; ` +
            'initialization continues in the background.',
        );
      }
      proceed('database wait timed out');
    }, STARTUP_DB_WAIT_MS);

    // STACK-WORKAROUND(W3): render without waiting for the strand (docs/stack-workarounds.md).
    // The gate exists only to decide first-run onboarding.  Once a catalog has been
    // seen, later launches render at once: opening the strand can take many seconds
    // while the cadre reconnects, and each screen shows its own loading state for
    // the data it needs instead of the whole app sitting behind a spinner.
    AsyncStorage.getItem(CATALOG_SET_UP_KEY)
      .then((seen) => { if (seen === '1') proceed('catalog set up earlier'); })
      .catch(() => {});

    ensureDatabaseInitialized()
      .then(() => getTypeCount())
      .then((count) => {
        if (count > 0) AsyncStorage.setItem(CATALOG_SET_UP_KEY, '1').catch(() => {});
        // Only decide onboarding if the DB answered within the window; flipping
        // to GettingStarted after the app has already rendered would be jarring.
        if (alive && !settled) setShowOnboarding(count === 0);
      })
      .catch(() => { /* if the check fails, fall through to the normal app */ })
      .finally(() => { clearTimeout(timer); proceed('database ready'); });
    return () => { alive = false; clearTimeout(timer); };
  }, []);

  // Check assistant configuration on mount and when screen changes
  useEffect(() => {
    isAssistantConfigured().then(setAssistantConfigured);
  }, [screen]);

  useEffect(() => {
    let alive = true;
    setGraphsLoading(true);
    setGraphsError(null);
    getGraphs()
      .then((rows) => {
        if (!alive) return;
        setGraphs(rows);
      })
      .catch(() => {
        if (!alive) return;
        setGraphsError('Failed to load graphs.');
      })
      .finally(() => {
        if (!alive) return;
        setGraphsLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const currentGraph = useMemo(() => (currentGraphId ? graphs.find((g) => g.id === currentGraphId) ?? null : null), [currentGraphId, graphs]);

  // Node codes opened from outside the app (system camera, a tapped sereus-join:
  // link) go to Sereus Connections, which takes the code from the inbox and asks
  // the user to approve before anything is claimed.  Already there: the screen's
  // own inbox subscription handles it (navigating again would remount it).
  const screenRef = useRef(screen);
  screenRef.current = screen;
  // Dev-only timing (src/db/perf.ts): mark every screen change, including remounts by deep link.
  useEffect(() => {
    perfMark(`screen ${screen} seq=${appliedLinkSeq}`);
  }, [screen, appliedLinkSeq]);
  useEffect(() => {
    const stopLinks = listenForNodeCodes(Linking);
    const stopWatching = nodeCodes.pending.subscribe((code) => {
      if (!code || screenRef.current === 'SereusConnections') return;
      setTab('settings');
      setScreenStack(['Settings', 'SereusConnections']);
    });
    return () => { stopLinks(); stopWatching(); };
  }, []);

  // An owner removed this device from its cadre (screens/sereus-connections.md → Removed): say so
  // from whichever screen is open, and offer the screen that starts again.
  useEffect(() => {
    let wasRemoved = cadreService.status.get().state === 'removed';
    return cadreService.status.subscribe((status) => {
      const removed = status.state === 'removed';
      if (removed && !wasRemoved) {
        Alert.alert(t('removed.title'), t('removed.alertBody'), [
          { text: t('sync.dismiss'), style: 'cancel' },
          { text: t('sereus.title'), onPress: () => { setTab('settings'); setScreenStack(['Settings', 'SereusConnections']); } },
        ]);
      }
      wasRemoved = removed;
    });
  }, [t]);

  // A background save the cadre refused is reported from whichever screen is open
  // (global/async-activity.md → Sync status → Not saved). It also stays listed under
  // Sereus Connections → Sync until dismissed.
  useEffect(() => onChangeFailed((c) => {
    Alert.alert(t(c.intent.kind === 'other' ? 'sync.changeNotSavedTitle' : 'sync.notSavedTitle'), t('sync.notSavedBody', { reason: c.error ?? '' }), [
      { text: t('sync.dismiss') },
    ]);
  }), [t]);

  const pushScreen = (next: Screen) => setScreenStack((prev) => [...prev, next]);
  const popScreen = () =>
    setScreenStack((prev) => {
      if (prev.length <= 1) return prev;
      return prev.slice(0, -1);
    });

  const resetToTabRoot = (nextTab: Tab) => {
    setTab(nextTab);
    const rootScreen: Screen =
      nextTab === 'assistant'
        ? 'Assistant'
        : nextTab === 'catalog'
          ? 'ConfigureCatalog'
          : nextTab === 'settings'
            ? 'Settings'
            : 'LogHistory';
    setScreenStack([rootScreen]);
  };

  // Open the new-entry screen (used by reminder notification taps and deep links).
  const openNewEntry = () => {
    setEditMode('new');
    setEditEntryId(undefined);
    setTab('home');
    setScreenStack(['LogHistory', 'EditEntry']);
  };

  // Reminders: create the notifee channel, (re)schedule from the persisted state, and
  // route notification taps to the new-entry screen. Re-arm on foreground so the
  // inactivity nudge is measured from the last time the app was active.
  useEffect(() => {
    let mounted = true;
    (async () => {
      await initReminders();
      await syncReminders();
      // Entering the app clears any lingering reminder nudge from the tray.
      await clearDeliveredReminders();
      const initial = await getInitialReminderRoute();
      if (mounted && initial) openNewEntry();
    })();

    const unsubPress = onReminderPress(() => openNewEntry());
    const appStateSub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        syncReminders();
        clearDeliveredReminders();
      }
    });
    return () => {
      mounted = false;
      unsubPress();
      appStateSub.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Android hardware back: pop a pushed screen (the "back arrow" case) rather than
  // exiting the app. At a tab root, fall back to the Home tab; only exit from Home.
  useEffect(() => {
    const onBack = () => {
      if (showOnboarding && screen !== 'SereusConnections') return false;
      if (screenStack.length > 1) {
        popScreen();
        return true;
      }
      if (tab !== 'home') {
        resetToTabRoot('home');
        return true;
      }
      return false; // Home root — let the OS background/exit the app.
    };
    const sub = BackHandler.addEventListener('hardwareBackPress', onBack);
    return () => sub.remove();
  }, [screenStack.length, tab, showOnboarding, screen]);

  // Deep link navigation:
  // - Variant is handled globally by VariantProvider + module-level currentVariant (data adapters read getVariant()).
  // - Here we only translate { route, params } into in-app navigation/params.
  useEffect(() => {
    if (!route) return;

    const allowed: Screen[] = [
      'LogHistory',
      'EditEntry',
      'ConfigureCatalog',
      'EditItem',
      'EditBundle',
      'Graphs',
      'GraphCreate',
      'GraphView',
      'Settings',
      'BackupRestore',
      'SereusConnections',
      'Reminders',
      'Assistant',
      'ApiKeys',
    ];

    if (!allowed.includes(route as Screen)) return;

    const target = route as Screen;

    // Apply per-screen params (best-effort; ignore unknown params).
    if (target === 'EditEntry') {
      const mode = (params.mode as EditEntryMode) || 'new';
      setEditMode(mode);
      setEditEntryId(params.entryId || undefined);
    }
    if (target === 'EditItem') {
      setEditItemId(params.itemId || undefined);
      setEditItemType(normalizeCatalogType(params.type));
    }
    if (target === 'EditBundle') {
      setEditBundleId(params.bundleId || undefined);
      setEditBundleType(normalizeCatalogType(params.type));
    }
    if (target === 'GraphView') {
      setCurrentGraphId(params.graphId || null);
    }

    // Set tab for screen family (legacy parity).
    if (target === 'LogHistory' || target === 'EditEntry' || target === 'Graphs' || target === 'GraphCreate' || target === 'GraphView') {
      setTab('home');
    } else if (target === 'Assistant') {
      setTab('assistant');
    } else if (target === 'ConfigureCatalog' || target === 'EditItem' || target === 'EditBundle') {
      setTab('catalog');
    } else {
      setTab('settings');
    }

    // Deep link resets stack to the target screen (legacy behavior).
    setScreenStack([target]);
    // Applied together with the stack (one render), so a deep link remounts the screen
    // once.  Keying on `linkSeq` directly remounted it twice — once when the link arrived,
    // again when the stack changed — and the discarded first copy's queries kept running.
    setAppliedLinkSeq(linkSeq);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkSeq, params, route]);

  // Force remount after each deep link so screens re-run their data loads with the latest mock variant.
  const dlKey = `dl-${appliedLinkSeq}`;
  // Also remount on stack changes so returning to a previous screen refreshes its data.
  const navKey = `${dlKey}-nav-${screenStack.join('>')}`;

  // First-run onboarding gate (design/specs/mobile/global/general.md · story 01-exploring).
  if (!catalogChecked) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator />
      </View>
    );
  }
  // A node code opened from outside (system camera, a link) may arrive on first run:
  // let Sereus Connections show over onboarding; Back returns to onboarding.
  if (showOnboarding && screen !== 'SereusConnections') {
    return (
      <GettingStarted
        onDone={() => { setShowOnboarding(false); resetToTabRoot('home'); }}
        onStartScratch={() => { setShowOnboarding(false); resetToTabRoot('catalog'); }}
      />
    );
  }

  return screen === 'EditEntry' ? (
    <EditEntry key={navKey} mode={editMode} entryId={editEntryId} onBack={popScreen} />
  ) : screen === 'ConfigureCatalog' ? (
    <ConfigureCatalog
      key={navKey}
      onNavigateTab={resetToTabRoot}
      activeTab={tab}
      onImportBuiltinCatalog={() => setShowOnboarding(true)}
      onAddItem={(type) => {
        setEditItemId(undefined);
        setEditItemType(type);
        pushScreen('EditItem');
      }}
      onEditItem={(itemId) => {
        setEditItemId(itemId);
        setEditItemType(undefined);
        pushScreen('EditItem');
      }}
      onAddBundle={(type) => {
        setEditBundleId(undefined);
        setEditBundleType(type);
        pushScreen('EditBundle');
      }}
      onEditBundle={(bundleId) => {
        setEditBundleId(bundleId);
        setEditBundleType(undefined);
        pushScreen('EditBundle');
      }}
    />
  ) : screen === 'EditItem' ? (
    <EditItem key={navKey} itemId={editItemId} type={editItemType} onBack={popScreen} />
  ) : screen === 'EditBundle' ? (
    <EditBundle key={navKey} bundleId={editBundleId} type={editBundleType} onBack={popScreen} />
  ) : screen === 'Graphs' ? (
    <Graphs
      key={navKey}
      onBack={popScreen}
      onCreate={() => pushScreen('GraphCreate')}
      onView={(graphId) => {
        setCurrentGraphId(graphId);
        pushScreen('GraphView');
      }}
      onClose={(graphId) => {
        deleteGraph(graphId).then(setGraphs).catch(() => setGraphs((prev) => prev.filter((g) => g.id !== graphId)));
        if (currentGraphId === graphId) setCurrentGraphId(null);
      }}
      graphs={graphs}
      loading={graphsLoading}
      error={graphsError}
    />
  ) : screen === 'GraphCreate' ? (
    <GraphCreate
      key={navKey}
      onBack={popScreen}
      onGraphCreated={(graph) => {
        saveGraph(graph).then(setGraphs).catch(() => setGraphs((prev) => [graph, ...prev]));
        setCurrentGraphId(graph.id);
        pushScreen('GraphView');
      }}
    />
  ) : screen === 'GraphView' ? (
    currentGraph ? (
      <GraphView key={navKey} graph={currentGraph} onBack={popScreen} />
    ) : (
      <Graphs
        key={navKey}
        onBack={popScreen}
        onCreate={() => pushScreen('GraphCreate')}
        onView={(graphId) => {
          setCurrentGraphId(graphId);
          pushScreen('GraphView');
        }}
        onClose={(graphId) => deleteGraph(graphId).then(setGraphs).catch(() => setGraphs((prev) => prev.filter((g) => g.id !== graphId)))}
        graphs={graphs}
        loading={graphsLoading}
        error={graphsError}
      />
    )
  ) : screen === 'Assistant' ? (
    <Assistant
      key={navKey}
      onNavigateTab={resetToTabRoot}
      activeTab={tab}
      onOpenApiKeys={() => pushScreen('ApiKeys')}
      isConfigured={assistantConfigured}
    />
  ) : screen === 'ApiKeys' ? (
    <ApiKeys key={navKey} onBack={popScreen} />
  ) : screen === 'Settings' ? (
    <Settings
      key={navKey}
      onNavigateTab={resetToTabRoot}
      activeTab={tab}
      onOpenAssistantSetup={() => pushScreen('ApiKeys')}
      onOpenSereus={() => pushScreen('SereusConnections')}
      onOpenReminders={() => pushScreen('Reminders')}
      onOpenBackupRestore={() => pushScreen('BackupRestore')}
    />
  ) : screen === 'BackupRestore' ? (
    <BackupRestore key={navKey} onBack={popScreen} />
  ) : screen === 'SereusConnections' ? (
    <SereusConnections key={navKey} onBack={popScreen} />
  ) : screen === 'Reminders' ? (
    <Reminders key={navKey} onBack={popScreen} />
  ) : (
    <LogHistory
      key={navKey}
      onAddNew={() => {
        setEditMode('new');
        setEditEntryId(undefined);
        pushScreen('EditEntry');
      }}
      onClone={(entryId) => {
        setEditMode('clone');
        setEditEntryId(entryId);
        pushScreen('EditEntry');
      }}
      onEdit={(entryId) => {
        setEditMode('edit');
        setEditEntryId(entryId);
        pushScreen('EditEntry');
      }}
      onOpenGraphs={() => pushScreen('Graphs')}
      onNavigateTab={resetToTabRoot}
      activeTab={tab}
      onImportBuiltinCatalog={() => setShowOnboarding(true)}
      onOpenSync={() => {
        setTab('settings');
        setScreenStack(['Settings', 'SereusConnections']);
      }}
    />
  );
}

function normalizeCatalogType(value: unknown): CatalogType | undefined {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return undefined;
  const lower = raw.toLowerCase();
  if (lower === 'activity') return 'Activity';
  if (lower === 'condition') return 'Condition';
  if (lower === 'outcome') return 'Outcome';
  return undefined;
}
