/**
 * Sereus Connections (design/specs/mobile/screens/sereus-connections.md): this device's cadre on
 * `@serfab/cadre-client` — its cadrons with presence, adding one by code or address, a seed for a
 * node not created yet, removal, the owner keys and the owner key backup, relays and reachability,
 * and the health strand's guest invitation.
 *
 * Every client call returns a result rather than throwing; errors are worded here by `kind` (and
 * `reason`) from health's catalog.  Never log a node code or an invitation: they carry secrets.
 */
import React, { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import SyncSummary from '../components/SyncSummary';
import {
  ActivityIndicator,
  Alert,
  Clipboard,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Ionicons from 'react-native-vector-icons/Ionicons';
import {
  cadreStore,
  cadronPresence,
  isNodeCode,
  ownerFingerprint,
  reachabilityStore,
  shortPeerId,
  suggestedName,
  type CadreError,
  type CadreMachine,
  type CadronPresence,
  type CadronPreferences,
  type NodeCodePreview,
  type Readable,
} from '@serfab/cadre-client';
import type { CadreOwnerKey } from '@serfab/cadre-core';
import { cadreClient } from '../cadre/client';
import { nodeCodes } from '../cadre/nodeCodes';
import { NodeCodeScanner } from '../cadre/NodeCodeScanner';
import { cadreService } from '../services/CadreService';
import { spacing, typography, useTheme } from '../theme/useTheme';
import { useT } from '../i18n/useT';

/**
 * When the claim progress line adds that some addresses aren't answering: a dead
 * address costs up to ~21.5 s before the next is tried.
 */
const CLAIM_SLOW_HINT_MS = 20_000;

/** A generated secret (node seed / guest invitation / owner key) to show for copy + transport. */
type SecretResult = { title: string; body: string; value: string };

/** A node code under review: its text (kept only until the claim) and what it says. */
type PendingClaim = { code: string; preview: NodeCodePreview };

/** Bind a cadre-client store (`useSyncExternalStore` over its `subscribe` and `get`). */
function useStore<T>(store: Readable<T>): T {
  return useSyncExternalStore(store.subscribe as (onChange: () => void) => () => void, store.get, store.get);
}

/** The cadron preferences (names), kept fresh. */
function usePreferences(): CadronPreferences | null {
  const [prefs, setPrefs] = useState<CadronPreferences | null>(null);
  useEffect(() => {
    const read = () => { void cadreClient.invitations.preferences().then(setPrefs); };
    read();
    return cadreClient.changes.invitations(read);
  }, []);
  return prefs;
}

/** Shorten a long id or key for a row: first and last characters. */
function abbreviate(value: string | null | undefined): string {
  if (!value) return '—';
  return value.length <= 16 ? value : `${value.slice(0, 6)}…${value.slice(-4)}`;
}

export default function SereusConnections(props: { onBack: () => void }) {
  const theme = useTheme();
  const t = useT();

  // One store per screen; each reads while subscribed and re-reads on the client's change events.
  const cadre = useMemo(() => cadreStore(cadreClient), []);
  const reach = useMemo(() => reachabilityStore(cadreClient), []);
  const load = useStore(cadre);
  const reachLoad = useStore(reach);
  const prefs = usePreferences();
  const pendingCode = useStore(nodeCodes.pending);

  const [ownerKeys, setOwnerKeys] = useState<CadreOwnerKey[]>([]);
  const [startError, setStartError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [busyText, setBusyText] = useState<string | null>(null);
  const [secret, setSecret] = useState<SecretResult | null>(null);
  const [nodeModal, setNodeModal] = useState(false);
  const [relayModal, setRelayModal] = useState(false);
  const [addr, setAddr] = useState('');
  const [relayAddr, setRelayAddr] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  // A node code awaiting the user's approval (nothing is claimed before it).
  const [pendingClaim, setPendingClaim] = useState<PendingClaim | null>(null);
  const [claiming, setClaiming] = useState(false);

  // The node starts with the app's database; this screen may open first (a node-code link).
  useEffect(() => {
    let alive = true;
    cadreService
      .ensureStarted()
      .then(() => { if (alive) cadre.reload(); })
      .catch((err) => { if (alive) setStartError(err instanceof Error ? err.message : String(err)); });
    return () => { alive = false; };
  }, [cadre]);

  // The owner keys (the kit's `listOwnerKeys`), read with the machine list.
  const status = load.state === 'ready' ? load.value : null;
  useEffect(() => {
    if (!status?.running) return;
    let alive = true;
    cadreService.phoneNode
      .listOwnerKeys()
      .then((keys) => { if (alive) setOwnerKeys(keys); })
      .catch((err) => console.warn('[SereusConnections] owner keys:', err instanceof Error ? err.message : err));
    return () => { alive = false; };
  }, [status]);

  // -----------------------------------------------------------------------
  // Wording
  // -----------------------------------------------------------------------

  /** A client error in health's words: by kind and reason, else the client's English message. */
  const errorText = useCallback(
    (error: CadreError): string => {
      switch (error.kind) {
        case 'invalid-node-code':
          switch (error.reason) {
            case 'newer-version': return t('sereus.codeNewerVersion');
            case 'damaged': return t('sereus.codeDamaged');
            case 'this-device': return t('sereus.codeThisDevice');
            case 'already-a-cadron': return t('sereus.codeAlreadyCadron');
            default: return t('sereus.codeNotNodeCode');
          }
        case 'node-unreachable':
          return error.reason === 'home-network' ? t('sereus.claimUnreachableHome') : t('sereus.claimUnreachableAnywhere');
        case 'claim-refused':
          switch (error.reason) {
            case 'already-claimed': return t('sereus.claimAlreadyClaimed');
            case 'claim-proof-invalid': return t('sereus.claimProofInvalid');
            case 'claim-rate-limited': return t('sereus.claimRateLimited');
            case 'claim-not-persisted': return t('sereus.claimNotPersisted');
            default: return t('sereus.claimRefused');
          }
        case 'claim-failed':
          return error.reason === 'busy' ? t('sereus.claimBusy') : t('sereus.claimFailed');
        case 'removal-refused':
          return error.reason === 'self' ? t('sereus.removeRefused.self') : t('sereus.removeRefused.not-an-owner');
        case 'invalid-address':
          return t('sereus.addressInvalid');
        case 'unavailable':
          return error.reason === 'owner-not-ready' ? t('sereus.ownerNotReady') : t('sereus.cadreUnavailable');
        case 'not-supported':
          return t('sereus.notOwnerHere');
        case 'unreachable':
          return t('sereus.unreachable');
        default:
          return error.message;
      }
    },
    [t],
  );

  const presenceText = (presence: CadronPresence) => t(`sereus.presence.${presence}`);

  // -----------------------------------------------------------------------
  // Handlers
  // -----------------------------------------------------------------------

  /** Run an action behind the busy overlay; a throw (not a result) is shown as it is. */
  const runAction = useCallback(
    async (fn: () => Promise<void>, text?: string) => {
      setBusy(true);
      setBusyText(text ?? null);
      try {
        await fn();
      } catch (err) {
        Alert.alert(t('sereus.actionFailed'), err instanceof Error ? err.message : String(err));
      } finally {
        setBusy(false);
        setBusyText(null);
      }
    },
    [t],
  );

  /** Copy a full value (party id, key, peer id): the row shows it shortened. */
  const copy = (value: string | null | undefined) => {
    if (!value) return;
    Clipboard.setString(value);
    Alert.alert(t('sereus.copied'));
  };

  /** Read a code (scanned, pasted or linked) and show what it says for approval. */
  const reviewCode = useCallback(
    async (code: string) => {
      setNodeModal(false);
      setScannerOpen(false);
      const preview = await cadreClient.cadre.inspectNodeCode(code);
      if (!preview.ok) {
        Alert.alert(t('sereus.codeInvalidTitle'), errorText(preview.error));
        return;
      }
      setPendingClaim({ code, preview: preview.value });
    },
    [t, errorText],
  );

  const runClaim = useCallback(
    async ({ code, preview }: PendingClaim) => {
      setClaiming(true);
      setBusy(true);
      setBusyText(t('sereus.claiming'));
      const slowTimer = setTimeout(() => setBusyText(t('sereus.claimingSlow')), CLAIM_SLOW_HINT_MS);
      try {
        const claimed = await cadreClient.cadre.claimNode(code);
        if (claimed.ok) {
          setAddr('');
          // Named after its host straight away (ADOPTING.md), when it has one.
          const host = suggestedName({ addresses: preview.addresses });
          if (host) {
            const current = await cadreClient.invitations.preferences();
            await cadreClient.invitations.setPreferences({ names: { ...current.names, [preview.peerId]: host } });
          }
          cadre.reload();
          Alert.alert(t('sereus.claimedTitle'), t('sereus.claimedBody', { node: host ?? shortPeerId(preview.peerId) }));
          return;
        }
        console.warn(`[SereusConnections] claim of ${preview.peerId} failed (${claimed.error.kind}${claimed.error.reason ? `/${claimed.error.reason}` : ''})`);
        Alert.alert(
          t('sereus.claimFailedTitle'),
          errorText(claimed.error),
          claimed.error.retryable
            ? [
                { text: t('sereus.close'), style: 'cancel' },
                { text: t('sereus.tryAgain'), onPress: () => void runClaim({ code, preview }) },
              ]
            : [{ text: t('sereus.close') }],
        );
      } finally {
        clearTimeout(slowTimer);
        setClaiming(false);
        setBusy(false);
        setBusyText(null);
      }
    },
    [t, errorText, cadre],
  );

  const handleApproveClaim = () => {
    const claim = pendingClaim;
    setPendingClaim(null);
    if (claim) void runClaim(claim);
  };

  // A code opened from outside the app waits in the inbox until this screen can prompt.  The newest
  // code wins: one arriving while a prompt is open replaces that prompt; one arriving during a claim
  // waits until the claim has finished.
  useEffect(() => {
    if (!pendingCode || claiming || load.state === 'loading') return;
    const code = nodeCodes.take();
    if (code) void reviewCode(code);
  }, [pendingCode, claiming, load.state, reviewCode]);

  // Add a node by its address: authorize it and hand over its seed (or show the seed to deliver).
  const handleConnect = () => {
    void runAction(async () => {
      const res = await cadreClient.cadre.connectNode(addr.trim());
      if (!res.ok) {
        Alert.alert(t('sereus.actionFailed'), errorText(res.error));
        return;
      }
      setNodeModal(false);
      setAddr('');
      cadre.reload();
      const node = shortPeerId(res.value.peerId);
      if (res.value.delivered) {
        Alert.alert(t('sereus.connected'), t('sereus.connectedBody', { node }));
      } else {
        // The node IS authorized at this point; it just didn't take the seed over the network.
        setSecret({
          title: t('sereus.seedTitle'),
          body: t('sereus.seedManualBody', { node, reason: res.value.reason ?? t('sereus.seedReasonUnknown') }),
          value: res.value.seed ?? '',
        });
      }
    });
  };

  // This device's owner PUBLIC key, for a node started with --pin-owner-key.
  const handleShowOwnerKey = () => {
    const key = cadreService.getOwnerPublicKey();
    if (!key) {
      Alert.alert(t('sereus.actionFailed'), t('sereus.ownerKeyUnavailable'));
      return;
    }
    setNodeModal(false);
    setSecret({ title: t('sereus.ownerKeyTitle'), body: t('sereus.ownerKeyBody'), value: key });
  };

  // A seed for a node not created yet (a provider-hosted node made from it); authorizes nothing.
  const handleDroneSeed = () => {
    void runAction(async () => {
      const seed = await cadreClient.cadre.createSeed();
      if (!seed.ok) {
        Alert.alert(t('sereus.actionFailed'), errorText(seed.error));
        return;
      }
      setNodeModal(false);
      setSecret({ title: t('sereus.seedTitle'), body: t('sereus.seedBody'), value: seed.value });
    });
  };

  // The owner key's private half, for an offline backup: behind a confirmation, never logged.
  const handleBackupOwnerKey = () => {
    Alert.alert(t('sereus.backupOwnerKeyTitle'), t('sereus.backupOwnerKeyConfirm'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('sereus.backupOwnerKeyReveal'),
        style: 'destructive',
        onPress: () => {
          void runAction(async () => {
            const key = await cadreClient.cadre.exportOwnerKey();
            if (!key.ok) {
              Alert.alert(t('sereus.actionFailed'), errorText(key.error));
              return;
            }
            setSecret({ title: t('sereus.backupOwnerKeyTitle'), body: t('sereus.backupOwnerKeyBody'), value: key.value });
          });
        },
      },
    ]);
  };

  // A guest invitation to the health strand.  Somebody must be able to answer it: checked first.
  const handleAddGuest = () => {
    void runAction(async () => {
      const who = await cadreClient.invitable();
      if (!who.ok) {
        Alert.alert(t('sereus.actionFailed'), errorText(who.error));
        return;
      }
      const invite = await cadreService.createGuestInvitation();
      setSecret({ title: t('sereus.inviteTitle'), body: t('sereus.inviteBody'), value: invite.token });
    });
  };

  // Remove a cadron: confirm with what the removal will do, then the complete removal.
  const handleRemoveNode = (machine: CadreMachine, label: string) => {
    void runAction(async () => {
      const plan = await cadreClient.cadre.planRemoval(machine.peerId);
      if (!plan.ok) {
        Alert.alert(t('sereus.actionFailed'), errorText(plan.error));
        return;
      }
      if (plan.value.refusal) {
        Alert.alert(t('sereus.removeRefusedTitle'), t(`sereus.removeRefused.${plan.value.refusal}`));
        return;
      }
      const also = [
        plan.value.invitations > 0 ? t('sereus.removeAlsoInvitations', { count: String(plan.value.invitations) }) : null,
        plan.value.closedStrands.length > 0 ? t('sereus.removeAlsoStrands') : null,
      ].filter(Boolean).join('\n');
      Alert.alert(
        t('sereus.removeCadreTitle'),
        `${t('sereus.removeCadreBody', { node: label })}${also ? `\n\n${also}` : ''}`,
        [
          { text: t('common.cancel'), style: 'cancel' },
          {
            text: t('common.delete'),
            style: 'destructive',
            onPress: () => {
              void runAction(async () => {
                const done = await cadreClient.cadre.removeMachine(machine.peerId);
                if (!done.ok) {
                  Alert.alert(done.error.kind === 'removal-refused' ? t('sereus.removeRefusedTitle') : t('sereus.actionFailed'), errorText(done.error));
                  return;
                }
                cadre.reload();
                const pending = done.value.closedStrands.some((s) => s.outcome !== 'rotated');
                Alert.alert(
                  t('sereus.removedTitle'),
                  `${t('sereus.removedBody', { node: label })}${pending ? `\n\n${t('sereus.removedKeyPending')}` : ''}`,
                );
              });
            },
          },
        ],
      );
    });
  };

  // Relays: where this phone reserves an address others can reach it at.  Applying them rebuilds
  // the node, so `set` returns at once; reachability shows the reservation (or the failure).
  const setRelays = (relays: string[]) => {
    void runAction(async () => {
      const res = await cadreClient.relays.set(relays);
      if (!res.ok) {
        Alert.alert(t('sereus.actionFailed'), errorText(res.error));
        return;
      }
      setRelayModal(false);
      setRelayAddr('');
      reach.reload();
    });
  };

  // -----------------------------------------------------------------------
  // Renderers
  // -----------------------------------------------------------------------

  const presenceColor = (presence: CadronPresence) =>
    presence === 'connected' ? theme.accentOutcome : presence === 'recent' ? theme.accentPrimary : theme.textSecondary;

  /** The row title: this device, the person's name for it, its host, or its short id. */
  const machineLabel = (m: CadreMachine) =>
    m.thisDevice ? t('sereus.thisDevice') : m.name || prefs?.names[m.peerId] || suggestedName(m) || shortPeerId(m.peerId);

  const renderMachine = (m: CadreMachine) => {
    const presence = m.thisDevice ? 'connected' : cadronPresence(m);
    const label = machineLabel(m);
    const host = suggestedName(m);
    const detail = m.thisDevice
      ? null
      : [m.trusted === false ? t('sereus.notVerified') : presenceText(presence), m.alwaysOn ? t('sereus.alwaysOn') : null]
          .filter(Boolean)
          .join(' · ');
    return (
      <View key={m.peerId} style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <Ionicons name={m.alwaysOn ? 'server-outline' : 'phone-portrait-outline'} size={20} color={theme.textPrimary} />
        <View style={{ flex: 1 }}>
          <Text style={[styles.name, { color: theme.textPrimary }]} numberOfLines={1}>
            {label}
          </Text>
          {host && host !== label ? (
            <Text style={{ color: theme.textSecondary, ...typography.small }} numberOfLines={1}>
              {host}
            </Text>
          ) : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 }}>
            <View style={[styles.dot, { backgroundColor: m.trusted === false ? theme.error : presenceColor(presence) }]} />
            {detail ? <Text style={{ color: theme.textSecondary, ...typography.small }}>{detail}</Text> : null}
            {detail ? <Text style={{ color: theme.textSecondary, ...typography.small }}>·</Text> : null}
            <TouchableOpacity
              onPress={() => copy(m.peerId)}
              hitSlop={HIT_SLOP}
              style={styles.copyRow}
              accessibilityLabel={t('sereus.copyPeerId')}
            >
              {label !== shortPeerId(m.peerId) ? (
                <Text style={{ color: theme.textSecondary, ...typography.small }}>{shortPeerId(m.peerId)}</Text>
              ) : null}
              <Ionicons name="copy-outline" size={14} color={theme.accentPrimary} />
            </TouchableOpacity>
          </View>
        </View>
        {/* This device can't remove itself from its own cadre. */}
        {!m.thisDevice ? (
          <TouchableOpacity
            hitSlop={HIT_SLOP}
            onPress={() => handleRemoveNode(m, label)}
            accessibilityLabel={t('sereus.removeCadreTitle')}
          >
            <Ionicons name="trash-outline" size={20} color={theme.error} />
          </TouchableOpacity>
        ) : null}
      </View>
    );
  };

  const renderOwnerKey = (key: CadreOwnerKey) => (
    <View key={key.key} style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <Ionicons name="key-outline" size={20} color={theme.textPrimary} />
      <View style={{ flex: 1 }}>
        <Text style={[styles.name, { color: theme.textPrimary }]}>{key.label ?? t('sereus.keyUnnamed')}</Text>
        <View style={styles.copyRow}>
          <Text style={{ color: theme.textSecondary, ...typography.small }}>
            {[key.heldHere ? t('sereus.keyHeldHere') : t('sereus.keyElsewhere'), key.trusted ? null : t('sereus.notVerified')]
              .filter(Boolean)
              .join(' · ')}{' · '}
          </Text>
          <TouchableOpacity
            onPress={() => copy(key.key)}
            hitSlop={HIT_SLOP}
            style={styles.copyRow}
            accessibilityLabel={t('sereus.copyKey')}
          >
            <Text style={{ color: theme.textSecondary, ...typography.small }}>{ownerFingerprint(key.key)}</Text>
            <Ionicons name="copy-outline" size={14} color={theme.accentPrimary} />
          </TouchableOpacity>
        </View>
      </View>
      {key.heldHere ? (
        <TouchableOpacity onPress={handleBackupOwnerKey} hitSlop={HIT_SLOP} accessibilityLabel={t('sereus.backupOwnerKeyTitle')}>
          <Ionicons name="download-outline" size={20} color={theme.accentPrimary} />
        </TouchableOpacity>
      ) : null}
    </View>
  );

  /** One line on whether anybody can answer an invitation from this device, and how. */
  const reachText = (): string => {
    if (reachLoad.state !== 'ready') return t('common.loading');
    const r = reachLoad.value;
    if (r.relayError) return t('sereus.relayError', { error: r.relayError });
    if (r.reachable) return r.via === 'own-machine' ? t('sereus.reachableOwnMachine') : t('sereus.reachableThisDevice');
    if (r.relayPending) return t('sereus.relayPending');
    return t('sereus.notReachable');
  };

  const renderFact = (label: string, value: string, note?: string) => (
    <View style={styles.fact}>
      <Text style={{ color: theme.textSecondary, ...typography.small, fontWeight: '700' }}>{label}</Text>
      <Text selectable style={{ color: theme.textPrimary, ...typography.body }}>
        {value}
      </Text>
      {note ? <Text style={{ color: theme.textSecondary, ...typography.small }}>{note}</Text> : null}
    </View>
  );

  const renderSectionHeader = (
    title: string,
    count: number | null,
    onAdd?: () => void,
    addLabel?: string,
    addDisabled?: boolean,
  ) => (
    <View style={styles.sectionHeader}>
      <Text style={{ color: theme.textSecondary, ...typography.small, fontWeight: '700', flex: 1 }}>
        {count === null ? title : `${title} (${count})`}
      </Text>
      {onAdd && (
        <TouchableOpacity
          onPress={onAdd}
          disabled={addDisabled}
          hitSlop={HIT_SLOP}
          style={{ opacity: addDisabled ? 0.4 : 1 }}
          accessibilityLabel={addLabel}
        >
          <Ionicons name="add-circle-outline" size={22} color={addDisabled ? theme.textSecondary : theme.accentPrimary} />
        </TouchableOpacity>
      )}
    </View>
  );

  // -----------------------------------------------------------------------
  // Render
  // -----------------------------------------------------------------------

  const machines = status?.machines ?? [];
  const relays = reachLoad.state === 'ready' ? reachLoad.value.relays : [];
  const loadError = startError ?? (load.state === 'failed' ? errorText(load.error) : null);

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      {/* Header */}
      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <TouchableOpacity onPress={props.onBack} style={styles.headerIcon} hitSlop={HIT_SLOP}>
          <Ionicons name="chevron-back" size={22} color={theme.textPrimary} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: theme.textPrimary }]} numberOfLines={1}>
          {t('sereus.title')}
        </Text>
        <View style={styles.headerIcon}>
          {/* Re-reading in the background; what is shown is the last read. */}
          {load.refreshing && load.state === 'ready' ? (
            <ActivityIndicator size="small" color={theme.textSecondary} accessibilityLabel={t('sereus.refreshing')} />
          ) : null}
        </View>
      </View>

      {loadError ? (
        <View style={styles.center}>
          <Text style={{ color: theme.textSecondary, textAlign: 'center' }}>{loadError}</Text>
          {load.state === 'failed' ? (
            <TouchableOpacity onPress={() => cadre.reload()} hitSlop={HIT_SLOP}>
              <Text style={{ color: theme.accentPrimary }}>{t('sereus.tryAgain')}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : !status ? (
        <View style={styles.center}>
          <Text style={{ color: theme.textSecondary }}>{t('common.loading')}</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ padding: spacing[3] }}>
          {/* Network ID */}
          {renderSectionHeader(t('sereus.networkId'), null)}
          <TouchableOpacity
            onPress={() => copy(status.partyId)}
            style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}
          >
            <Ionicons name="finger-print-outline" size={20} color={theme.textPrimary} />
            <Text style={[styles.name, { color: theme.textPrimary, flex: 1 }]} numberOfLines={1}>
              {status.partyId ?? '—'}
            </Text>
            <Ionicons name="copy-outline" size={18} color={theme.textSecondary} />
          </TouchableOpacity>

          {/* Sync (screens/sereus-connections.md → Sync) */}
          {renderSectionHeader(t('sync.sectionTitle'), null)}
          <SyncSummary hasNodes={machines.length > 1} />

          {/* Reachability: whether anybody can answer an invitation, and the relays */}
          {renderSectionHeader(t('sereus.reachability'), null, () => { setRelayAddr(''); setRelayModal(true); }, t('sereus.addRelay'))}
          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Ionicons name="globe-outline" size={20} color={theme.textPrimary} />
            <Text style={{ color: theme.textPrimary, ...typography.body, flex: 1 }}>{reachText()}</Text>
          </View>
          {relays.map((relay) => (
            <View key={relay} style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Ionicons name="git-network-outline" size={20} color={theme.textPrimary} />
              <Text style={{ color: theme.textSecondary, ...typography.small, flex: 1 }} numberOfLines={2}>
                {relay}
              </Text>
              <TouchableOpacity
                onPress={() => setRelays(relays.filter((r) => r !== relay))}
                hitSlop={HIT_SLOP}
                accessibilityLabel={t('sereus.removeRelay')}
              >
                <Ionicons name="trash-outline" size={20} color={theme.error} />
              </TouchableOpacity>
            </View>
          ))}

          {/* My Keys: the cadre's owner keys */}
          {renderSectionHeader(t('sereus.myKeys'), ownerKeys.length)}
          {ownerKeys.length === 0 ? (
            <View style={[styles.emptySection, { borderColor: theme.border }]}>
              <Text style={{ color: theme.textSecondary, textAlign: 'center' }}>{t('sereus.noKeys')}</Text>
            </View>
          ) : (
            ownerKeys.map(renderOwnerKey)
          )}

          {/* My Nodes: this device first, then its cadrons */}
          {renderSectionHeader(t('sereus.myNodes'), machines.length, () => { setAddr(''); setNodeModal(true); }, t('sereus.addNode'), !status.ownerEnrolled)}
          {machines.map(renderMachine)}

          {/* Strand Guests */}
          {renderSectionHeader(t('sereus.strandGuests'), 0, handleAddGuest, t('sereus.inviteTitle'))}
          <View style={[styles.emptySection, { borderColor: theme.border }]}>
            <Text style={{ color: theme.textSecondary, textAlign: 'center' }}>{t('sereus.noGuests')}</Text>
          </View>
        </ScrollView>
      )}

      {/* Add-node modal: a node code (scan or paste), or a node's address */}
      {nodeModal ? (
        <View style={styles.overlay}>
          <View style={[styles.modal, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={[styles.modalTitle, { color: theme.textPrimary }]}>{t('sereus.addNode')}</Text>
            <TouchableOpacity
              onPress={() => setScannerOpen(true)}
              style={[styles.modalBtn, styles.scanBtn, { backgroundColor: theme.accentPrimary }]}
              testID="sereus-scan-node-code"
            >
              <Ionicons name="qr-code-outline" size={20} color="#fff" />
              <Text style={styles.modalBtnText}>{t('sereus.scanNodeCode')}</Text>
            </TouchableOpacity>
            <Text style={{ color: theme.textSecondary, ...typography.small }}>{t('sereus.connectBody')}</Text>
            <TextInput
              value={addr}
              onChangeText={setAddr}
              placeholder={t('sereus.connectPlaceholder')}
              placeholderTextColor={theme.textSecondary}
              autoCapitalize="none"
              autoCorrect={false}
              multiline
              style={[styles.input, { color: theme.textPrimary, borderColor: theme.border, backgroundColor: theme.background }]}
            />
            <View style={styles.modalActions}>
              {/* The box takes a node code or an address; the button follows what's in it. */}
              <TouchableOpacity
                onPress={() => (isNodeCode(addr) ? void reviewCode(addr.trim()) : handleConnect())}
                disabled={!addr.trim()}
                style={[styles.modalBtn, { backgroundColor: theme.accentPrimary, opacity: addr.trim() ? 1 : 0.4 }]}
              >
                <Text style={styles.modalBtnText}>{isNodeCode(addr) ? t('sereus.useNodeCode') : t('sereus.connect')}</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setNodeModal(false)} style={[styles.modalBtn, { backgroundColor: theme.border }]}>
                <Text style={[styles.modalBtnText, { color: theme.textPrimary }]}>{t('sereus.close')}</Text>
              </TouchableOpacity>
            </View>
            <View style={{ height: 1, backgroundColor: theme.border, marginVertical: spacing[1] }} />
            <TouchableOpacity onPress={handleShowOwnerKey} style={styles.linkRow} hitSlop={HIT_SLOP}>
              <Ionicons name="key-outline" size={18} color={theme.accentPrimary} />
              <Text style={{ color: theme.accentPrimary, ...typography.small }}>{t('sereus.showOwnerKey')}</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={handleDroneSeed} style={styles.linkRow} hitSlop={HIT_SLOP}>
              <Ionicons name="document-text-outline" size={18} color={theme.accentPrimary} />
              <Text style={{ color: theme.accentPrimary, ...typography.small }}>{t('sereus.addNodeDrone')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}

      {/* Add-relay modal */}
      {relayModal ? (
        <View style={styles.overlay}>
          <View style={[styles.modal, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={[styles.modalTitle, { color: theme.textPrimary }]}>{t('sereus.addRelay')}</Text>
            <Text style={{ color: theme.textSecondary, ...typography.small }}>{t('sereus.addRelayBody')}</Text>
            <TextInput
              value={relayAddr}
              onChangeText={setRelayAddr}
              placeholder={t('sereus.relayPlaceholder')}
              placeholderTextColor={theme.textSecondary}
              autoCapitalize="none"
              autoCorrect={false}
              multiline
              style={[styles.input, { color: theme.textPrimary, borderColor: theme.border, backgroundColor: theme.background }]}
            />
            <View style={styles.modalActions}>
              <TouchableOpacity
                onPress={() => setRelays([...relays, relayAddr.trim()])}
                disabled={!relayAddr.trim()}
                style={[styles.modalBtn, { backgroundColor: theme.accentPrimary, opacity: relayAddr.trim() ? 1 : 0.4 }]}
              >
                <Text style={styles.modalBtnText}>{t('sereus.addRelayApply')}</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setRelayModal(false)} style={[styles.modalBtn, { backgroundColor: theme.border }]}>
                <Text style={[styles.modalBtnText, { color: theme.textPrimary }]}>{t('sereus.close')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      ) : null}

      {/* Claim approval: nothing is claimed until the user agrees, because this is
          where they see which cadre the node joins and whether it's reachable. */}
      {pendingClaim ? (
        <View style={styles.overlay}>
          <View style={[styles.modal, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={[styles.modalTitle, { color: theme.textPrimary }]}>{t('sereus.claimPromptTitle')}</Text>
            <Text style={{ color: theme.textSecondary, ...typography.small }}>{t('sereus.claimPromptBody')}</Text>
            {renderFact(t('sereus.claimCadre'), abbreviate(pendingClaim.preview.partyId))}
            {renderFact(t('sereus.claimOwner'), pendingClaim.preview.ownerFingerprint ?? '—', t('sereus.claimOwnerNote'))}
            {renderFact(
              t('sereus.claimNode'),
              [suggestedName({ addresses: pendingClaim.preview.addresses }), shortPeerId(pendingClaim.preview.peerId)]
                .filter(Boolean)
                .join(' · '),
            )}
            {renderFact(
              t('sereus.claimReach'),
              pendingClaim.preview.reach === 'anywhere' ? t('sereus.reachAnywhere') : t('sereus.reachHomeNetwork'),
            )}
            <View style={styles.modalActions}>
              <TouchableOpacity
                onPress={handleApproveClaim}
                disabled={claiming}
                style={[styles.modalBtn, { backgroundColor: theme.accentPrimary }]}
                testID="sereus-approve-claim"
              >
                <Text style={styles.modalBtnText}>{t('sereus.claimApprove')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setPendingClaim(null)}
                style={[styles.modalBtn, { backgroundColor: theme.border }]}
                testID="sereus-cancel-claim"
              >
                <Text style={[styles.modalBtnText, { color: theme.textPrimary }]}>{t('common.cancel')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      ) : null}

      <NodeCodeScanner
        visible={scannerOpen}
        onScanned={(code) => void reviewCode(code)}
        onClose={() => setScannerOpen(false)}
        text={{
          hint: t('sereus.scannerHint'),
          otherCode: t('sereus.scannerOtherCode'),
          waitingPermission: t('sereus.scannerWaitingPermission'),
          permissionDenied: t('sereus.scannerPermissionDenied'),
          noCamera: t('sereus.scannerNoCamera'),
          allowCamera: t('sereus.scannerAllowCamera'),
          openSettings: t('sereus.scannerOpenSettings'),
          cancel: t('common.cancel'),
        }}
        colors={{
          background: theme.background,
          text: theme.textPrimary,
          accent: theme.accentPrimary,
          accentText: '#fff',
        }}
      />

      {/* Generated-secret modal (node seed / guest invitation / owner key) */}
      {secret ? (
        <View style={styles.overlay}>
          <View style={[styles.modal, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={[styles.modalTitle, { color: theme.textPrimary }]}>{secret.title}</Text>
            <Text style={{ color: theme.textSecondary, ...typography.small }}>{secret.body}</Text>
            <ScrollView
              style={[styles.secretBox, { borderColor: theme.border, backgroundColor: theme.background }]}
              nestedScrollEnabled
            >
              <Text selectable style={{ color: theme.textPrimary, ...typography.small, fontFamily: 'monospace' }}>
                {secret.value}
              </Text>
            </ScrollView>
            <View style={styles.modalActions}>
              <TouchableOpacity
                onPress={() => {
                  Clipboard.setString(secret.value);
                  Alert.alert(t('sereus.copied'));
                }}
                style={[styles.modalBtn, { backgroundColor: theme.accentPrimary }]}
              >
                <Text style={styles.modalBtnText}>{t('sereus.copy')}</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setSecret(null)} style={[styles.modalBtn, { backgroundColor: theme.border }]}>
                <Text style={[styles.modalBtnText, { color: theme.textPrimary }]}>{t('sereus.close')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      ) : null}

      {/* Busy overlay for cadre actions */}
      {busy ? (
        <View style={styles.overlay}>
          <View style={[styles.busyBox, { backgroundColor: theme.surface }]}>
            <ActivityIndicator color={theme.accentPrimary} />
            <Text style={{ color: theme.textPrimary, marginTop: spacing[2], textAlign: 'center' }}>
              {busyText ?? t('sereus.generating')}
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const HIT_SLOP = { top: 12, bottom: 12, left: 12, right: 12 };

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2],
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
  },
  headerIcon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { ...typography.title, flex: 1 },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing[4],
    gap: spacing[2],
  },
  sectionHeader: {
    marginTop: spacing[3],
    marginBottom: spacing[2],
    flexDirection: 'row',
    alignItems: 'center',
  },
  card: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
  },
  emptySection: {
    borderWidth: 1,
    borderRadius: 12,
    borderStyle: 'dashed',
    padding: spacing[3],
    marginBottom: 8,
    gap: spacing[1],
  },
  name: { ...typography.body, fontWeight: '600' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing[3],
  },
  modal: {
    width: '100%',
    maxWidth: 480,
    borderWidth: 1,
    borderRadius: 12,
    padding: spacing[3],
    gap: spacing[2],
  },
  modalTitle: { ...typography.title, fontWeight: '700' },
  secretBox: {
    maxHeight: 160,
    borderWidth: 1,
    borderRadius: 8,
    padding: spacing[2],
  },
  input: {
    borderWidth: 1,
    borderRadius: 8,
    padding: spacing[2],
    minHeight: 64,
    textAlignVertical: 'top',
    ...typography.small,
    fontFamily: 'monospace',
  },
  copyRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: spacing[2], paddingVertical: spacing[1] },
  modalActions: { flexDirection: 'row', gap: spacing[2], marginTop: spacing[1] },
  modalBtn: {
    flex: 1,
    paddingVertical: spacing[2],
    borderRadius: 8,
    alignItems: 'center',
  },
  modalBtnText: { ...typography.body, color: '#fff', fontWeight: '600' },
  busyBox: {
    padding: spacing[4],
    borderRadius: 12,
    alignItems: 'center',
    maxWidth: 320,
  },
  scanBtn: { flex: 0, flexDirection: 'row', justifyContent: 'center', gap: spacing[2] },
  fact: { gap: 2 },
});
