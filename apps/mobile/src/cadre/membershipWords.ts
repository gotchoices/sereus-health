/**
 * Health's words for what an owner key, an owner grant or a join came to, and for each way one is
 * refused — after the Sereus RN reference app's `owner-keys.ts`, `join-flow.ts` and `join-failure.ts`.
 * Every refusal code maps to a catalog key here, so a code cadre-core adds fails typecheck until it
 * has words.  No React, no native imports.
 *
 * An owner key's export makes whoever holds it the cadre's owner, and an owner grant whoever uses it
 * one: never log either, or a passphrase.
 */
import {
  CadreInviteRejectedError,
  CadreInviteReplyInvalidError,
  CadreInviteUnreachableError,
  describeThrown,
  OwnerGrantIssuerUnknownError,
  OwnerGrantRejectedError,
  OwnerGrantReplyInvalidError,
  OwnerGrantUnreachableError,
  OwnerKeyAddRefusedError,
  OwnerKeyExportError,
  OwnerKeyRemovalRefusedError,
  OwnerKeySlotOccupiedError,
  OWNER_GRANT_PREFIX,
  OWNER_KEY_EXPORT_STEM,
  LOCKED_OWNER_KEY_EXPORT_PREFIX,
  type CadreInvitationReach,
  type OwnerKeyRemovalRefusal,
} from '@serfab/cadre-core';
import { StrandsNeedOwnerJoinError, type PhoneJoinProgress } from '@serfab/cadre-rn/phone-node';

type T = (key: string, params?: Record<string, string | number>) => string;

/** Whether pasted text is an owner key's export (plain or locked). */
export function isOwnerKeyText(text: string): boolean {
  return text.trim().startsWith(OWNER_KEY_EXPORT_STEM);
}

/** Whether owner-key text is locked with a passphrase. */
export function isLockedOwnerKeyText(text: string): boolean {
  return text.trim().startsWith(LOCKED_OWNER_KEY_EXPORT_PREFIX);
}

/** Whether pasted text is an owner grant. */
export function isOwnerGrantText(text: string): boolean {
  return text.trim().startsWith(OWNER_GRANT_PREFIX);
}

const REMOVAL_REFUSAL: Record<OwnerKeyRemovalRefusal, string> = {
  'not-an-owner': 'owners.removeRefused.notAnOwner',
  unknown: 'owners.removeRefused.unknown',
  'last-owner': 'owners.removeRefused.lastOwner',
  self: 'owners.removeRefused.self',
  alone: 'owners.removeRefused.alone',
};

/** Why removing an owner key is refused (from its plan or from `removeOwner`). */
export function removalRefusalText(t: T, refusal: OwnerKeyRemovalRefusal): string {
  return t(REMOVAL_REFUSAL[refusal]);
}

const GRANT_REJECTION: Record<OwnerGrantRejectedError['code'], string> = {
  'grant-spent': 'owners.grant.spent',
  'grant-invalid': 'owners.grant.invalid',
  'party-mismatch': 'owners.grant.partyMismatch',
  'issuer-unknown': 'owners.grant.issuerUnknownYet',
  busy: 'owners.grant.tryAgain',
  conflict: 'owners.grant.tryAgain',
  'control-data-unreachable': 'owners.grant.controlDataUnreachable',
  internal: 'owners.grant.tryAgain',
  unrecognized: 'owners.grant.tryAgain',
};

/** An owner grant's redemption that failed (under My Keys, or in a join); null for any other error. */
export function ownerGrantFailureText(t: T, err: unknown): string | null {
  if (err instanceof OwnerGrantRejectedError) return t(GRANT_REJECTION[err.code]);
  if (err instanceof OwnerGrantUnreachableError) return t('owners.grant.unreachable');
  if (err instanceof OwnerGrantReplyInvalidError) return t('owners.grant.replyInvalid');
  if (err instanceof OwnerGrantIssuerUnknownError) return t('owners.grant.issuerUnknown');
  if (err instanceof OwnerKeyAddRefusedError) return t('owners.grant.alone');
  return null;
}

/** An owner key's export, import or removal, or an owner grant, that failed. */
export function ownerKeyFailureText(t: T, err: unknown): string {
  const grant = ownerGrantFailureText(t, err);
  if (grant !== null) return grant;
  // The export module's messages are written for the user and never carry key material.
  if (err instanceof OwnerKeyExportError) return err.message;
  if (err instanceof OwnerKeySlotOccupiedError) return t('owners.slotOccupied');
  if (err instanceof OwnerKeyRemovalRefusedError) return removalRefusalText(t, err.code);
  return describeThrown(err);
}

/** What a minted grant's reach means for whoever uses it; null when it reaches from anywhere. */
export function grantReachText(t: T, reach: CadreInvitationReach, backup: boolean): string | null {
  switch (reach) {
    case 'anywhere':
      return null;
    case 'local-network':
      return t('owners.grant.reachLocal');
    case 'issuer-only':
      return t(backup ? 'owners.grant.reachIssuerOnlyBackup' : 'owners.grant.reachIssuerOnly');
  }
}

/** "1 use left", "No limit on uses". */
export function usesLeftText(t: T, totalUses: number | null, usesRecorded: number): string {
  if (totalUses === null) return t('owners.grant.noUseLimit');
  return t('owners.grant.usesLeft', { count: Math.max(totalUses - usesRecorded, 0) });
}

const JOIN_REJECTION: Record<CadreInviteRejectedError['code'], string> = {
  'invite-spent': 'join.failure.inviteSpent',
  'invite-invalid': 'join.failure.inviteInvalid',
  'party-mismatch': 'join.failure.partyMismatch',
  'issuer-unknown': 'join.failure.issuerUnknown',
  busy: 'join.failure.tryAgain',
  conflict: 'join.failure.tryAgain',
  'control-data-unreachable': 'join.failure.controlDataUnreachable',
  internal: 'join.failure.tryAgain',
  unrecognized: 'join.failure.tryAgain',
};

/** Why a join did not happen (the app is back in its own cadre). */
export function joinFailureText(t: T, err: unknown): string {
  if (err instanceof CadreInviteRejectedError) return t(JOIN_REJECTION[err.code]);
  if (err instanceof CadreInviteUnreachableError) return t('join.failure.unreachable');
  if (err instanceof CadreInviteReplyInvalidError) return t('join.failure.replyInvalid');
  if (err instanceof StrandsNeedOwnerJoinError) return t('join.failure.needsOwnerGrant');
  return ownerGrantFailureText(t, err) ?? describeThrown(err);
}

/** The line for a join's progress report. */
export function joinProgressText(t: T, progress: PhoneJoinProgress, asOwner: boolean): string {
  switch (progress.state) {
    case 'redeeming':
      return t(asOwner ? 'join.progress.joiningAsOwner' : 'join.progress.joining');
    case 'waiting': {
      const line = t(progress.reason === 'no-member-answered' ? 'join.progress.noMemberAnswered' : 'join.progress.memberNotReady');
      return progress.retryAtMs === undefined
        ? line
        : `${line} ${t('join.progress.nextTry', { time: new Date(progress.retryAtMs).toLocaleTimeString() })}`;
    }
    case 'admitted':
      return t(progress.asOwner ? 'join.progress.admittedOwner' : 'join.progress.admittedMember');
    case 'moving-strands':
      return t('join.progress.moving');
  }
}
