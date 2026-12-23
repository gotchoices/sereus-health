import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { getLogHistoryEntry, getLogHistoryPage, type LogEntry, type LogCursor } from '../data/logHistory';
import SyncStatusLine from '../components/SyncStatusLine';
import { getPendingChanges, onChangeCommitted } from '../sync/pendingChanges';
import { newestFirst, overlayHistory } from '../sync/historyOverlay';
import { usePendingChanges } from '../sync/usePendingChanges';
import { getTypeCount } from '../data/catalogImport';
import { getDocumentCounts } from '../db/documents';
import { track } from '@serfab/health-core';
import { spacing, typography, useTheme } from '../theme/useTheme';
import { useT } from '../i18n/useT';

type Tab = 'home' | 'catalog' | 'assistant' | 'settings';

/**
 * One shared formatter, and each timestamp formatted once.  `toLocaleString` builds a new
 * `Intl.DateTimeFormat` on every call, which on Hermes made re-rendering History after a save
 * cost most of a second on a Galaxy S7.
 */
let timestampFormat: Intl.DateTimeFormat | null = null;
const formattedTimestamps = new Map<string, string>();
function formatTimestamp(iso: string): string {
  const cached = formattedTimestamps.get(iso);
  if (cached !== undefined) return cached;
  timestampFormat ??= new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  const text = timestampFormat.format(new Date(iso));
  if (formattedTimestamps.size >= 2000) formattedTimestamps.clear();
  formattedTimestamps.set(iso, text);
  return text;
}

type EntryMark = 'saving' | 'local' | undefined;

/**
 * One History row.  Memoized: a save changes the pending list several times (saving, written,
 * synced), and only the rows whose entry or mark changed need to render again.
 */
const EntryRow = memo(function EntryRow(props: {
  item: LogEntry;
  mark: EntryMark;
  /** How many documents this entry carries; 0 shows nothing. */
  documents: number;
  onEdit: (entryId: string) => void;
  onClone: (entryId: string) => void;
}) {
  const { item, mark } = props;
  const theme = useTheme();
  const t = useT();
  const allNames = [...(item.bundles ?? []), ...(item.items ?? [])];
  const shown = allNames.slice(0, 3);
  const remaining = Math.max(0, allNames.length - shown.length);
  const itemsLine =
    shown.join(', ') + (remaining > 0 ? `, ${t('logHistory.itemsMore', { count: remaining })}` : '');

  return (
    <TouchableOpacity
      style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}
      activeOpacity={0.8}
      onPress={() => props.onEdit(item.id)}
    >
      {/* Line 1 */}
      <View style={styles.row1}>
        <View style={[styles.badge, { backgroundColor: badgeColor(theme, item.type) }]}>
          <Text style={styles.badgeText}>{item.type}</Text>
        </View>
        <Text style={[styles.timestamp, { color: theme.textSecondary }]} numberOfLines={1}>
          {formatTimestamp(item.timestamp)}
        </Text>
        {mark ? (
          <View
            style={styles.syncMark}
            accessible
            accessibilityLabel={mark === 'local' ? t('sync.markLocal') : t('sync.markSaving')}
          >
            <Ionicons
              name={mark === 'local' ? 'cloud-offline-outline' : 'time-outline'}
              size={14}
              color={theme.textSecondary}
            />
          </View>
        ) : null}

        <TouchableOpacity
          style={styles.cloneButton}
          onPress={() => props.onClone(item.id)}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          accessibilityRole="button"
          accessibilityLabel={t('logHistory.clone')}
        >
          <Ionicons name="copy-outline" size={18} color={theme.textSecondary} />
        </TouchableOpacity>
      </View>

      {/* Line 2 — the paperclip goes here, not on line 1: that row already carries the type badge,
          the timestamp, the sync mark and the clone button. */}
      <View style={styles.row2}>
        {props.documents > 0 ? (
          <View
            style={styles.clip}
            accessible
            accessibilityLabel={t('logHistory.documentCount', { count: props.documents })}
          >
            <Ionicons name="attach-outline" size={14} color={theme.textSecondary} />
            <Text style={[typography.small, { color: theme.textSecondary }]}>{props.documents}</Text>
          </View>
        ) : null}
        <Text style={[styles.items, { color: theme.textPrimary }]} numberOfLines={1}>
          {itemsLine}
        </Text>
      </View>

      {/* Line 3 (optional) */}
      {item.comment ? (
        <Text style={[styles.comment, { color: theme.textSecondary }]} numberOfLines={1}>
          {item.comment}
        </Text>
      ) : null}
    </TouchableOpacity>
  );
});

function badgeColor(theme: ReturnType<typeof useTheme>, type: string): string {
  const lowerType = type.toLowerCase();
  if (lowerType === 'activity') return theme.accentActivity;
  if (lowerType === 'condition') return theme.accentCondition;
  if (lowerType === 'outcome') return theme.accentOutcome;
  return theme.accentPrimary;
}

export default function LogHistory(props: {
  onAddNew: () => void;
  onClone: (entryId: string) => void;
  onEdit: (entryId: string) => void;
  onOpenGraphs: () => void;
  onNavigateTab: (tab: Tab) => void;
  onImportBuiltinCatalog?: () => void;
  /** Open the sync detail (Sereus Connections) from the status line. */
  onOpenSync?: () => void;
  activeTab: Tab;
}) {
  const theme = useTheme();
  const t = useT();
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const [cursor, setCursor] = useState<LogCursor | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [catalogEmpty, setCatalogEmpty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filterVisible, setFilterVisible] = useState(false);
  const [filterText, setFilterText] = useState('');
  const [docsOnly, setDocsOnly] = useState(false);
  /** entryId -> document count, for the paperclip. Entries with none are absent. */
  const [docCounts, setDocCounts] = useState<Map<string, number>>(new Map());
  const pending = usePendingChanges();

  // A background save landed: patch that one row instead of reloading the list.  The change's
  // preview is the row as the editor built it, which is what History shows, so it goes in as is:
  // reading the entry back costs three queries (over a second on a Galaxy S7) on every save.  The
  // database is read only for a change without a preview; the next load replaces either.
  useEffect(() => onChangeCommitted(({ kind, entryId }) => {
    if (kind === 'delete') {
      setEntries((prev) => prev.filter((e) => e.id !== entryId));
      return;
    }
    const preview = [...getPendingChanges()]
      .reverse()
      .find((c) => c.intent.kind !== 'other' && c.intent.entryId === entryId && c.preview)?.preview;
    if (preview) {
      setEntries((prev) => {
        const next = [...prev.filter((e) => e.id !== entryId), preview];
        next.sort(newestFirst);
        return next;
      });
      return;
    }
    getLogHistoryEntry(entryId)
      .then((row) => {
        setEntries((prev) => {
          const rest = prev.filter((e) => e.id !== entryId);
          if (!row) return rest;
          const next = [...rest, row];
          next.sort(newestFirst);
          return next;
        });
      })
      .catch((err) => console.error('[LogHistory] Failed to refresh a saved entry', err));
  }), []);

  // Initial load: first page (global spinner) + catalog-empty check.
  useEffect(() => {
    let alive = true;
    setLoading(true);
    track(Promise.all([getLogHistoryPage(null), getTypeCount()]))
      .then(([page, typeCount]) => {
        if (!alive) return;
        setEntries(page.entries);
        setCursor(page.nextCursor);
        setHasMore(page.nextCursor !== null);
        setCatalogEmpty(typeCount === 0);
        setError(null);
      })
      .catch((err) => {
        if (!alive) return;
        // eslint-disable-next-line no-console
        console.error('[LogHistory] Failed to load history', err);
        // A refused start says what to do; anything else gets the generic line.
        setError(
          err?.name === 'RemovedFromCadreError'
            ? t('removed.alertBody')
            : err?.name === 'LegacyInstallError' || err?.name === 'StrandStillMovingError'
              ? err.message
              : t('logHistory.errorLoading'),
        );
      })
      .finally(() => {
        if (!alive) return;
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [t]);

  // Infinite scroll: pull the next page as the user nears the bottom. Not
  // track()ed — a small footer spinner is less intrusive than the global one.
  const loadMore = useCallback(() => {
    if (loading || loadingMore || !hasMore || !cursor) return;
    setLoadingMore(true);
    getLogHistoryPage(cursor)
      .then((page) => {
        setEntries((prev) => [...prev, ...page.entries]);
        setCursor(page.nextCursor);
        setHasMore(page.nextCursor !== null);
      })
      .catch((err) => {
        // eslint-disable-next-line no-console
        console.error('[LogHistory] Failed to load more', err);
      })
      .finally(() => setLoadingMore(false));
  }, [cursor, hasMore, loading, loadingMore]);

  // Pending changes overlay the stored rows: a saved entry shows at once, a deleted one hides.
  const overlay = useMemo(() => overlayHistory(entries, pending), [entries, pending]);

  // Document counts for the rows on screen, in ONE query for the page rather than one per row.
  // Keyed on the id list, so paging in more entries refetches and a re-render does not.
  const rowIdKey = overlay.rows.map((e) => e.id).join(',');
  useEffect(() => {
    const ids = rowIdKey ? rowIdKey.split(',') : [];
    if (!ids.length) { setDocCounts(new Map()); return; }
    let alive = true;
    getDocumentCounts(ids)
      .then((counts) => { if (alive) setDocCounts(counts); })
      .catch((err) => console.warn('[LogHistory] document counts failed', err));
    return () => { alive = false; };
  }, [rowIdKey]);

  const filtered = useMemo(() => {
    // Global filter rule: when filter UI is hidden, retain the text but do not filter the list.
    const q = (filterVisible ? filterText : '').trim().toLowerCase();
    const onlyDocs = filterVisible && docsOnly;
    const rows = onlyDocs ? overlay.rows.filter((e) => (docCounts.get(e.id) ?? 0) > 0) : overlay.rows;
    if (!q) return rows;
    return rows.filter((e) => {
      if (e.type.toLowerCase().includes(q)) return true;
      if (e.timestamp.toLowerCase().includes(q)) return true;
      if (e.comment?.toLowerCase().includes(q)) return true;
      if (e.items.some((it) => it.toLowerCase().includes(q))) return true;
      if (e.bundles?.some((b) => b.toLowerCase().includes(q))) return true;
      return false;
    });
  }, [overlay, filterText, filterVisible, docsOnly, docCounts]);

  // Stable callbacks for the memoized rows: the latest props without re-rendering every row.
  const propsRef = useRef(props);
  propsRef.current = props;
  const onEdit = useCallback((id: string) => propsRef.current.onEdit(id), []);
  const onClone = useCallback((id: string) => propsRef.current.onClone(id), []);
  const marks = overlay.marks;
  const renderEntry = useCallback(
    ({ item }: { item: LogEntry }) => (
      <EntryRow
        item={item}
        mark={marks.get(item.id) as EntryMark}
        documents={docCounts.get(item.id) ?? 0}
        onEdit={onEdit}
        onClone={onClone}
      />
    ),
    [marks, docCounts, onEdit, onClone],
  );

  // Empty state depends on WHY the list is empty:
  //  - catalog empty  → guide the user to set up a catalog (onboarding)
  //  - catalog present → just prompt to create the first entry
  const renderEmptyState = () =>
    catalogEmpty ? (
      <View style={styles.center}>
        <Text style={[styles.emptyTitle, { color: theme.textPrimary }]}>{t('logHistory.emptyCatalogTitle')}</Text>
        <Text style={{ color: theme.textSecondary, textAlign: 'center', marginBottom: spacing[3] }}>
          {t('logHistory.emptyCatalogMessage')}
        </Text>
        <TouchableOpacity
          style={[styles.ctaButton, { backgroundColor: theme.accentPrimary }]}
          onPress={props.onImportBuiltinCatalog}
        >
          <Text style={styles.ctaButtonText}>{t('logHistory.emptyImportBuiltin')}</Text>
        </TouchableOpacity>
      </View>
    ) : (
      <View style={styles.center}>
        <Text style={[styles.emptyTitle, { color: theme.textPrimary }]}>{t('logHistory.emptyTitle')}</Text>
        <Text style={{ color: theme.textSecondary, textAlign: 'center', marginBottom: spacing[3] }}>
          {t('logHistory.emptyNoEntriesMessage')}
        </Text>
        <TouchableOpacity
          style={[styles.ctaButton, { backgroundColor: theme.accentPrimary }]}
          onPress={props.onAddNew}
        >
          <Text style={styles.ctaButtonText}>{t('logHistory.emptyCreateFirst')}</Text>
        </TouchableOpacity>
      </View>
    );

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      {/* Header */}
      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <View style={styles.headerLeft}>
          <Image source={require('../assets/logo.png')} style={styles.logo} />
          <Text style={[styles.headerTitle, { color: theme.textPrimary }]}>{t('logHistory.title')}</Text>
        </View>
        <View style={styles.headerActions}>
          <TouchableOpacity
            onPress={props.onOpenGraphs}
            style={styles.headerIcon}
            accessibilityRole="button"
            accessibilityLabel={t('logHistory.openGraphs')}
          >
            <Ionicons name="stats-chart-outline" size={22} color={theme.textSecondary} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setFilterVisible((v) => !v)}
            style={styles.headerIcon}
            accessibilityRole="button"
            accessibilityLabel={t('logHistory.search')}
          >
            <Ionicons name="search-outline" size={22} color={theme.textSecondary} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={props.onAddNew}
            style={styles.headerIcon}
            accessibilityRole="button"
            accessibilityLabel={t('logHistory.newEntry')}
          >
            <Ionicons name="add-circle" size={28} color={theme.accentPrimary} />
          </TouchableOpacity>
        </View>
      </View>

      <SyncStatusLine onPress={props.onOpenSync} />

      {/* Filter bar */}
      {filterVisible ? (
        <View style={[styles.filterBar, { backgroundColor: theme.surface, borderBottomColor: theme.border }]}>
          <Ionicons name="search-outline" size={18} color={theme.textSecondary} />
          <TextInput
            value={filterText}
            onChangeText={setFilterText}
            placeholder={t('logHistory.filterPlaceholder')}
            placeholderTextColor={theme.textSecondary}
            style={[styles.filterInput, { color: theme.textPrimary }]}
          />
          <TouchableOpacity
            onPress={() => setDocsOnly((v) => !v)}
            hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityState={{ selected: docsOnly }}
            accessibilityLabel={t('documents.filterToggle')}
          >
            <Ionicons
              name="attach-outline"
              size={18}
              color={docsOnly ? theme.accentPrimary : theme.textSecondary}
            />
          </TouchableOpacity>
          {filterText ? (
            <TouchableOpacity onPress={() => setFilterText('')}>
              <Ionicons name="close-circle" size={18} color={theme.textSecondary} />
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      {/* Content */}
      {loading ? (
        <View style={styles.center}>
          <Text style={{ color: theme.textSecondary }}>Loading…</Text>
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Text style={{ color: theme.textSecondary }}>{error}</Text>
          <TouchableOpacity onPress={() => setFilterVisible(false)} style={styles.retry}>
            <Text style={{ color: theme.accentPrimary }}>{t('logHistory.retry')}</Text>
          </TouchableOpacity>
        </View>
      ) : filtered.length === 0 ? (
        renderEmptyState()
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(e) => e.id}
          renderItem={renderEntry}
          contentContainerStyle={{ padding: spacing[2] }}
          onEndReached={loadMore}
          onEndReachedThreshold={0.5}
          ListFooterComponent={
            loadingMore ? (
              <View style={{ paddingVertical: spacing[3] }}>
                <ActivityIndicator color={theme.textSecondary} />
              </View>
            ) : null
          }
        />
      )}

      {/* Bottom tab bar (4 tabs per navigation.md: Home, Assistant, Catalog, Settings) */}
      <View style={[styles.tabBar, { backgroundColor: theme.surface, borderTopColor: theme.border }]}>
        <TouchableOpacity style={styles.tab} onPress={() => props.onNavigateTab('home')}>
          <Ionicons
            name={props.activeTab === 'home' ? 'home' : 'home-outline'}
            size={20}
            color={props.activeTab === 'home' ? theme.accentPrimary : theme.textSecondary}
          />
          <Text style={[styles.tabLabel, { color: props.activeTab === 'home' ? theme.accentPrimary : theme.textSecondary }]}>
            {t('navigation.home')}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.tab} onPress={() => props.onNavigateTab('assistant')}>
          <Ionicons
            name={props.activeTab === 'assistant' ? 'sparkles' : 'sparkles-outline'}
            size={20}
            color={props.activeTab === 'assistant' ? theme.accentPrimary : theme.textSecondary}
          />
          <Text style={[styles.tabLabel, { color: props.activeTab === 'assistant' ? theme.accentPrimary : theme.textSecondary }]}>
            {t('navigation.assistant')}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.tab} onPress={() => props.onNavigateTab('catalog')}>
          <Ionicons
            name={props.activeTab === 'catalog' ? 'list' : 'list-outline'}
            size={20}
            color={props.activeTab === 'catalog' ? theme.accentPrimary : theme.textSecondary}
          />
          <Text style={[styles.tabLabel, { color: props.activeTab === 'catalog' ? theme.accentPrimary : theme.textSecondary }]}>
            {t('navigation.catalog')}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.tab} onPress={() => props.onNavigateTab('settings')}>
          <Ionicons
            name={props.activeTab === 'settings' ? 'settings' : 'settings-outline'}
            size={20}
            color={props.activeTab === 'settings' ? theme.accentPrimary : theme.textSecondary}
          />
          <Text style={[styles.tabLabel, { color: props.activeTab === 'settings' ? theme.accentPrimary : theme.textSecondary }]}>
            {t('navigation.settings')}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  syncMark: { marginLeft: 4 },
  container: { flex: 1 },
  header: {
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2],
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: spacing[2], flexShrink: 1 },
  logo: { width: 24, height: 24, resizeMode: 'contain' },
  headerTitle: { ...typography.title },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  headerIcon: { paddingHorizontal: spacing[1] },
  row2: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  clip: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  filterBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2],
    borderBottomWidth: 1,
  },
  filterInput: { flex: 1, ...typography.body, paddingVertical: 0 },
  card: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
  },
  row1: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    marginBottom: 4,
  },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  badgeText: { color: '#fff', fontWeight: '600', fontSize: 12 },
  timestamp: { flex: 1, ...typography.small },
  cloneButton: { paddingLeft: spacing[1] },
  items: { ...typography.body, marginBottom: 4 },
  comment: { fontStyle: 'italic', ...typography.small },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing[4], gap: spacing[2] },
  emptyTitle: { ...typography.title, marginBottom: spacing[1] },
  retry: { padding: spacing[2] },
  ctaButton: {
    paddingVertical: spacing[2],
    paddingHorizontal: spacing[4],
    borderRadius: 8,
    marginBottom: spacing[2],
  },
  ctaButtonText: { color: '#fff', fontWeight: '600' },
  ctaButtonOutline: {
    paddingVertical: spacing[2],
    paddingHorizontal: spacing[4],
    borderRadius: 8,
    borderWidth: 1,
    marginBottom: spacing[2],
  },
  ctaButtonOutlineText: { fontWeight: '600' },
  ctaLink: { padding: spacing[2] },
  tabBar: {
    borderTopWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingVertical: spacing[2],
  },
  tab: { alignItems: 'center', gap: 4 },
  tabLabel: { ...typography.small },
});
