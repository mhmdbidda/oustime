'use client';

import { useActionState, useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import {
  Clock,
  Copy,
  Mail,
  ShieldAlert,
  Trash2,
  UserPlus,
  UserX,
} from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { ActionError } from '@/components/action-error';
import { CopyButton } from '@/components/copy-button';
import { EmptyState } from '@/components/empty-state';
import { FieldError } from '@/components/field-error';
import { RetryButton } from '@/components/retry-button';
import { SubmitButton } from '@/components/submit-button';
import {
  inviteMemberAction,
  removeMemberAction,
  revokeInvitationAction,
  updateMemberRoleAction,
} from '@/lib/actions/settings';
import { initialInviteState } from '@/lib/actions/types';
import { useErrorMessage } from '@/lib/hooks/use-error-message';
import type { Role } from '@/lib/permissions';
import { cn, formatDate, getInitials } from '@/lib/utils';
import type { MemberRole } from '@/types/database';
import type { MemberSummary, PendingInvitationSummary } from '@/types/app';

type MembersPanelProps = {
  members: MemberSummary[];
  invitations: PendingInvitationSummary[];
  currentUserId: string;
  role: Role;
  canInvite: boolean;
  canManage: boolean;
  loadError: boolean;
};

const roleOptions: MemberRole[] = ['admin', 'scheduler', 'viewer'];
const inviteRoleOptions: Record<Role, MemberRole[]> = {
  admin: ['admin', 'scheduler', 'viewer'],
  scheduler: ['scheduler', 'viewer'],
  viewer: [],
};

export function MembersPanel({
  members,
  invitations,
  currentUserId,
  role,
  canInvite,
  canManage,
  loadError,
}: MembersPanelProps) {
  const locale = useLocale();
  const t = useTranslations('Settings.members');
  const settings = useTranslations('Settings');
  const common = useTranslations('Common');
  const roles = useTranslations('Roles');
  const router = useRouter();
  const errorMessage = useErrorMessage();
  const [inviteState, inviteFormAction, invitePending] = useActionState(
    inviteMemberAction,
    initialInviteState,
  );
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<MemberRole>('viewer');
  const [origin, setOrigin] = useState('');
  const [busy, startTransition] = useTransition();
  const [busyMemberId, setBusyMemberId] = useState<string>();

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  useEffect(() => {
    if (inviteState.status === 'success') {
      setInviteEmail('');
    }
  }, [inviteState]);

  const adminCount = members.filter((member) => member.role === 'admin').length;
  const availableInviteRoles = inviteRoleOptions[role];

  function invitationLink(token: string): string {
    const path = `/${locale}/invite/${token}`;

    return origin ? `${origin}${path}` : path;
  }

  function handleRoleChange(member: MemberSummary, nextRole: string) {
    setBusyMemberId(member.membershipId);

    startTransition(async () => {
      const result = await updateMemberRoleAction({
        membershipId: member.membershipId,
        role: nextRole,
      });

      setBusyMemberId(undefined);

      if (!result.ok) {
        toast.error(errorMessage(result.code));
        return;
      }

      toast.success(t('roleUpdated'));
      router.refresh();
    });
  }

  function handleRemove(member: MemberSummary) {
    setBusyMemberId(member.membershipId);

    startTransition(async () => {
      const result = await removeMemberAction({ membershipId: member.membershipId });

      setBusyMemberId(undefined);

      if (!result.ok) {
        toast.error(errorMessage(result.code));
        return;
      }

      toast.success(t('memberRemoved'));
      router.refresh();
    });
  }

  function handleRevoke(invitation: PendingInvitationSummary) {
    startTransition(async () => {
      const result = await revokeInvitationAction({ inviteId: invitation.id });

      if (!result.ok) {
        toast.error(errorMessage(result.code));
        return;
      }

      toast.success(t('inviteRevoked'));
      router.refresh();
    });
  }

  if (loadError) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t('title')}</CardTitle>
          <CardDescription>{t('description')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Alert variant="destructive">
            <ShieldAlert />
            <AlertDescription>{settings('loadError')}</AlertDescription>
          </Alert>
          <RetryButton label={common('retry')} />
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {canInvite ? (
        <Card>
          <CardHeader>
            <CardTitle>{t('inviteTitle')}</CardTitle>
            <CardDescription>{t('inviteDescription')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <ActionError code={inviteState.status === 'error' ? inviteState.code : undefined} />

            <form action={inviteFormAction} className="grid gap-3 sm:grid-cols-[1fr_170px_auto]">
              <input type="hidden" name="locale" value={locale} />
              <input type="hidden" name="role" value={inviteRole} />

              <div className="space-y-2">
                <Label htmlFor="invite-email">{t('email')}</Label>
                <Input
                  id="invite-email"
                  name="email"
                  type="email"
                  inputMode="email"
                  autoComplete="off"
                  dir="ltr"
                  placeholder={t('emailPlaceholder')}
                  value={inviteEmail}
                  onChange={(event) => setInviteEmail(event.target.value)}
                  aria-invalid={Boolean(
                    inviteState.status === 'error' && inviteState.fieldErrors?.email,
                  )}
                  required
                />
                <FieldError
                  message={
                    inviteState.status === 'error' ? inviteState.fieldErrors?.email : undefined
                  }
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="invite-role">{t('role')}</Label>
                <Select
                  value={inviteRole}
                  onValueChange={(value) => setInviteRole(value as MemberRole)}
                >
                  <SelectTrigger id="invite-role">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {availableInviteRoles.map((option) => (
                      <SelectItem key={option} value={option}>
                        {roles(option)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FieldError
                  message={
                    inviteState.status === 'error' ? inviteState.fieldErrors?.role : undefined
                  }
                />
              </div>

              <div className="flex items-end">
                <SubmitButton
                  pending={invitePending}
                  pendingLabel={t('inviting')}
                  className="sm:w-auto"
                >
                  <UserPlus className="size-4" />
                  {t('invite')}
                </SubmitButton>
              </div>
            </form>

            <p className="text-xs text-muted-foreground">
              {role === 'admin' ? t('inviteRoleAdminHint') : t('inviteRoleSchedulerHint')}
            </p>

            {inviteState.status === 'success' && inviteState.invitation ? (
              <div className="space-y-2 rounded-lg border border-success/30 bg-success/5 p-3">
                <p className="text-sm font-medium text-success">{t('inviteCreated')}</p>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input
                    readOnly
                    dir="ltr"
                    value={invitationLink(inviteState.invitation.token)}
                    aria-label={t('linkLabel')}
                    className="bg-background text-xs"
                    onFocus={(event) => event.currentTarget.select()}
                  />
                  <CopyButton
                    value={invitationLink(inviteState.invitation.token)}
                    label={t('copyLink')}
                    copiedMessage={t('linkCopied')}
                  />
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t('tableTitle')}</CardTitle>
          <CardDescription>{t('tableDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('member')}</TableHead>
                <TableHead>{common('role')}</TableHead>
                <TableHead>{t('joined')}</TableHead>
                {canManage ? (
                  <TableHead className="text-end">{t('actions')}</TableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {members.map((member) => {
                const name = member.fullName || common('unknownUser');
                const isSelf = member.userId === currentUserId;
                const isBusy = busy && busyMemberId === member.membershipId;
                const isLastAdmin = member.role === 'admin' && adminCount <= 1;
                const canRemove = canManage && !isSelf && !isLastAdmin;

                return (
                  <TableRow key={member.membershipId}>
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <Avatar className="size-9">
                          {member.avatarUrl ? (
                            <AvatarImage src={member.avatarUrl} alt="" />
                          ) : null}
                          <AvatarFallback>{getInitials(name)}</AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <p className="flex items-center gap-2 truncate text-sm font-medium">
                            <span className="truncate">{name}</span>
                            {isSelf ? (
                              <Badge variant="outline" className="shrink-0">
                                {t('you')}
                              </Badge>
                            ) : null}
                          </p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      {canManage && !isSelf ? (
                        <Select
                          value={member.role}
                          onValueChange={(value) => handleRoleChange(member, value)}
                          disabled={busy || isBusy}
                        >
                          <SelectTrigger className="h-8 w-36" aria-label={t('changeRole')}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {roleOptions.map((option) => (
                              <SelectItem key={option} value={option}>
                                {roles(option)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      ) : (
                        <Badge variant="secondary">{roles(member.role)}</Badge>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                      {formatDate(member.joinedAt, locale, { dateStyle: 'medium' })}
                    </TableCell>
                    {canManage ? (
                      <TableCell className="text-end">
                        {canRemove ? (
                          <AlertDialog>
                            <AlertDialogTrigger asChild>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                aria-label={t('remove')}
                                disabled={busy}
                                className="text-muted-foreground hover:text-destructive"
                              >
                                <Trash2 className="size-4" />
                              </Button>
                            </AlertDialogTrigger>
                            <AlertDialogContent>
                              <AlertDialogHeader>
                                <AlertDialogTitle>
                                  {t('removeTitle', { name })}
                                </AlertDialogTitle>
                                <AlertDialogDescription>
                                  {t('removeDescription')}
                                </AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
                                <AlertDialogAction
                                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                                  onClick={() => handleRemove(member)}
                                >
                                  {t('removeConfirm')}
                                </AlertDialogAction>
                              </AlertDialogFooter>
                            </AlertDialogContent>
                          </AlertDialog>
                        ) : null}
                      </TableCell>
                    ) : null}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>

          {members.length <= 1 ? (
            <EmptyState
              icon={UserX}
              title={t('emptyTitle')}
              description={t('emptyDescription')}
              className="mt-4"
            />
          ) : null}
        </CardContent>
      </Card>

      {canInvite ? (
        <Card>
          <CardHeader>
            <CardTitle>{t('pendingTitle')}</CardTitle>
            <CardDescription>{t('pendingDescription')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {invitations.length === 0 ? (
              <EmptyState
                icon={Clock}
                title={t('pendingEmpty')}
                className="border-0 bg-muted/30 py-6"
              />
            ) : (
              invitations.map((invitation, index) => (
                <div key={invitation.id}>
                  {index > 0 ? <Separator className="mb-3" /> : null}
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 truncate text-sm font-medium" dir="ltr">
                        <Mail className="size-3.5 shrink-0 text-muted-foreground" />
                        <span className="truncate">{invitation.email}</span>
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {t('expires', {
                          date: formatDate(invitation.expiresAt, locale, {
                            dateStyle: 'medium',
                          }),
                        })}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="secondary">{roles(invitation.role)}</Badge>
                      <CopyButton
                        value={invitationLink(invitation.token)}
                        label={t('copyLink')}
                        copiedMessage={t('linkCopied')}
                        variant="outline"
                        size="sm"
                      />
                      {canManage ? (
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={busy}
                              className={cn('text-muted-foreground hover:text-destructive')}
                            >
                              <Trash2 className="size-4" />
                              {t('revoke')}
                            </Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>{t('revokeTitle')}</AlertDialogTitle>
                              <AlertDialogDescription>
                                {t('revokeDescription')}
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
                              <AlertDialogAction
                                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                                onClick={() => handleRevoke(invitation)}
                              >
                                {t('revokeConfirm')}
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      ) : null}
                    </div>
                  </div>
                </div>
              ))
            )}
            {!canManage && invitations.length > 0 ? (
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Copy className="size-3.5" />
                {t('onlyAdminsRevoke')}
              </p>
            ) : null}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
