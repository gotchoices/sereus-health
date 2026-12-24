/**
 * The Documents section of an entry (`design/specs/mobile/screens/edit-entry.md`,
 * `global/general.md` · Documents).
 *
 * Shows documents already attached plus ones picked in this session but not yet saved, and is the
 * ONE place the keep mark is rendered, so "kept elsewhere too" and "only on this device" are worded
 * the same wherever a document appears.
 */
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from 'react-native-vector-icons/Ionicons';
import {
  DocumentTooLargeError,
  DocumentUnavailableError,
  captureDocumentPhoto,
  formatBytes,
  openDocument,
  pickDocumentFile,
  removeDocument,
  type AttachedDocument,
  type PickedDocument,
} from '../data/entryDocuments';
import { newSchemaState } from '@serfab/health-core';
import { spacing, typography, useTheme } from '../theme/useTheme';
import { useT } from '../i18n/useT';

const HIT_SLOP = { top: 12, bottom: 12, left: 12, right: 12 };

function iconFor(mediaType: string | null): string {
  if (mediaType?.startsWith('image/')) return 'image-outline';
  if (mediaType === 'application/pdf') return 'document-text-outline';
  return 'document-outline';
}

export default function DocumentList(props: {
  /** Documents already in the record. Empty in new/clone mode. */
  attached: readonly AttachedDocument[];
  /** Picked in this session; attached when the entry is saved. */
  pending: readonly PickedDocument[];
  onPending: (next: PickedDocument[]) => void;
  onAttachedChanged: () => void;
}) {
  const theme = useTheme();
  const t = useT();
  const [busy, setBusy] = useState(false);

  /**
   * Whether this record can hold documents at all.
   *
   * `log_entry_documents` arrived in schema 2, and a strand applies a new schema only once it can
   * reach its cohort — so an install that predates documents and has no second machine never gets
   * the table. Read after `attached` settles rather than on mount, because that is when the strand
   * is known to be open; 'ready' until then, so nothing flickers on a healthy record.
   */
  const [schema, setSchema] = useState<'ready' | 'waiting' | 'failed'>('ready');
  useEffect(() => { setSchema(newSchemaState()); }, [props.attached]);

  const add = async (pick: () => Promise<PickedDocument | null>) => {
    setBusy(true);
    try {
      const picked = await pick();
      if (picked) props.onPending([...props.pending, picked]);
    } catch (e) {
      if (e instanceof DocumentTooLargeError) Alert.alert(t('documents.tooLargeTitle'), e.message);
      else Alert.alert(t('documents.tooLargeTitle'), String((e as Error)?.message ?? e));
    } finally {
      setBusy(false);
    }
  };

  const onAdd = () => {
    Alert.alert(t('documents.addTitle'), undefined, [
      { text: t('documents.addFile'), onPress: () => void add(pickDocumentFile) },
      { text: t('documents.addPhoto'), onPress: () => void add(captureDocumentPhoto) },
      { text: t('common.cancel'), style: 'cancel' },
    ]);
  };

  const onOpen = async (doc: AttachedDocument) => {
    setBusy(true);
    try {
      await openDocument(doc);
    } catch (e) {
      if (e instanceof DocumentUnavailableError) {
        Alert.alert(t('documents.unavailableTitle'), t('documents.unavailableBody'));
      } else {
        Alert.alert(t('documents.unavailableTitle'), String((e as Error)?.message ?? e));
      }
    } finally {
      setBusy(false);
    }
  };

  const onRemove = (doc: AttachedDocument) => {
    Alert.alert(t('documents.removeTitle'), t('documents.removeBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('documents.remove'),
        style: 'destructive',
        onPress: async () => {
          await removeDocument(doc);
          props.onAttachedChanged();
        },
      },
    ]);
  };

  return (
    <View>
      <View style={styles.header}>
        <Text style={[styles.label, { color: theme.textSecondary }]}>{t('documents.section')}</Text>
        {busy ? <ActivityIndicator size="small" color={theme.textSecondary} /> : null}
      </View>

      {props.attached.map((doc) => (
        <TouchableOpacity
          key={doc.id}
          style={[styles.row, { borderColor: theme.border }]}
          onPress={() => void onOpen(doc)}
          activeOpacity={0.7}
        >
          <Ionicons name={iconFor(doc.mediaType)} size={20} color={theme.textSecondary} />
          <View style={styles.rowText}>
            <Text style={{ color: theme.textPrimary }} numberOfLines={1}>{doc.name}</Text>
            <Text style={[typography.small, { color: theme.textSecondary }]} numberOfLines={1}>
              {formatBytes(doc.size)}
              {' · '}
              {doc.keep === 'elsewhere' ? t('documents.keptElsewhere') : t('documents.onlyHere')}
            </Text>
          </View>
          <View
            accessible
            accessibilityLabel={doc.keep === 'elsewhere' ? t('documents.keptElsewhere') : t('documents.onlyHere')}
          >
            <Ionicons
              name={doc.keep === 'elsewhere' ? 'cloud-done-outline' : 'cloud-offline-outline'}
              size={16}
              color={theme.textSecondary}
            />
          </View>
          <TouchableOpacity onPress={() => onRemove(doc)} hitSlop={HIT_SLOP} accessibilityRole="button">
            <Ionicons name="close-outline" size={20} color={theme.textSecondary} />
          </TouchableOpacity>
        </TouchableOpacity>
      ))}

      {props.pending.map((p, i) => (
        <View key={`${p.uri}-${i}`} style={[styles.row, { borderColor: theme.border }]}>
          <Ionicons name={iconFor(p.mediaType)} size={20} color={theme.textSecondary} />
          <View style={styles.rowText}>
            <Text style={{ color: theme.textPrimary }} numberOfLines={1}>{p.name}</Text>
            <Text style={[typography.small, { color: theme.textSecondary }]} numberOfLines={1}>
              {formatBytes(p.size)}{' · '}{t('documents.pending')}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => props.onPending(props.pending.filter((_, j) => j !== i))}
            hitSlop={HIT_SLOP}
            accessibilityRole="button"
          >
            <Ionicons name="close-outline" size={20} color={theme.textSecondary} />
          </TouchableOpacity>
        </View>
      ))}

      {schema === 'ready' && !props.attached.length && !props.pending.length ? (
        <Text style={[typography.small, { color: theme.textSecondary, marginBottom: spacing[1] }]}>
          {t('documents.emptyHint')}
        </Text>
      ) : null}

      {/* Say why rather than offer an attach that cannot land. */}
      {schema === 'ready' ? (
        <TouchableOpacity onPress={onAdd} style={styles.addRow} disabled={busy}>
          <Ionicons name="attach-outline" size={18} color={theme.accentPrimary} />
          <Text style={{ color: theme.accentPrimary, fontWeight: '600' }}>{t('documents.add')}</Text>
        </TouchableOpacity>
      ) : (
        <View style={styles.addRow}>
          <Ionicons name="time-outline" size={18} color={theme.textSecondary} />
          <Text style={[typography.small, { color: theme.textSecondary, flex: 1 }]}>
            {t(schema === 'failed' ? 'documents.waitingFailed' : 'documents.waiting')}
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing[1], marginBottom: spacing[1] },
  label: { ...typography.small },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: spacing[2],
    paddingVertical: spacing[1],
    marginBottom: spacing[1],
  },
  rowText: { flex: 1 },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: spacing[1], paddingVertical: spacing[1] },
});
