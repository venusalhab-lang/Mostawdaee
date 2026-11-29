import React, { useCallback, useEffect, useState } from 'react';
import { LogOut, Mail, RefreshCw, Shield, Store, Trash2, UserPlus, Users } from 'lucide-react';
import { toast } from 'sonner';
import { useFirebase } from './FirebaseProvider';
import { roleLabel, type WorkspaceRole } from '../lib/roles';
import {
  type TeamMember, type WorkspaceInvite,
  acceptInvite, declineInvite, inviteMember, leaveStore, listTeam, refreshWorkspace, removeMember, teamErrorMessage,
} from '../lib/workspace';
import { deviceLocalWorkMessage, switchStore } from '../lib/storeSwitch';
import SupportCenter from './SupportCenter';
import AccountSettings from './AccountSettings';

type MemberRole = Exclude<WorkspaceRole, 'owner'>;

const surface =
  'rounded-2xl border border-slate-200/80 dark:border-white/10 bg-white/70 dark:bg-slate-950/40';
const input =
  'w-full min-w-0 h-11 px-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 text-sm font-bold text-slate-900 dark:text-white outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15';
const primary =
  'h-11 px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-black transition flex items-center justify-center gap-2 cursor-pointer w-full sm:w-auto shrink-0';
const quiet =
  'h-11 px-4 rounded-xl border border-slate-200 dark:border-white/10 hover:bg-slate-50 dark:hover:bg-white/5 disabled:opacity-50 text-xs font-black text-slate-700 dark:text-slate-200 transition inline-flex items-center justify-center gap-2 cursor-pointer';

function roleHelp(role: MemberRole, ar: boolean) {
  if (role === 'manager') {
    return ar
      ? 'يدير المخزون والفواتير والعملاء والخزنة والمشتريات والتقارير. لا يرى الرواتب ولا يغيّر بيانات المتجر أو الاشتراك أو الفريق.'
      : 'Runs stock, invoices, customers, the vault, purchases and reports. Cannot see salaries or change the store profile, subscription or team.';
  }
  return ar
    ? 'يبيع من نقطة البيع ويطبع الفواتير. لا يحذف سجلات، ولا يغيّر الأسعار من الشاشات المخصّصة لذلك، ولا يسحب من الخزنة.'
    : 'Sells at the POS and prints invoices. Cannot delete records, change prices from price-edit screens, or withdraw from the vault.';
}

/** Honest limit: UI hides cost actions; document reads are not field-filtered on the server. */
function roleTrustNote(ar: boolean) {
  return ar
    ? 'الشاشات والأزرار تُقيَّد حسب الدور، وعمليات الكتابة الحساسة تُرفض من الخادم. بيانات المتجر (بما فيها التكاليف) تُحمَّل لجلسة العضو — اعتمد على من تثق به.'
    : 'Screens and buttons follow the role, and sensitive writes are refused by the server. Store data (including costs) still loads in a member session — invite only people you trust.';
}

function guardPendingSales(userId: string, ar: boolean): boolean {
  const blocked = deviceLocalWorkMessage(userId, ar);
  if (!blocked) return true;
  toast.error(blocked);
  return false;
}

function SectionHeading({
  icon,
  title,
  subtitle,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle?: string;
}) {
  return (
    <div className="flex items-start gap-3">
      <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shrink-0">
        {icon}
      </div>
      <div className="min-w-0 pt-0.5">
        <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white tracking-tight">{title}</h2>
        {subtitle ? (
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">{subtitle}</p>
        ) : null}
      </div>
    </div>
  );
}

/** Owner view: invite staff by email, change their role, remove them. */
export function TeamManager({ language }: { language: 'ar' | 'en' }) {
  const ar = language === 'ar';
  const { user } = useFirebase();
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<MemberRole>('cashier');
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setMembers(await listTeam());
      setLoadError(null);
    } catch (error) {
      setLoadError(teamErrorMessage(error, ar));
    } finally {
      setLoading(false);
    }
  }, [ar]);

  useEffect(() => {
    if (user) void load();
    else setLoading(false);
  }, [user, load]);

  const run = async (key: string, action: () => Promise<void>, done: string) => {
    setBusy(key);
    try {
      await action();
      toast.success(done);
      await load();
    } catch (error) {
      toast.error(teamErrorMessage(error, ar));
    } finally {
      setBusy(null);
    }
  };

  const invite = (event: React.FormEvent) => {
    event.preventDefault();
    const address = email.trim().toLowerCase();
    if (!address) return;
    void run('invite', async () => {
      await inviteMember(address, role);
      setEmail('');
    }, ar ? `حُفظت الدعوة لـ ${address}، وتظهر له عند دخوله بهذا البريد.` : `Invitation saved for ${address}. It appears when they sign in with this email.`);
  };

  const changeRole = (member: TeamMember, next: MemberRole) => {
    if (next === member.role) return;
    const ok = window.confirm(ar
      ? `تغيير دور ${member.email} إلى «${roleLabel(next, ar)}»؟\nصلاحيات الشاشات والكتابة تتحدّث فوراً.`
      : `Change ${member.email} to ${roleLabel(next, ar)}?\nScreen access and write permissions update at once.`);
    if (!ok) return;
    void run(
      `role:${member.email}`,
      () => inviteMember(member.email, next),
      ar ? `أصبح ${member.email} ${roleLabel(next, ar)}.` : `${member.email} is now ${roleLabel(next, ar)}.`,
    );
  };

  if (!user) {
    return (
      <div className={`${surface} p-4 sm:p-5`} dir={ar ? 'rtl' : 'ltr'}>
        <p className="text-sm font-bold text-slate-600 dark:text-slate-300">
          {ar ? 'سجّل الدخول لإضافة موظفين إلى متجرك.' : 'Sign in to add staff to your store.'}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5 sm:space-y-6" dir={ar ? 'rtl' : 'ltr'}>
      <SectionHeading
        icon={<Users size={20} />}
        title={ar ? 'الفريق والصلاحيات' : 'Team & permissions'}
        subtitle={ar
          ? 'ادعُ الموظفين ببريدهم، حدّد الدور، وأزل الوصول فوراً عند الحاجة.'
          : 'Invite staff by email, set their role, and revoke access when needed.'}
      />

      <form onSubmit={invite} className={`${surface} p-4 sm:p-5 space-y-4`}>
        <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wide text-slate-500 dark:text-slate-400">
          <UserPlus size={14} className="text-indigo-500" />
          <span>{ar ? 'دعوة عضو' : 'Invite member'}</span>
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          {ar
            ? 'يسجّل الدخول إلى مستودعي بهذا البريد (Google أو البريد وكلمة المرور) ثم يقبل الدعوة، فيعمل في دفاتر متجرك وتحت اشتراكك.'
            : 'They sign in to Mostawdaee with that email (Google or email and password), accept the invitation, and work in your books under your subscription.'}
        </p>
        <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_9.5rem_auto] gap-2.5 sm:gap-3">
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={ar ? 'بريد عضو الفريق' : 'Team member email'}
            className={input}
            dir="ltr"
            autoComplete="email"
            aria-label={ar ? 'بريد عضو الفريق' : 'Team member email'}
          />
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as MemberRole)}
            className={input}
            aria-label={ar ? 'الدور' : 'Role'}
          >
            <option value="cashier">{roleLabel('cashier', ar)}</option>
            <option value="manager">{roleLabel('manager', ar)}</option>
          </select>
          <button type="submit" disabled={busy !== null} className={primary}>
            <UserPlus size={16} />
            <span>{busy === 'invite' ? (ar ? 'جارٍ الحفظ…' : 'Saving…') : (ar ? 'دعوة' : 'Invite')}</span>
          </button>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{roleHelp(role, ar)}</p>
      </form>

      <div className={`${surface} p-4 sm:p-5 space-y-3`}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wide text-slate-500 dark:text-slate-400">
            <Shield size={14} className="text-indigo-500" />
            <span>{ar ? 'الأعضاء' : 'Members'}</span>
            {!loading && !loadError ? (
              <span className="normal-case tracking-normal font-bold text-slate-400">
                · {members.length}
              </span>
            ) : null}
          </div>
          <button
            type="button"
            className={`${quiet} h-9 px-3`}
            disabled={busy !== null || loading}
            onClick={() => void load()}
            aria-label={ar ? 'تحديث قائمة الفريق' : 'Refresh team list'}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : undefined} />
            <span className="hidden sm:inline">{ar ? 'تحديث' : 'Refresh'}</span>
          </button>
        </div>

        {loading ? (
          <p className="text-sm text-slate-500 py-6 text-center">{ar ? 'جارٍ تحميل الفريق…' : 'Loading team…'}</p>
        ) : loadError ? (
          <div className="rounded-xl border border-rose-200/80 dark:border-rose-500/30 bg-rose-50/80 dark:bg-rose-950/20 px-4 py-4 space-y-3">
            <p className="text-sm font-bold text-rose-700 dark:text-rose-300">{loadError}</p>
            <button type="button" className={quiet} disabled={busy !== null} onClick={() => void load()}>
              <RefreshCw size={14} />
              <span>{ar ? 'إعادة المحاولة' : 'Try again'}</span>
            </button>
          </div>
        ) : members.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 dark:border-white/10 px-4 py-8 text-center">
            <p className="text-sm font-bold text-slate-600 dark:text-slate-300">
              {ar ? 'لا يوجد أعضاء بعد.' : 'No members yet.'}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {ar ? 'أنت المالك الوحيد لهذا المتجر حتى تُقبل أول دعوة.' : 'You are the only person in this store until the first invite is accepted.'}
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-white/5">
            {members.map((member) => (
              <li
                key={`${member.email}-${member.role}-${member.status}`}
                className="py-3.5 first:pt-1 last:pb-0 flex flex-col gap-3 sm:flex-row sm:items-center"
              >
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-black text-slate-900 dark:text-white truncate" dir="ltr">{member.email}</p>
                  <p className={`text-[11px] font-bold mt-1 ${member.status === 'active' ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                    {member.status === 'active' ? (ar ? 'نشط في المتجر' : 'Active in the store') : (ar ? 'بانتظار قبول الدعوة' : 'Waiting to accept')}
                  </p>
                </div>
                <div className="flex items-stretch sm:items-center gap-2 w-full sm:w-auto">
                  <select
                    value={member.role}
                    disabled={busy !== null}
                    onChange={(e) => changeRole(member, e.target.value as MemberRole)}
                    className={`${input} flex-1 sm:w-36 sm:flex-none`}
                    aria-label={ar ? `دور ${member.email}` : `Role of ${member.email}`}
                  >
                    <option value="cashier">{roleLabel('cashier', ar)}</option>
                    <option value="manager">{roleLabel('manager', ar)}</option>
                  </select>
                  <button
                    type="button"
                    disabled={busy !== null}
                    className={`${quiet} flex-1 sm:flex-none text-rose-600 dark:text-rose-400 border-rose-200/70 dark:border-rose-500/30 hover:bg-rose-50 dark:hover:bg-rose-950/30`}
                    onClick={() => {
                      const ok = window.confirm(ar
                        ? `إزالة ${member.email} من المتجر؟ يفقد الوصول فوراً، وتبقى عملياته السابقة في السجلات.`
                        : `Remove ${member.email}? They lose access at once; their past records stay in the books.`);
                      if (!ok) return;
                      void run(`remove:${member.email}`, () => removeMember(member.email), ar ? 'أُزيل العضو.' : 'Member removed.');
                    }}
                  >
                    <Trash2 size={14} />
                    <span>{busy === `remove:${member.email}` ? (ar ? '…' : '…') : (ar ? 'إزالة' : 'Remove')}</span>
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 leading-relaxed px-0.5">
        {roleTrustNote(ar)}
      </p>
    </div>
  );
}

/** Member view: which store this account works in, and the way out. */
export function MembershipSettings({ language, onLanguageToggle }: { language: 'ar' | 'en'; onLanguageToggle: () => void }) {
  const ar = language === 'ar';
  const { user, workspace } = useFirebase();
  const [busy, setBusy] = useState(false);
  if (!user || !workspace || workspace.role === 'owner') return null;

  const leave = async () => {
    if (!guardPendingSales(user.uid, ar)) return;
    const ok = window.confirm(ar
      ? `مغادرة «${workspace.storeName || 'المتجر'}»؟ ستعود إلى حسابك الخاص ولن ترى بيانات هذا المتجر.`
      : `Leave "${workspace.storeName || 'the store'}"? You return to your own account and no longer see this store's data.`);
    if (!ok) return;
    setBusy(true);
    try {
      await switchStore(user.uid, leaveStore);
    } catch (error) {
      toast.error(teamErrorMessage(error, ar));
      setBusy(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-5 sm:space-y-6" dir={ar ? 'rtl' : 'ltr'}>
      <SectionHeading
        icon={<Store size={20} />}
        title={ar ? 'حسابي في المتجر' : 'My store account'}
        subtitle={ar ? 'بيانات المتجر الذي تعمل فيه الآن.' : 'The store this account currently works in.'}
      />

      <div className={`${surface} p-4 sm:p-5 space-y-4`}>
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 text-sm">
          <div className="rounded-xl bg-slate-50/80 dark:bg-white/[0.03] px-3.5 py-3">
            <dt className="text-[11px] font-bold text-slate-500">{ar ? 'المتجر' : 'Store'}</dt>
            <dd className="font-black text-slate-900 dark:text-white mt-1 break-words">{workspace.storeName || '—'}</dd>
          </div>
          <div className="rounded-xl bg-slate-50/80 dark:bg-white/[0.03] px-3.5 py-3">
            <dt className="text-[11px] font-bold text-slate-500">{ar ? 'دورك' : 'Your role'}</dt>
            <dd className="font-black text-slate-900 dark:text-white mt-1">{roleLabel(workspace.role, ar)}</dd>
          </div>
          <div className="rounded-xl bg-slate-50/80 dark:bg-white/[0.03] px-3.5 py-3">
            <dt className="text-[11px] font-bold text-slate-500">{ar ? 'المالك' : 'Owner'}</dt>
            <dd className="font-black text-slate-900 dark:text-white mt-1 break-all" dir="ltr">{workspace.ownerEmail || '—'}</dd>
          </div>
          <div className="rounded-xl bg-slate-50/80 dark:bg-white/[0.03] px-3.5 py-3">
            <dt className="text-[11px] font-bold text-slate-500">{ar ? 'حسابك' : 'Your account'}</dt>
            <dd className="font-black text-slate-900 dark:text-white mt-1 break-all" dir="ltr">{user.email}</dd>
          </div>
        </dl>
        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{roleHelp(workspace.role, ar)}</p>
        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">{roleTrustNote(ar)}</p>
        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          {ar
            ? 'بيانات المتجر واشتراكه وعملته يديرها المالك. تفضيلات العرض مثل اللغة تُحفظ على هذا الجهاز فقط.'
            : 'The store data, subscription and currency are managed by the owner. Display preferences such as language are kept on this device.'}
        </p>
      </div>

      <div className="flex flex-col sm:flex-row gap-2.5">
        <button type="button" onClick={onLanguageToggle} className={quiet}>
          <span>{ar ? 'English' : 'العربية'}</span>
        </button>
        <button type="button" onClick={leave} disabled={busy} className={`${quiet} text-rose-600 dark:text-rose-400 border-rose-200/70 dark:border-rose-500/30`}>
          <LogOut size={14} />
          <span>{busy ? (ar ? 'جارٍ المغادرة…' : 'Leaving…') : (ar ? 'مغادرة المتجر' : 'Leave store')}</span>
        </button>
      </div>

      <AccountSettings language={language} />
      <SupportCenter language={language} />
    </div>
  );
}

/** Shown to an account with a pending invitation; joining hides its own books until it leaves. */
export function PendingInvites({ language }: { language: 'ar' | 'en' }) {
  const ar = language === 'ar';
  const { user, workspace } = useFirebase();
  const [busy, setBusy] = useState<string | null>(null);
  const [hidden, setHidden] = useState<string[]>([]);
  if (!user || !workspace || workspace.role !== 'owner') return null;
  const invites = workspace.invites.filter((invite) => !hidden.includes(invite.ownerId));
  if (invites.length === 0) return null;

  const accept = async (invite: WorkspaceInvite) => {
    if (!guardPendingSales(user.uid, ar)) return;
    const store = invite.storeName || invite.ownerEmail;
    const ok = window.confirm(ar
      ? `الانضمام إلى «${store}» بدور ${roleLabel(invite.role, ar)}؟\nستعمل في دفاتر ذلك المتجر وتحت اشتراكه. بيانات حسابك الحالي لا تُحذف لكنها لا تظهر حتى تغادر المتجر.`
      : `Join "${store}" as ${roleLabel(invite.role, ar)}?\nYou will work in that store's books under its subscription. Your own data is not deleted, but it stays hidden until you leave.`);
    if (!ok) return;
    setBusy(invite.ownerId);
    try {
      await switchStore(user.uid, () => acceptInvite(invite.ownerId));
    } catch (error) {
      toast.error(teamErrorMessage(error, ar));
      setBusy(null);
    }
  };

  const decline = async (invite: WorkspaceInvite) => {
    setBusy(invite.ownerId);
    try {
      await declineInvite(invite.ownerId);
      setHidden((prev) => [...prev, invite.ownerId]);
      await refreshWorkspace(user.uid);
    } catch (error) {
      toast.error(teamErrorMessage(error, ar));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="mb-5 sm:mb-6 space-y-2.5" dir={ar ? 'rtl' : 'ltr'}>
      {invites.map((invite) => (
        <div
          key={invite.ownerId}
          className={`${surface} p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-3 border-indigo-200/80 dark:border-indigo-500/25`}
        >
          <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shrink-0">
            <Mail size={16} />
          </div>
          <p className="flex-1 text-sm font-bold text-slate-800 dark:text-slate-100 min-w-0">
            {ar
              ? `دعوة للانضمام إلى «${invite.storeName || invite.ownerEmail}» بدور ${roleLabel(invite.role, ar)}.`
              : `Invitation to join "${invite.storeName || invite.ownerEmail}" as ${roleLabel(invite.role, ar)}.`}
            {invite.ownerEmail ? (
              <span className="block text-xs font-medium text-slate-500 mt-0.5 truncate" dir="ltr">{invite.ownerEmail}</span>
            ) : null}
          </p>
          <div className="flex gap-2 w-full sm:w-auto">
            <button type="button" disabled={busy !== null} onClick={() => void accept(invite)} className={`${primary} flex-1 sm:flex-none`}>
              {busy === invite.ownerId ? (ar ? 'جارٍ…' : 'Working…') : (ar ? 'قبول' : 'Accept')}
            </button>
            <button type="button" disabled={busy !== null} onClick={() => void decline(invite)} className={`${quiet} flex-1 sm:flex-none`}>
              {ar ? 'رفض' : 'Decline'}
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
