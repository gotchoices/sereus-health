import React, { useEffect, useState } from 'react';
import { Modal, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { spacing, typography, useTheme } from '../theme/useTheme';
import { useT } from '../i18n/useT';

/**
 * Create a Type by name (`design/specs/mobile/screens/configure-catalog.md`).
 *
 * Deliberately the plainest of the catalog modals: a Type has no parent to show, and retiring or
 * deleting one is not offered here — the entries that reference it make that a different question
 * from renaming a category. Shaped after `EditCategoryModal` so the two feel like one app.
 *
 * Until this existed a catalog could only arrive by import. Every other catalog screen starts from
 * a Type, so "Start from scratch" led somewhere a user could not leave.
 */
export default function NewTypeModal(props: {
  visible: boolean;
  /** Existing Type names, lower-cased — so a duplicate is caught before the write. */
  existingNames: string[];
  onCancel: () => void;
  onSave: (name: string) => Promise<void>;
}) {
  const theme = useTheme();
  const t = useT();

  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (props.visible) {
      setName('');
      setError(null);
      setSaving(false);
    }
  }, [props.visible]);

  const handleSave = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setError(t('newType.errorRequired'));
      return;
    }
    if (props.existingNames.includes(trimmed.toLowerCase())) {
      setError(t('newType.errorDuplicate'));
      return;
    }
    setSaving(true);
    try {
      await props.onSave(trimmed);
    } catch (e) {
      // The core checks for a duplicate too, case-insensitively, and wins where this list was
      // stale — another device may have added the same name since the screen loaded.
      const msg = e instanceof Error ? e.message : '';
      setError(msg === 'duplicate-name' ? t('newType.errorDuplicate') : t('newType.saveError'));
      setSaving(false);
    }
  };

  return (
    <Modal visible={props.visible} transparent animationType="fade" onRequestClose={props.onCancel}>
      <View style={styles.backdrop}>
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text style={[styles.title, { color: theme.textPrimary }]}>{t('newType.title')}</Text>
          <Text style={[styles.subtitle, { color: theme.textSecondary }]}>{t('newType.subtitle')}</Text>

          <Text style={[styles.label, { color: theme.textSecondary }]}>{t('newType.nameLabel')}</Text>
          <TextInput
            value={name}
            onChangeText={(v) => {
              setName(v);
              if (error) setError(null);
            }}
            placeholder={t('newType.namePlaceholder')}
            placeholderTextColor={theme.textSecondary}
            autoFocus
            style={[styles.input, { color: theme.textPrimary, borderColor: theme.border, backgroundColor: theme.background }]}
            onSubmitEditing={handleSave}
            returnKeyType="done"
          />
          {error ? <Text style={[styles.error, { color: theme.accentCondition ?? '#c0392b' }]}>{error}</Text> : null}

          <View style={styles.actionsRow}>
            <TouchableOpacity onPress={props.onCancel} style={styles.btnGhost} disabled={saving}>
              <Text style={{ color: theme.textSecondary, fontWeight: '600' }}>{t('common.cancel')}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={handleSave}
              style={[styles.btnPrimary, { backgroundColor: theme.accentPrimary, opacity: saving ? 0.6 : 1 }]}
              disabled={saving}
            >
              <Text style={{ color: '#fff', fontWeight: '600' }}>{t('newType.save')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: spacing[4] },
  card: { borderRadius: 14, borderWidth: 1, padding: spacing[4] },
  title: { ...typography.title },
  subtitle: { ...typography.small, marginTop: 2, marginBottom: spacing[3] },
  label: { ...typography.small, marginBottom: spacing[1] },
  input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: spacing[2], paddingVertical: spacing[2], ...typography.body },
  error: { ...typography.small, marginTop: spacing[1] },
  actionsRow: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing[2], marginTop: spacing[3] },
  btnGhost: { paddingVertical: spacing[2], paddingHorizontal: spacing[3], borderRadius: 8 },
  btnPrimary: { paddingVertical: spacing[2], paddingHorizontal: spacing[4], borderRadius: 8 },
});
