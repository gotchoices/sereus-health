import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from 'react-native-vector-icons/Ionicons';
import RNFS from 'react-native-fs';
import Share from 'react-native-share';
import { pick, types, errorCodes, isErrorWithCode } from '@react-native-documents/picker';
import yaml from 'js-yaml';
import { spacing, typography, useTheme } from '../theme/useTheme';
import { useT } from '../i18n/useT';
import { clearAllData } from '../db/clear';
import { requestBackupStoragePermission } from '../util/storagePermission';
import { createLogger, track } from '@serfab/health-core';
import { exportBackup, importBackup, type BackupData, type ImportPreview, type ImportProgress } from '../data/backup';
import { needsArchive, writeArchiveFile } from '../data/backupArchive';
import { looksLikeArchive, openArchiveFile } from '../data/backupArchiveRead';
import { newSchemaState, restoreArchiveDocuments, type OpenedArchive, type ReadAt } from '@serfab/health-core';
import { planDocumentCollection, type BackupScope } from '@serfab/health-core';

const logger = createLogger('BackupRestore');

/** An opened archive and the reader it came from, or null when the file was plain YAML. */
type OpenedArchiveFile = { archive: OpenedArchive; read: ReadAt } | null;

interface BackupRestoreProps {
  onBack: () => void;
}

export default function BackupRestore(props: BackupRestoreProps) {
  const theme = useTheme();
  const t = useT();
  const [isExporting, setIsExporting] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<ImportProgress | null>(null);
  /** Whether this record runs the schema that stores documents (see `newSchemaState`). */
  const [schema, setSchema] = useState<'ready' | 'waiting' | 'failed'>('ready');
  useEffect(() => { setSchema(newSchemaState()); }, []);

  /**
   * Ask what the backup should cover, and — for the whole record — what collecting it will cost.
   *
   * `import-export.md` · Running a whole-record backup: say what it will cost before starting, and
   * NEVER refuse. The phone may always produce one; it just says when a cadron would do it better.
   */
  const chooseScope = (): Promise<BackupScope | null> =>
    new Promise((resolve) => {
      Alert.alert(
        'What should the backup include?',
        'Your whole record keeps your documents with it. Your log history is just the entries — '
        + 'small, and quick wherever you run it.',
        [
          { text: 'Whole record', onPress: () => resolve('whole-record') },
          { text: 'Log history only', onPress: () => resolve('log-history') },
          { text: 'Cancel', style: 'cancel', onPress: () => resolve(null) },
        ],
        { cancelable: true, onDismiss: () => resolve(null) },
      );
    });

  /** Advise when documents would have to be collected first. Resolves false only if the user stops. */
  const confirmCollection = async (): Promise<boolean> => {
    const plan = await planDocumentCollection();
    if (plan.toCollect === 0) return true;
    const mb = Math.max(1, Math.round(plan.bytesToCollect / (1024 * 1024)));
    return new Promise((resolve) => {
      Alert.alert(
        'This will take a while here',
        `${plan.toCollect} of your ${plan.total} documents (about ${mb} MB) are not on this phone yet, `
        + 'so they have to be collected first. One of your always-on cadrons already has them and '
        + 'would do this faster.',
        [
          { text: 'Go ahead anyway', onPress: () => resolve(true) },
          { text: 'Stop', style: 'cancel', onPress: () => resolve(false) },
        ],
        { cancelable: true, onDismiss: () => resolve(false) },
      );
    });
  };

  const handleExportBackup = async () => {
    if (isExporting) return;

    const scope = await chooseScope();
    if (!scope) return;
    if (scope === 'whole-record' && !(await confirmCollection())) return;

    setIsExporting(true);

    try {
      // Export data
      const backupData = await track(exportBackup({ scope }));

      // Convert to YAML
      const yamlContent = yaml.dump(backupData, {
        indent: 2,
        lineWidth: -1, // Don't wrap long lines
        noRefs: true, // Don't use anchors/aliases
      });

      // Ask before writing, not after failing: an older Android refuses the Downloads write with a
      // raw EACCES, which told the user a path instead of what to do about it.
      if ((await requestBackupStoragePermission()) === 'denied') {
        Alert.alert(
          'Permission needed',
          'Sereus Health needs permission to save files so your backup lands in Downloads. '
          + 'You can allow it in Settings › Apps › Sereus Health › Permissions.',
        );
        return;
      }

      // Generate filename with timestamp. The EXTENSION follows the contents, never a choice the
      // user made: a whole-record backup carrying documents is an archive; everything else is the
      // readable YAML (`domain/import-export.md`).
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const archived = needsArchive(backupData);
      const stem = scope === 'whole-record' ? 'sereus-health-record' : 'sereus-health-logs';
      const filename = `${stem}-${timestamp}.${archived ? 'zip' : 'yaml'}`;

      // Save to user-accessible Downloads directory (so user always has a local copy)
      const downloadsPath = Platform.OS === 'android'
        ? `${RNFS.DownloadDirectoryPath}/${filename}`
        : `${RNFS.DocumentDirectoryPath}/${filename}`; // iOS: Documents folder (backed up)

      if (archived) {
        await track(writeArchiveFile(backupData, yamlContent, downloadsPath));
      } else {
        await RNFS.writeFile(downloadsPath, yamlContent, 'utf8');
      }
      logger.info('Backup saved to:', downloadsPath);

      // Saving to the device IS the export. Sharing is a separate, optional step:
      // a dismissed share sheet (and on Android, its unreliable post-share result)
      // must never turn a successful save into an "Export Failed" error.
      Alert.alert(
        'Backup Exported',
        Platform.OS === 'android'
          ? `Saved to Downloads:\n${filename}`
          : `Saved to app Documents folder:\n${filename}`,
        [
          { text: 'Done', style: 'cancel' },
          { text: 'Share…', onPress: () => shareBackupFile(downloadsPath, filename) },
        ],
      );
    } catch (err) {
      logger.error('Export backup failed:', err);
      Alert.alert('Export Failed', String(err));
    } finally {
      setIsExporting(false);
    }
  };

  // Optional share — kept separate so cancelling it is never treated as failure.
  const shareBackupFile = async (path: string, filename: string) => {
    try {
      await Share.open({
        title: 'Sereus Health Backup',
        url: Platform.OS === 'android' ? `file://${path}` : path,
        type: filename.endsWith('.zip') ? 'application/zip' : 'text/yaml',
        filename,
        saveToFiles: true,
      });
    } catch (err) {
      // react-native-share rejects on dismissal ("User did not share") and, on
      // Android, sometimes even after a successful share. Neither is an error.
      logger.debug('Share dismissed or unavailable:', err);
    }
  };

  const handleImportBackup = async () => {
    if (isImporting) return;
    setIsImporting(true);

    try {
      // Open file picker
      // @react-native-documents/picker v12 API: pick() returns NonEmptyArray<DocumentPickerResponse>
      // Filter for text files (YAML) to make it easier to find backups
      const result = await pick({
        type: [types.plainText, 'text/yaml', 'application/x-yaml', types.zip, types.allFiles],
        mode: 'import', // Import mode (default) - file is copied to app cache
      });

      // Result is always a non-empty array
      const file = result[0];
      if (!file || !file.uri) {
        throw new Error('File path not available');
      }

      // A whole-record backup is a zip holding the canonical file plus the documents; everything
      // else is the canonical file on its own. The container is detected from the file, not
      // declared by the user (`domain/import-export.md`), so this branches on the name only as a
      // first guess and lets the core refuse anything that is not what it looks like.
      let fileContent: string;
      let archive: OpenedArchiveFile = null;
      if (looksLikeArchive(file.name ?? file.uri)) {
        // The picker reports the size; `RNFS.stat` cannot read a content:// URI.
        const size = file.size ?? 0;
        if (!size) throw new Error('This file is empty, or its size could not be read.');
        archive = await openArchiveFile(file.uri, Number(size));
        fileContent = archive.archive.manifest;
      } else {
        // In 'import' mode the file is already copied to app cache, so uri points at it.
        fileContent = await RNFS.readFile(file.uri, 'utf8');
      }

      // Parse YAML
      let backupData: BackupData;
      try {
        backupData = yaml.load(fileContent) as BackupData;
      } catch {
        Alert.alert('Import Failed', 'Invalid backup file format');
        setIsImporting(false);
        return;
      }

      // Get import preview (dry run)
      const preview = await track(importBackup(backupData, { mode: 'merge', dryRun: true }));

      // Show preview and ask for confirmation
      showImportPreview(preview, backupData, archive);
    } catch (err: unknown) {
      // Check if user cancelled using the package's error handling utilities
      if (isErrorWithCode(err) && err.code === errorCodes.OPERATION_CANCELED) {
        // User cancelled - silently return
        logger.debug('User cancelled file picker');
        return;
      }
      
      logger.error('Import backup failed:', err);
      const errorMessage = err instanceof Error ? err.message : String(err);
      Alert.alert('Import Failed', errorMessage || 'Unknown error');
    } finally {
      setIsImporting(false);
    }
  };

  /**
   * `archive` is threaded through the callbacks rather than held in state.
   *
   * It is set and read within one event-handler chain, so a `useState` value would still be the
   * previous render's when `performImport` ran — the import then silently restored the entries and
   * none of their documents. Passing it explicitly cannot go stale.
   */
  const showImportPreview = (
    preview: ImportPreview,
    backupData: BackupData,
    archive: OpenedArchiveFile,
  ) => {
    const totalAdd = preview.catalogItemsAdd + preview.bundlesAdd + preview.logsAdd;
    const totalUpdate = preview.catalogItemsUpdate + preview.bundlesUpdate + preview.logsUpdate;
    const totalSkip = preview.catalogItemsSkip + preview.bundlesSkip + preview.logsSkip;

    const message = [
      `Add: ${totalAdd}`,
      `Update: ${totalUpdate}`,
      `Skip: ${totalSkip}`,
      preview.warnings.length > 0 ? `\nWarnings: ${preview.warnings.length}` : '',
      preview.errors.length > 0 ? `\nErrors: ${preview.errors.length}` : '',
    ].filter(Boolean).join('\n');

    if (preview.errors.length > 0) {
      Alert.alert('Import Preview', `${message}\n\n${preview.errors.join('\n')}`);
      return;
    }

    Alert.alert(
      'Import Preview',
      message,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Merge', onPress: () => performImport(backupData, 'merge', archive) },
        { text: 'Replace…', style: 'destructive', onPress: () => confirmReplace(backupData, archive) },
      ]
    );
  };

  // Replace = clear all local data first, then import. Double-confirm (destructive).
  const confirmReplace = (backupData: BackupData, archive: OpenedArchiveFile) => {
    Alert.alert(
      'Replace all data?',
      'This clears ALL current data on this device, then imports the backup. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Clear & Import', style: 'destructive', onPress: () => performImport(backupData, 'replace', archive) },
      ]
    );
  };

  const performImport = async (
    backupData: BackupData,
    mode: 'merge' | 'replace',
    archive: OpenedArchiveFile,
  ) => {
    // The confirm dialog dismissed handleImportBackup's spinner; the actual write
    // is the long part, so drive the indicator (and progress) from here.
    setIsImporting(true);
    setImportProgress(null);
    // Yield once so the overlay (with its native-animated spinner) paints BEFORE
    // the first blocking phase — otherwise the JS thread is busy and nothing
    // renders until the log phase finally yields.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    try {
      const result = await track(importBackup(backupData, {
        mode,
        dryRun: false,
        onProgress: (p) => setImportProgress(p),
      }));

      const totalAdd = result.catalogItemsAdd + result.bundlesAdd + result.logsAdd;
      const totalUpdate = result.catalogItemsUpdate + result.bundlesUpdate + result.logsUpdate;

      // Documents last, and only from an archive: their rows reference the entries the import has
      // just made or matched, so they cannot be written before those exist.
      let documents = '';
      if (archive) {
        const restored = await track(
          restoreArchiveDocuments(archive.archive, backupData, archive.read),
        );
        documents = `\nDocuments: ${restored.added} added`
          + (restored.skipped ? `, ${restored.skipped} already here` : '');
        // A document the backup names but the archive does not hold is reported, never swallowed.
        if (restored.errors.length) documents += `\n\n${restored.errors.join('\n')}`;
      }

      Alert.alert(
        'Import Complete',
        `Added: ${totalAdd}\nUpdated: ${totalUpdate}${documents}\n\n${result.warnings.join('\n')}`
      );
    } catch (err) {
      logger.error('Import failed:', err);
      Alert.alert('Import Failed', String(err));
    } finally {
      setIsImporting(false);
      setImportProgress(null);
    }
  };

  const handleClearData = () => {
    Alert.alert(
      t('backupRestore.clearDataTitle'),
      t('backupRestore.clearDataConfirm'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('backupRestore.clearDataAction'),
          style: 'destructive',
          onPress: async () => {
            try {
              // Session-safe clear: empties all data rows but keeps the
              // optimystic strand/session alive, so the database stays live and
              // writable (ready for an immediate import on this same screen) —
              // no relaunch. Navigating away shows the first-run empty state.
              await track(clearAllData());
              Alert.alert(t('backupRestore.clearDataTitle'), t('backupRestore.clearDataDone'));
            } catch (e) {
              logger.error('Clear data failed:', e);
              Alert.alert(t('backupRestore.clearDataTitle'), t('backupRestore.clearDataFailed'));
            }
          },
        },
      ]
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      {/* Header */}
      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <TouchableOpacity onPress={props.onBack} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={theme.textPrimary} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: theme.textPrimary }]}>
          {t('backupRestore.title')}
        </Text>
        <View style={{ width: 24 }} />
      </View>

      <ScrollView style={styles.content} contentContainerStyle={{ padding: spacing[3], gap: spacing[4] }}>
        {/* Status Section */}
        <View style={[styles.section, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
            {t('backupRestore.statusTitle')}
          </Text>
          <View style={{ gap: spacing[1] }}>
            <Text style={[styles.statusText, { color: theme.textSecondary }]}>
              {t('backupRestore.statusLastBackupNever')}
            </Text>
            <Text style={[styles.statusText, { color: theme.textSecondary }]}>
              {t('backupRestore.statusModifiedUnknown')}
            </Text>
          </View>
        </View>

        {/* Why documents are missing, and the one route that does not need another machine.
            Shown here because this screen is both where the symptom is felt -- a whole-record
            backup that carries no documents -- and where the remedy lives. */}
        {schema !== 'ready' ? (
          <View style={[styles.hintBox, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Ionicons name="time-outline" size={16} color={theme.textSecondary} />
            <View style={{ flex: 1, gap: spacing[1] }}>
              <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
                {t('backupRestore.recordBehindTitle')}
              </Text>
              <Text style={[styles.hintText, { color: theme.textSecondary }]}>
                {t('backupRestore.recordBehindBody')}
              </Text>
            </View>
          </View>
        ) : null}

        {/* Location Hint */}
        <View style={[styles.hintBox, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Ionicons name="information-circle-outline" size={16} color={theme.textSecondary} />
          <Text style={[styles.hintText, { color: theme.textSecondary }]}>
            {Platform.OS === 'android'
              ? 'Backups are saved to Downloads. In the file picker, look for "Downloads" in the side menu or use your file manager app.'
              : 'Backups are saved to the app Documents folder, accessible via Files app.'}
          </Text>
        </View>

        {/* Actions Section */}
        <View style={{ gap: spacing[2] }}>
          {/* Export Backup */}
          <TouchableOpacity
            style={[
              styles.primaryButton,
              { backgroundColor: theme.accentPrimary },
              isExporting && { opacity: 0.6 },
            ]}
            onPress={handleExportBackup}
            activeOpacity={0.7}
            disabled={isExporting}
          >
            <Ionicons name="download-outline" size={20} color="#FFFFFF" />
            <Text style={styles.primaryButtonText}>
              {isExporting ? 'Exporting...' : t('backupRestore.export')}
            </Text>
          </TouchableOpacity>

          {/* Import Backup */}
          <TouchableOpacity
            style={[
              styles.secondaryButton,
              { backgroundColor: theme.surface, borderColor: theme.border },
              isImporting && { opacity: 0.6 },
            ]}
            onPress={handleImportBackup}
            activeOpacity={0.7}
            disabled={isImporting}
          >
            <Ionicons name="cloud-upload-outline" size={20} color={theme.textPrimary} />
            <Text style={[styles.secondaryButtonText, { color: theme.textPrimary }]}>
              {isImporting ? 'Importing...' : t('backupRestore.import')}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Danger Zone */}
        <View style={[styles.dangerZone, { borderColor: '#DC2626' }]}>
          <Text style={[styles.dangerZoneTitle, { color: '#DC2626' }]}>
            {t('backupRestore.dangerZone')}
          </Text>
          <TouchableOpacity
            style={[styles.dangerButton, { borderColor: '#DC2626' }]}
            onPress={handleClearData}
            activeOpacity={0.7}
          >
            <Ionicons name="trash-outline" size={20} color="#DC2626" />
            <Text style={[styles.dangerButtonText, { color: '#DC2626' }]}>
              {t('backupRestore.clearData')}
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      {isImporting && (
        <View style={styles.importOverlay}>
          <ActivityIndicator size="large" color="#FFFFFF" />
          <Text style={styles.importOverlayText}>
            {importProgress?.phase === 'entries' && importProgress.total > 0
              ? t('backupRestore.importingCount')
                  .replace('{done}', String(importProgress.done))
                  .replace('{total}', String(importProgress.total))
              : importProgress?.phase === 'catalog'
                ? t('backupRestore.importingCatalog')
                : t('backupRestore.importPreparing')}
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  importOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[3],
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  importOverlayText: {
    ...typography.body,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  header: {
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2],
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backButton: {
    padding: 4,
  },
  headerTitle: {
    ...typography.title,
    flex: 1,
    textAlign: 'center',
  },
  content: {
    flex: 1,
  },
  section: {
    borderWidth: 1,
    borderRadius: 12,
    padding: spacing[3],
    gap: spacing[2],
  },
  sectionTitle: {
    ...typography.body,
    fontWeight: '600',
  },
  statusText: {
    ...typography.small,
  },
  hintBox: {
    flexDirection: 'row',
    gap: spacing[2],
    padding: spacing[2],
    borderRadius: 8,
    borderWidth: 1,
  },
  hintText: {
    ...typography.small,
    flex: 1,
  },
  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing[3],
    borderRadius: 12,
    gap: spacing[2],
  },
  primaryButtonText: {
    ...typography.body,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  secondaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing[3],
    borderRadius: 12,
    borderWidth: 1,
    gap: spacing[2],
  },
  secondaryButtonText: {
    ...typography.body,
    fontWeight: '600',
  },
  dangerZone: {
    marginTop: spacing[4],
    borderWidth: 1,
    borderRadius: 12,
    padding: spacing[3],
    gap: spacing[2],
  },
  dangerZoneTitle: {
    ...typography.body,
    fontWeight: '600',
    textTransform: 'uppercase',
    fontSize: 12,
  },
  dangerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing[2],
    borderRadius: 8,
    borderWidth: 1,
    gap: spacing[2],
  },
  dangerButtonText: {
    ...typography.body,
    fontWeight: '600',
  },
});
