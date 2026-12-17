/**
 * Sereus Connections' membership sections (screens/sereus-connections.md → My Keys, Owner grants,
 * Other cadres, Removed): the cadre's owner keys (backup, import, removal), owner grants (make,
 * withdraw, redeem), joining another cadre with an owner grant and removing the cadre this app left,
 * and what to do after an owner removed this device.  All through the kit's phone node
 * (`cadreService.phoneNode`) and `CadreService`'s join / move / dissolve, after the Sereus RN
 * reference app's owner-keys and join sections.
 *
 * Owner-key exports and owner grants make whoever holds them an owner: never log them, or a passphrase.
 */
import React, { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { Alert, Clipboard, Modal, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import Ionicons from 'react-native-vector-icons/Ionicons';
import {
  FormerPartyNotEmptyError,
  StrandMovePendingError,
  type JoinCadreResult,
} from '@serfab/cadre-rn/phone-node';
import { ownerFingerprint } from '@serfab/cadre-client';
import type { CadreOwnerKey, OwnerGrantStatus } from '@serfab/cadre-core';
import { cadreService, decodeJoinCredential } from '../services/CadreService';
import {
  grantReachText,
  isLockedOwnerKeyText,
  isOwnerGrantText,
  joinFailureText,
  joinProgressText,
  ownerKeyFailureText,
  removalRefusalText,
  usesLeftText,
} from './membershipWords';
import { spacing, typography, useTheme } from '../theme/useTheme';
import { useT } from '../i18n/useT';

const HIT_SLOP = { top: 12, bottom: 12, left: 12, right: 12 };

/** A one-time grant's life when made here (the kit's default is 15 minutes). */
const GRANT_EXPIRY_MS = 24 * 60 * 60 * 1000;

/** A secret shown once, for copying: an owner key's export or an owner grant. */
type Shown = { title: string; warning: string; note?: string | null; value: string };

/** Where joining another cadre is (after the reference app's `JoinFlow`). */
type JoinStep =
  | { step: 'paste' }
  | { step: 'running'; line: string; cancellable: boolean }
  | { step: 'move-incomplete'; waiting: number }
  | { step: 'confirm-discard'; ids: string[] }
  | { step: 'old-kept' }
  | { step: 'old-remains'; error?: string }
  | { step: 'done'; asOwner: boolean };

/** Which form is open. */
type Form =
  | { kind: 'menu' }
  | { kind: 'backup' }
  | { kind: 'import' }
  | { kind: 'grant'; backup: boolean }
  | { kind: 'redeem' };

function useStatus() {
  const store = cadreService.status;
  return useSyncExternalStore(store.subscribe as (onChange: () => void) => () => void, store.get, store.get);
}

/** The removed state, shown in place of the cadre (screens/sereus-connections.md → Removed). */
export function RemovedNotice(props: { onRestarted: () => void }) {
  const theme = useTheme();
  const t = useT();
  const status = useStatus();
  const [busy, setBusy] = useState(false);
  if (status.state !== 'removed') return null;
  const restart = () => {
    setBusy(true);
    cadreService
      .restartAfterRemoval()
      .then(props.onRestarted)
      .catch((err) => Alert.alert(t('sereus.actionFailed'), err instanceof Error ? err.message : String(err)))
      .finally(() => setBusy(false));
  };
  return (
    <View style={[styles.card, styles.column, { backgroundColor: theme.surface, borderColor: theme.error }]}>
      <Text style={[styles.name, { color: theme.textPrimary }]}>{t('removed.title')}</Text>
      <Text style={{ color: theme.textSecondary, ...typography.small }}>{t('removed.body')}</Text>
      <TouchableOpacity
        onPress={restart}
        disabled={busy}
        style={[styles.button, { backgroundColor: theme.accentPrimary, opacity: busy ? 0.5 : 1 }]}
      >
        <Text style={styles.buttonText}>{t(status.formerPartyId ? 'removed.returnHome' : 'removed.startNew')}</Text>
      </TouchableOpacity>
    </View>
  );
}

export default function CadreMembership(props: {
  /** The node runs (owner keys and grants are read from it). */
  running: boolean;
  /** This device can sign for the cadre (an enrolled owner). */
  ownerEnrolled: boolean;
  /** The cadre changed under the screen (a join, a removal): re-read its lists. */
  onCadreChanged: () => void;
}) {
  const theme = useTheme();
  const t = useT();
  const phone = cadreService.phoneNode;
  const { running, ownerEnrolled, onCadreChanged } = props;

  const [keys, setKeys] = useState<CadreOwnerKey[]>([]);
  const [grants, setGrants] = useState<OwnerGrantStatus[]>([]);
  const [form, setForm] = useState<Form | null>(null);
  const [shown, setShown] = useState<Shown | null>(null);
  const [busy, setBusy] = useState(false);
  const [join, setJoin] = useState<JoinStep | null>(null);
  const [joinAbort, setJoinAbort] = useState<AbortController | null>(null);
  // Form fields.
  const [label, setLabel] = useState('');
  const [text, setText] = useState('');
  const [locked, setLocked] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [repeat, setRepeat] = useState('');

  const refresh = useCallback(async () => {
    if (phone.status.state !== 'running') return;
    try {
      const [k, g] = await Promise.all([phone.listOwnerKeys(), phone.listOwnerGrants()]);
      setKeys(k);
      setGrants(g.filter((s) => s.live));
    } catch (err) {
      console.warn('[CadreMembership] reading owner keys failed:', err instanceof Error ? err.message : err);
    }
  }, [phone]);

  useEffect(() => {
    if (running) void refresh();
  }, [running, refresh]);

  // A join an earlier session left unfinished: the old cadre is still on this phone.
  useEffect(() => {
    if (!running || join || phone.options?.formerPartyId === undefined) return;
    cadreService
      .pendingStrandMove()
      .then((move) => setJoin(move ? { step: 'move-incomplete', waiting: move.strandIds.length } : { step: 'old-remains' }))
      .catch(() => setJoin({ step: 'old-remains' }));
    // Only when the node (re)starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  const openForm = (next: Form) => {
    setLabel('');
    setText('');
    setLocked(false);
    setPassphrase('');
    setRepeat('');
    setForm(next);
  };

  /** Run an owner-key action behind the busy flag; its failure is worded and shown. */
  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      Alert.alert(t('sereus.actionFailed'), ownerKeyFailureText(t, err));
    } finally {
      setBusy(false);
      void refresh();
    }
  };

  const passphraseProblem = (): string | null => {
    if (!locked) return null;
    if (!passphrase) return t('owners.passphraseMissing');
    if (passphrase !== repeat) return t('owners.passphraseMismatch');
    return null;
  };

  // -- Owner keys -------------------------------------------------------------------------------

  const backup = () =>
    act(async () => {
      const exported = await phone.exportOwnerKey({
        ...(label.trim() ? { label: label.trim() } : {}),
        ...(locked ? { passphrase } : {}),
      });
      setForm(null);
      setShown({ title: t('owners.backupTitle'), warning: t('owners.backupWarning'), value: exported.exportText });
    });

  const importKey = () =>
    act(async () => {
      const imported = await phone.importOwnerKey(text.trim(), isLockedOwnerKeyText(text) ? passphrase : undefined);
      setForm(null);
      const listed = await phone.listOwnerKeys();
      const owner = listed.some((k) => k.key === imported.publicKey);
      Alert.alert(
        t(imported.wired || owner ? 'owners.imported' : 'owners.importedNotOwner'),
        t(imported.wired ? 'owners.importedBody' : owner ? 'owners.importedNextStart' : 'owners.importedNotOwnerBody', {
          key: ownerFingerprint(imported.publicKey),
        }),
      );
      onCadreChanged();
    });

  const removeKey = (key: CadreOwnerKey) =>
    act(async () => {
      const plan = await phone.planOwnerKeyRemoval(key.key);
      if (plan.refusal) {
        Alert.alert(t('owners.removeTitle'), removalRefusalText(t, plan.refusal));
        return;
      }
      const lines = [
        plan.dependents.peers.length + plan.dependents.owners.length > 0 ? t('owners.removeKeepsDependents') : null,
        plan.grants.length > 0 ? t('owners.removeStopsGrants', { count: plan.grants.length }) : null,
      ].filter(Boolean);
      Alert.alert(
        t('owners.removeTitle'),
        `${t('owners.removeBody', { key: `${key.label ?? t('sereus.keyUnnamed')} (${ownerFingerprint(key.key)})` })}${lines.length ? `\n\n${lines.join('\n')}` : ''}`,
        [
          { text: t('common.cancel'), style: 'cancel' },
          {
            text: t('common.delete'),
            style: 'destructive',
            // The devices and owner keys it vouched for are kept (re-vouched under this device's key).
            onPress: () =>
              void act(async () => {
                await phone.removeOwner(key.key, { revouch: { peers: plan.dependents.peers, owners: plan.dependents.owners } });
                onCadreChanged();
              }),
          },
        ],
      );
    });

  // -- Owner grants -----------------------------------------------------------------------------

  const makeGrant = (backupGrant: boolean) =>
    act(async () => {
      const made = await phone.createOwnerGrant({
        ...(label.trim() ? { label: label.trim() } : {}),
        expiresInMs: backupGrant ? null : GRANT_EXPIRY_MS,
        uses: 1,
      });
      setForm(null);
      setShown({
        title: t(backupGrant ? 'owners.grant.backupTitle' : 'owners.grant.title'),
        warning: t(backupGrant ? 'owners.grant.backupWarning' : 'owners.grant.warning'),
        note: [grantReachText(t, made.reach, backupGrant), t('owners.grant.where')].filter(Boolean).join('\n\n'),
        value: made.encoded,
      });
    });

  const withdraw = (status: OwnerGrantStatus) =>
    Alert.alert(t('owners.grant.withdrawTitle'), t('owners.grant.withdrawBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('owners.grant.withdraw'), style: 'destructive', onPress: () => void act(async () => { await phone.withdrawOwnerGrant(status.grant.key); }) },
    ]);

  const redeem = () =>
    act(async () => {
      const redeemed = await phone.redeemOwnerGrant(text.trim());
      setForm(null);
      Alert.alert(
        t(redeemed.alreadyOwner ? 'owners.grant.alreadyOwner' : 'owners.grant.redeemed'),
        t(redeemed.alreadyOwner ? 'owners.grant.alreadyOwnerBody' : redeemed.wired ? 'owners.grant.redeemedBody' : 'owners.grant.redeemedLaterBody'),
      );
      onCadreChanged();
    });

  // -- Joining another cadre --------------------------------------------------------------------

  /** After admission: finish the move, then remove the cadre this app left, as far as each goes now. */
  const settle = async (joined: JoinCadreResult | null) => {
    const move = joined?.strandMove;
    if (move && move.state !== 'done') {
      const pending = await cadreService.pendingStrandMove().catch(() => undefined);
      setJoin({ step: 'move-incomplete', waiting: pending?.strandIds.length ?? 0 });
      return;
    }
    if (phone.options?.formerPartyId !== undefined) await removeOldCadre();
    else setJoin({ step: 'done', asOwner: phone.ownerPublicKey() !== null });
  };

  const removeOldCadre = async (discard?: string[]) => {
    setJoin({ step: 'running', line: t('join.removingOld'), cancellable: false });
    try {
      await cadreService.dissolveFormerParty(discard);
      setJoin({ step: 'done', asOwner: phone.ownerPublicKey() !== null });
    } catch (err) {
      if (err instanceof StrandMovePendingError) setJoin({ step: 'move-incomplete', waiting: err.pending.strandIds.length });
      // Other machines may hold the old cadre's data, so it is never discarded from here.
      else if (err instanceof FormerPartyNotEmptyError) {
        setJoin(err.otherMachines.length > 0 ? { step: 'old-kept' } : { step: 'confirm-discard', ids: [...err.strandIds, ...err.pendingJoinIds] });
      } else setJoin({ step: 'old-remains', error: err instanceof Error ? err.message : String(err) });
    } finally {
      onCadreChanged();
    }
  };

  const startJoin = async () => {
    let credential;
    try {
      credential = decodeJoinCredential(text);
    } catch (err) {
      Alert.alert(t('join.failedTitle'), err instanceof Error ? err.message : String(err));
      return;
    }
    const asOwner = isOwnerGrantText(text);
    const controller = new AbortController();
    setJoinAbort(controller);
    setJoin({ step: 'running', line: t(asOwner ? 'join.progress.joiningAsOwner' : 'join.progress.joining'), cancellable: true });
    let joined: JoinCadreResult;
    try {
      joined = await cadreService.joinCadre(credential, {
        signal: controller.signal,
        onProgress: (p) => setJoin({ step: 'running', line: joinProgressText(t, p, asOwner), cancellable: p.state === 'redeeming' || p.state === 'waiting' }),
      });
    } catch (err) {
      setJoin(null);
      onCadreChanged();
      Alert.alert(
        t(controller.signal.aborted ? 'join.cancelledTitle' : 'join.failedTitle'),
        controller.signal.aborted ? t('join.cancelledBody') : joinFailureText(t, err),
      );
      return;
    } finally {
      setJoinAbort(null);
    }
    onCadreChanged();
    await settle(joined);
  };

  const retryMove = async () => {
    setJoin({ step: 'running', line: t('join.progress.moving'), cancellable: false });
    try {
      await cadreService.finishStrandMove();
      await settle(null);
    } catch (err) {
      const pending = await cadreService.pendingStrandMove().catch(() => undefined);
      setJoin({ step: 'move-incomplete', waiting: pending?.strandIds.length ?? 0 });
      Alert.alert(t('sereus.actionFailed'), err instanceof Error ? err.message : String(err));
    } finally {
      onCadreChanged();
    }
  };

  // -- Render -----------------------------------------------------------------------------------

  const header = (title: string, onAdd?: () => void, addLabel?: string) => (
    <View style={styles.sectionHeader}>
      <Text style={{ color: theme.textSecondary, ...typography.small, fontWeight: '700', flex: 1 }}>{title}</Text>
      {onAdd ? (
        <TouchableOpacity onPress={onAdd} hitSlop={HIT_SLOP} accessibilityLabel={addLabel} disabled={!ownerEnrolled} style={{ opacity: ownerEnrolled ? 1 : 0.4 }}>
          <Ionicons name="add-circle-outline" size={22} color={theme.accentPrimary} />
        </TouchableOpacity>
      ) : null}
    </View>
  );

  const button = (title: string, onPress: () => void, kind: 'primary' | 'plain' | 'danger' = 'primary', disabled = false) => (
    <TouchableOpacity
      key={title}
      onPress={onPress}
      disabled={disabled || busy}
      style={[
        styles.button,
        { backgroundColor: kind === 'primary' ? theme.accentPrimary : kind === 'danger' ? theme.error : theme.border, opacity: disabled || busy ? 0.4 : 1 },
      ]}
    >
      <Text style={[styles.buttonText, kind === 'plain' && { color: theme.textPrimary }]}>{title}</Text>
    </TouchableOpacity>
  );

  const input = (value: string, onChange: (v: string) => void, placeholder: string, opts: { secure?: boolean; multiline?: boolean } = {}) => (
    <TextInput
      value={value}
      onChangeText={onChange}
      placeholder={placeholder}
      placeholderTextColor={theme.textSecondary}
      autoCapitalize="none"
      autoCorrect={false}
      secureTextEntry={opts.secure}
      multiline={opts.multiline}
      style={[styles.input, opts.multiline && styles.multiline, { color: theme.textPrimary, borderColor: theme.border, backgroundColor: theme.background }]}
    />
  );

  const passphraseFields = () => (
    <>
      <View style={styles.row}>
        <Text style={{ color: theme.textPrimary, ...typography.small, flex: 1 }}>{t('owners.lockWithPassphrase')}</Text>
        <Switch value={locked} onValueChange={setLocked} />
      </View>
      {locked ? input(passphrase, setPassphrase, t('owners.passphrase'), { secure: true }) : null}
      {locked ? input(repeat, setRepeat, t('owners.passphraseRepeat'), { secure: true }) : null}
    </>
  );

  const renderForm = () => {
    if (!form) return null;
    let title = '';
    let body: React.ReactNode = null;
    let actions: React.ReactNode[] = [];
    switch (form.kind) {
      case 'menu':
        title = t('owners.menuTitle');
        body = (
          <View style={{ gap: spacing[1] }}>
            {([
              ['owners.makeGrant', () => openForm({ kind: 'grant', backup: false })],
              ['owners.makeBackupGrant', () => openForm({ kind: 'grant', backup: true })],
              ['owners.importKey', () => openForm({ kind: 'import' })],
              ['owners.redeemGrant', () => openForm({ kind: 'redeem' })],
            ] as Array<[string, () => void]>).map(([key, onPress]) => (
              <TouchableOpacity key={key} onPress={onPress} style={styles.linkRow} hitSlop={HIT_SLOP}>
                <Text style={{ color: theme.accentPrimary, ...typography.body }}>{t(key)}</Text>
              </TouchableOpacity>
            ))}
          </View>
        );
        actions = [button(t('sereus.close'), () => setForm(null), 'plain')];
        break;
      case 'backup': {
        title = t('owners.backupTitle');
        const problem = passphraseProblem();
        body = (
          <>
            <Text style={{ color: theme.textSecondary, ...typography.small }}>{t('owners.backupIntro')}</Text>
            {input(label, setLabel, t('owners.labelPlaceholder'))}
            {passphraseFields()}
            {problem ? <Text style={{ color: theme.error, ...typography.small }}>{problem}</Text> : null}
          </>
        );
        actions = [button(t('owners.backupShow'), () => void backup(), 'primary', problem !== null), button(t('common.cancel'), () => setForm(null), 'plain')];
        break;
      }
      case 'import':
        title = t('owners.importKey');
        body = (
          <>
            <Text style={{ color: theme.textSecondary, ...typography.small }}>{t('owners.importIntro')}</Text>
            {input(text, setText, t('owners.importPlaceholder'), { multiline: true })}
            {isLockedOwnerKeyText(text) ? input(passphrase, setPassphrase, t('owners.passphrase'), { secure: true }) : null}
          </>
        );
        actions = [button(t('owners.import'), () => void importKey(), 'primary', !text.trim()), button(t('common.cancel'), () => setForm(null), 'plain')];
        break;
      case 'grant':
        title = t(form.backup ? 'owners.makeBackupGrant' : 'owners.makeGrant');
        body = (
          <>
            <Text style={{ color: theme.textSecondary, ...typography.small }}>{t(form.backup ? 'owners.grant.backupIntro' : 'owners.grant.intro')}</Text>
            {input(label, setLabel, t('owners.grant.labelPlaceholder'))}
          </>
        );
        actions = [button(t('owners.grant.make'), () => void makeGrant(form.backup)), button(t('common.cancel'), () => setForm(null), 'plain')];
        break;
      case 'redeem':
        title = t('owners.redeemGrant');
        body = (
          <>
            <Text style={{ color: theme.textSecondary, ...typography.small }}>{t('owners.grant.redeemIntro')}</Text>
            {input(text, setText, t('owners.grant.placeholder'), { multiline: true })}
          </>
        );
        actions = [button(t('owners.grant.redeem'), () => void redeem(), 'primary', !isOwnerGrantText(text)), button(t('common.cancel'), () => setForm(null), 'plain')];
        break;
    }
    return (
      <Overlay>
        <Text style={[styles.modalTitle, { color: theme.textPrimary }]}>{title}</Text>
        {body}
        <View style={styles.actions}>{actions}</View>
      </Overlay>
    );
  };

  const renderJoin = () => {
    if (!join) return null;
    let line = '';
    let actions: React.ReactNode[] = [];
    switch (join.step) {
      case 'paste':
        return (
          <Overlay>
            <Text style={[styles.modalTitle, { color: theme.textPrimary }]}>{t('join.title')}</Text>
            <Text style={{ color: theme.textSecondary, ...typography.small }}>{t('join.intro')}</Text>
            {input(text, setText, t('join.placeholder'), { multiline: true })}
            <View style={styles.actions}>
              {button(t('join.join'), () => void startJoin(), 'primary', !text.trim())}
              {button(t('common.cancel'), () => setJoin(null), 'plain')}
            </View>
          </Overlay>
        );
      case 'running':
        line = join.line;
        actions = join.cancellable && joinAbort ? [button(t('common.cancel'), () => joinAbort.abort(), 'plain')] : [];
        break;
      case 'move-incomplete':
        line = t('join.moveIncomplete', { count: join.waiting });
        actions = [button(t('join.retryMove'), () => void retryMove()), button(t('join.later'), () => setJoin(null), 'plain')];
        break;
      case 'confirm-discard':
        line = t('join.confirmDiscard', { count: join.ids.length });
        actions = [button(t('common.delete'), () => void removeOldCadre(join.ids), 'danger'), button(t('join.keepOld'), () => setJoin(null), 'plain')];
        break;
      case 'old-kept':
        line = t('join.oldKept');
        actions = [button(t('sereus.close'), () => setJoin(null), 'plain')];
        break;
      case 'old-remains':
        line = join.error ? `${t('join.oldRemains')}\n\n${t('join.oldRemainsError', { error: join.error })}` : t('join.oldRemains');
        actions = [button(t('join.removeOld'), () => void removeOldCadre()), button(t('join.later'), () => setJoin(null), 'plain')];
        break;
      case 'done':
        line = t(join.asOwner ? 'join.doneOwner' : 'join.doneMember');
        actions = [button(t('sereus.close'), () => setJoin(null), 'plain')];
        break;
    }
    return (
      <Overlay>
        <Text style={[styles.modalTitle, { color: theme.textPrimary }]}>{t('join.title')}</Text>
        <Text style={{ color: theme.textPrimary, ...typography.body }}>{line}</Text>
        {actions.length ? <View style={styles.actions}>{actions}</View> : null}
      </Overlay>
    );
  };

  return (
    <>
      {/* My Keys: the cadre's owner keys */}
      {header(`${t('sereus.myKeys')} (${keys.length})`, () => setForm({ kind: 'menu' }), t('owners.menuTitle'))}
      {keys.length === 0 ? (
        <View style={[styles.empty, { borderColor: theme.border }]}>
          <Text style={{ color: theme.textSecondary, textAlign: 'center' }}>{t('sereus.noKeys')}</Text>
        </View>
      ) : (
        keys.map((key) => (
          <View key={key.key} style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Ionicons name="key-outline" size={20} color={theme.textPrimary} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.name, { color: theme.textPrimary }]}>{key.label ?? t('sereus.keyUnnamed')}</Text>
              <TouchableOpacity onPress={() => { Clipboard.setString(key.key); Alert.alert(t('sereus.copied')); }} hitSlop={HIT_SLOP} accessibilityLabel={t('sereus.copyKey')}>
                <Text style={{ color: theme.textSecondary, ...typography.small }}>
                  {[key.heldHere ? t('sereus.keyHeldHere') : t('sereus.keyElsewhere'), key.trusted ? null : t('sereus.notVerified'), ownerFingerprint(key.key)]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </TouchableOpacity>
            </View>
            {key.heldHere ? (
              <TouchableOpacity onPress={() => openForm({ kind: 'backup' })} hitSlop={HIT_SLOP} accessibilityLabel={t('owners.backupTitle')}>
                <Ionicons name="download-outline" size={20} color={theme.accentPrimary} />
              </TouchableOpacity>
            ) : (
              <TouchableOpacity onPress={() => void removeKey(key)} hitSlop={HIT_SLOP} accessibilityLabel={t('owners.removeTitle')}>
                <Ionicons name="trash-outline" size={20} color={theme.error} />
              </TouchableOpacity>
            )}
          </View>
        ))
      )}

      {/* Owner grants still usable */}
      {grants.length > 0 ? header(`${t('owners.grant.section')} (${grants.length})`) : null}
      {grants.map((status) => (
        <View key={status.grant.key} style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Ionicons name="ticket-outline" size={20} color={theme.textPrimary} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.name, { color: theme.textPrimary }]}>
              {status.grant.label ?? t(status.grant.expiresAt === null ? 'owners.grant.unnamedBackup' : 'owners.grant.unnamed')}
            </Text>
            <Text style={{ color: theme.textSecondary, ...typography.small }}>
              {[
                status.grant.expiresAt === null ? t('owners.grant.noExpiry') : t('owners.grant.expires', { time: new Date(status.grant.expiresAt).toLocaleString() }),
                usesLeftText(t, status.grant.totalUses, status.usesRecorded),
              ].join(' · ')}
            </Text>
          </View>
          <TouchableOpacity onPress={() => withdraw(status)} hitSlop={HIT_SLOP} accessibilityLabel={t('owners.grant.withdraw')}>
            <Ionicons name="close-circle-outline" size={20} color={theme.error} />
          </TouchableOpacity>
        </View>
      ))}

      {/* Other cadres: join another app's or the person's main cadre */}
      {header(t('join.section'))}
      <TouchableOpacity
        onPress={() => { setText(''); setJoin({ step: 'paste' }); }}
        style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}
      >
        <Ionicons name="git-merge-outline" size={20} color={theme.textPrimary} />
        <View style={{ flex: 1 }}>
          <Text style={[styles.name, { color: theme.textPrimary }]}>{t('join.title')}</Text>
          <Text style={{ color: theme.textSecondary, ...typography.small }}>{t('join.rowNote')}</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={theme.textSecondary} />
      </TouchableOpacity>

      {renderForm()}
      {renderJoin()}

      {/* A secret shown once: an owner key's export or an owner grant */}
      {shown ? (
        <Overlay>
          <Text style={[styles.modalTitle, { color: theme.textPrimary }]}>{shown.title}</Text>
          <Text style={{ color: theme.error, ...typography.small }}>{shown.warning}</Text>
          {shown.note ? <Text style={{ color: theme.textSecondary, ...typography.small }}>{shown.note}</Text> : null}
          <ScrollView style={[styles.secretBox, { borderColor: theme.border, backgroundColor: theme.background }]} nestedScrollEnabled>
            <Text selectable style={[styles.mono, { color: theme.textPrimary }]}>{shown.value}</Text>
          </ScrollView>
          <View style={styles.actions}>
            {button(t('sereus.copy'), () => { Clipboard.setString(shown.value); Alert.alert(t('sereus.copied')); })}
            {button(t('sereus.close'), () => { setShown(null); void refresh(); }, 'plain')}
          </View>
        </Overlay>
      ) : null}
    </>
  );
}

/**
 * A centred modal card over the whole screen.  A native `Modal`, because these sections render inside
 * the screen's scroll view, where an absolutely positioned overlay would sit in the scrolled content.
 */
function Overlay(props: { children: React.ReactNode }) {
  const theme = useTheme();
  return (
    <Modal transparent animationType="fade" statusBarTranslucent>
      <View style={styles.overlay}>
        <View style={[styles.modal, { backgroundColor: theme.surface, borderColor: theme.border }]}>{props.children}</View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sectionHeader: { marginTop: spacing[3], marginBottom: spacing[2], flexDirection: 'row', alignItems: 'center' },
  card: { borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 8, flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  column: { flexDirection: 'column', alignItems: 'stretch' },
  empty: { borderWidth: 1, borderRadius: 12, borderStyle: 'dashed', padding: spacing[3], marginBottom: 8 },
  name: { ...typography.body, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  linkRow: { paddingVertical: spacing[1] },
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing[3],
  },
  modal: { width: '100%', maxWidth: 480, borderWidth: 1, borderRadius: 12, padding: spacing[3], gap: spacing[2] },
  modalTitle: { ...typography.title, fontWeight: '700' },
  actions: { flexDirection: 'row', gap: spacing[2], marginTop: spacing[1] },
  button: { flex: 1, paddingVertical: spacing[2], borderRadius: 8, alignItems: 'center' },
  buttonText: { ...typography.body, color: '#fff', fontWeight: '600' },
  input: { borderWidth: 1, borderRadius: 8, padding: spacing[2], ...typography.small },
  multiline: { minHeight: 64, maxHeight: 140, textAlignVertical: 'top', fontFamily: 'monospace' },
  secretBox: { maxHeight: 160, borderWidth: 1, borderRadius: 8, padding: spacing[2] },
  mono: { ...typography.small, fontFamily: 'monospace' },
});
