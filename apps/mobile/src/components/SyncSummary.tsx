import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { spacing, typography, useTheme } from '../theme/useTheme';
import { useT } from '../i18n/useT';
import { useCadreLifecycle } from '../sync/useCadreLifecycle';
import { usePendingChanges, summarize } from '../sync/usePendingChanges';
import { dismissChange, type PendingChange } from '../sync/pendingChanges';

const CATALOG_TABLES = ['types', 'categories', 'items', 'bundles', 'bundle_members', 'item_quantifiers'];

/** What an 'other' change was, from the tables it wrote (`app.<table>`). */
export function describeOther(tables: readonly string[], t: ReturnType<typeof useT>): string {
  const names = tables.map((x) => x.replace(/^app\./, ''));
  if (names.some((n) => n.startsWith('log_entr'))) return t('sync.entryChange');
  if (names.some((n) => CATALOG_TABLES.includes(n))) return t('sync.catalogChange');
  return t('sync.otherChange');
}

function describe(c: PendingChange, t: ReturnType<typeof useT>): string {
  if (c.intent.kind === 'other') return describeOther(c.intent.tables, t);
  const p = c.preview;
  if (!p) return c.intent.kind;
  const what = [...(p.bundles ?? []), ...p.items].slice(0, 2).join(', ');
  return `${p.type}${what ? ` — ${what}` : ''}`;
}

/**
 * Sereus Connections → Sync (screens/sereus-connections.md): the detail behind the app-wide
 * status line — what is waiting, since when, and any change not saved.
 */
export default function SyncSummary(props: { hasNodes: boolean }) {
  const theme = useTheme();
  const t = useT();
  const changes = usePendingChanges();
  const { waiting, oldestQueuedAt } = summarize(changes);
  const failed = changes.filter((c) => c.state === 'failed');
  // A solo phone has no cadre to reconnect to, so these lines need nodes.
  const { resuming, degraded } = useCadreLifecycle();
  const connection = !props.hasNodes ? null : resuming ? t('sync.reconnecting') : degraded ? t('sync.notConnectedDetail') : null;

  const line = (icon: string, text: string, color = theme.textSecondary, onDismiss?: () => void) => (
    <View key={text} style={styles.row}>
      <Ionicons name={icon} size={16} color={color} />
      <Text style={[styles.text, { color: theme.textPrimary }]}>{text}</Text>
      {onDismiss ? (
        <TouchableOpacity onPress={onDismiss} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Ionicons name="close" size={16} color={theme.textSecondary} />
        </TouchableOpacity>
      ) : null}
    </View>
  );

  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      {connection ? line('sync-outline', connection) : null}
      {failed.map((c) => line('alert-circle-outline', t('sync.notSavedItem', { what: describe(c, t) }), theme.error, () => dismissChange(c.key)))}
      {!props.hasNodes
        ? line('phone-portrait-outline', t('sync.onlyThisDevice'))
        : waiting
          ? line('cloud-offline-outline', t('sync.waitingDetail', {
              count: waiting,
              time: new Date(oldestQueuedAt ?? Date.now()).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }),
            }))
          : line('cloud-done-outline', t('sync.allSynced'))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2],
    gap: spacing[2],
    marginBottom: spacing[3],
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  text: { ...typography.small, flex: 1 },
});
