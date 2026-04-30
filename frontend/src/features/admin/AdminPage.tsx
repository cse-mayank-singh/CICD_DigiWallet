import { useState, useEffect, useCallback, ChangeEvent } from 'react';
import { Users, Shield, AlertTriangle, TrendingUp, Search, Check, X, RefreshCw, Plus, Eye, Activity, ChevronLeft, ChevronRight, Zap, BarChart3, UserCheck, Package } from 'lucide-react';
import { adminApi } from '../../core/api';
import { StatCard, StatusBadge, LoadingPage, Modal, EmptyState } from '../../shared/components/UI';
import { toast } from '../../shared/components/Toast';
import { useNotifications } from '../../store/NotificationContext';
import { useDebounce } from '../../shared/hooks/useDebounce';
import { useAuth } from '../../store/AuthContext';

function fmt(n: number | undefined | null): string {
  return Number(n || 0).toLocaleString();
}

interface AdminStats {
  totalUsers?: number;
  activeUsers?: number;
  blockedUsers?: number;
  kycPending?: number;
  newUsersToday?: number;
  newUsersThisWeek?: number;
  kycApproved?: number;
  kycRejected?: number;
}

interface AdminUser {
  id: number;
  name?: string;
  email?: string;
  role?: string;
  status?: string;
  kycStatus?: string;
}

interface KycItem {
  id?: number;
  kycId?: number;
  userId?: number;
  userName?: string;
  userEmail?: string;
  docType?: string;
  docNumber?: string;
  docFilePath?: string;
}

interface CatalogItem {
  id?: number;
  name: string;
  description?: string;
  type: string;
  pointsRequired: number;
  stock?: number;
  cashbackAmount?: number;
  activeFrom?: string;
  activeUntil?: string;
  active?: boolean;
}

interface CatalogForm {
  id?: number | null;
  name: string;
  description: string;
  pointsRequired: string;
  type: string;
  stock: string;
  cashbackAmount: string;
  activeFrom: string;
  activeUntil: string;
}

type TabId = 'dashboard' | 'users' | 'kyc' | 'catalog';

// Mini bar chart component for dashboard
function MiniBarChart({ values, color }: { values: number[]; color: string }) {
  const max = Math.max(...values, 1);
  return (
    <div className="flex items-end gap-0.5 h-8">
      {values.map((v, i) => (
        <div
          key={i}
          className="flex-1 rounded-sm transition-all"
          style={{
            height: `${(v / max) * 100}%`,
            background: color,
            opacity: i === values.length - 1 ? 1 : 0.4 + (i / values.length) * 0.6,
          }}
        />
      ))}
    </div>
  );
}

// KYC donut-like ring chart
function RingChart({ approved, rejected, pending }: { approved: number; rejected: number; pending: number }) {
  const total = approved + rejected + pending || 1;
  const approvedPct = (approved / total) * 100;
  const rejectedPct = (rejected / total) * 100;
  const pendingPct = (pending / total) * 100;

  const r = 40;
  const circ = 2 * Math.PI * r;
  const approvedDash = (approvedPct / 100) * circ;
  const rejectedDash = (rejectedPct / 100) * circ;
  const pendingDash = (pendingPct / 100) * circ;
  const approvedOffset = 0;
  const rejectedOffset = -approvedDash;
  const pendingOffset = -(approvedDash + rejectedDash);

  return (
    <div className="flex items-center gap-6">
      <svg width="100" height="100" viewBox="0 0 100 100" style={{ transform: 'rotate(-90deg)' }}>
        <circle cx="50" cy="50" r={r} fill="none" stroke="#1e293b" strokeWidth="12" />
        <circle cx="50" cy="50" r={r} fill="none" stroke="#10b981" strokeWidth="12"
          strokeDasharray={`${approvedDash} ${circ - approvedDash}`}
          strokeDashoffset={approvedOffset} strokeLinecap="butt" />
        <circle cx="50" cy="50" r={r} fill="none" stroke="#ef4444" strokeWidth="12"
          strokeDasharray={`${rejectedDash} ${circ - rejectedDash}`}
          strokeDashoffset={rejectedOffset} strokeLinecap="butt" />
        <circle cx="50" cy="50" r={r} fill="none" stroke="#f59e0b" strokeWidth="12"
          strokeDasharray={`${pendingDash} ${circ - pendingDash}`}
          strokeDashoffset={pendingOffset} strokeLinecap="butt" />
      </svg>
      <div className="space-y-1.5 text-xs">
        <div className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block"/><span className="text-slate-400">Approved</span><span className="text-white font-mono font-bold ml-1">{approved}</span></div>
        <div className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full bg-red-500 inline-block"/><span className="text-slate-400">Rejected</span><span className="text-white font-mono font-bold ml-1">{rejected}</span></div>
        <div className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block"/><span className="text-slate-400">Pending</span><span className="text-white font-mono font-bold ml-1">{pending}</span></div>
      </div>
    </div>
  );
}

export default function AdminPage() {
  const { user } = useAuth();
  const { addNotification } = useNotifications();
  const [tab, setTab] = useState<TabId>('dashboard');
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [kycQueue, setKycQueue] = useState<KycItem[]>([]);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 500);
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [addCatalogModal, setAddCatalogModal] = useState(false);
  const [catalogForm, setCatalogForm] = useState<CatalogForm>({
    name: '', description: '', pointsRequired: '', type: 'CASHBACK', stock: '', cashbackAmount: '', activeFrom: '', activeUntil: ''
  });
  const [rejectModal, setRejectModal] = useState<number | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApi.dashboard();
      setStats(res.data.data);
    } catch { toast.error('Failed to load dashboard stats'); }
    finally { setLoading(false); }
  }, []);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      let res;
      if (debouncedSearch) {
        res = await adminApi.searchUsers(debouncedSearch, page, 15);
      } else {
        res = await adminApi.listUsers({ page, size: 15 });
      }
      setUsers(res.data.data?.content || []);
      setTotalPages(res.data.data?.totalPages || 1);
    } catch { toast.error('Failed to load users'); }
    finally { setLoading(false); }
  }, [debouncedSearch, page]);

  const loadKyc = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApi.pendingKyc();
      setKycQueue(res.data?.data.content || res.data || []);
    } catch { toast.error('Failed to load KYC queue'); }
    finally { setLoading(false); }
  }, []);

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApi.adminCatalog();
      setCatalog(res.data.data || []);
    } catch { toast.error('Failed to load catalog'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => {
    if (tab === 'dashboard') loadDashboard();
    else if (tab === 'users') loadUsers();
    else if (tab === 'kyc') loadKyc();
    else if (tab === 'catalog') loadCatalog();
  }, [tab, loadDashboard, loadUsers, loadKyc, loadCatalog]);

  const blockUser = async (userId: number, isBlocked: boolean) => {
    try {
      if (isBlocked) await adminApi.unblockUser(userId);
      else await adminApi.blockUser(userId);
      toast.success(`User ${isBlocked ? 'unblocked' : 'blocked'}`);
      addNotification({ title: 'User Updated', message: `User #${userId} ${isBlocked ? 'unblocked' : 'blocked'}`, type: 'info' });
      loadUsers();
    } catch (err: any) { toast.error(err.response?.data?.message || 'Action failed'); }
  };

  const changeRole = async (userId: number, newRole: string) => {
    try {
      await adminApi.changeRole(userId, newRole);
      toast.success(`Role changed to ${newRole}`);
      loadUsers();
    } catch (err: any) { toast.error(err.response?.data?.message || 'Action failed'); }
  };

  const approveKyc = async (kycId: number) => {
    try {
      await adminApi.approveKycById(kycId);
      toast.success('KYC approved');
      addNotification({ title: 'KYC Approved', message: `KYC #${kycId} approved`, type: 'success' });
      loadKyc();
    } catch (err: any) { toast.error(err.response?.data?.message || 'Approval failed'); }
  };

  const rejectKyc = async (kycId: number, reason: string) => {
    try {
      await adminApi.rejectKycById(kycId, reason);
      toast.success('KYC rejected');
      setRejectModal(null);
      loadKyc();
    } catch (err: any) { toast.error(err.response?.data?.message || 'Rejection failed'); }
  };

  const openAddCatalog = () => {
    setCatalogForm({ name: '', description: '', pointsRequired: '', type: 'CASHBACK', stock: '', cashbackAmount: '', activeFrom: '', activeUntil: '', id: null });
    setAddCatalogModal(true);
  };

  const openEditCatalog = (item: CatalogItem) => {
    setCatalogForm({
      id: item.id,
      name: item.name || '',
      description: item.description || '',
      pointsRequired: String(item.pointsRequired || ''),
      type: item.type || 'CASHBACK',
      stock: item.stock ? String(item.stock) : '',
      cashbackAmount: item.cashbackAmount ? String(item.cashbackAmount) : '',
      activeFrom: item.activeFrom ? item.activeFrom.slice(0, 16) : '',
      activeUntil: item.activeUntil ? item.activeUntil.slice(0, 16) : '',
    });
    setAddCatalogModal(true);
  };

  const addCatalogItem = async () => {
    try {
      const payload = {
        ...catalogForm,
        pointsRequired: Number(catalogForm.pointsRequired),
        stock: Number(catalogForm.stock),
        cashbackAmount: Number(catalogForm.cashbackAmount) || 0,
        activeFrom: catalogForm.activeFrom ? new Date(catalogForm.activeFrom).toISOString() : null,
        activeUntil: catalogForm.activeUntil ? new Date(catalogForm.activeUntil).toISOString() : null,
      };
      if (catalogForm.id) {
        await adminApi.updateCatalogItem(catalogForm.id, payload);
        toast.success('Catalog item updated!');
      } else {
        await adminApi.addCatalogItem(payload);
        toast.success('Catalog item added!');
      }
      setAddCatalogModal(false);
      loadCatalog();
    } catch (err: any) { toast.error(err.response?.data?.message || 'Failed to save item'); }
  };

  const deleteCatalogItem = async (id: number) => {
    if (!window.confirm('Are you sure you want to delete this catalog item?')) return;
    try {
      await adminApi.deleteCatalogItem(id);
      toast.success('Catalog item deleted!');
      loadCatalog();
    } catch (err: any) { toast.error(err.response?.data?.message || 'Failed to delete item'); }
  };

  const refreshCurrent = () => {
    if (tab === 'dashboard') loadDashboard();
    else if (tab === 'users') loadUsers();
    else if (tab === 'kyc') loadKyc();
    else if (tab === 'catalog') loadCatalog();
  };

  const TABS: { id: TabId; label: string; icon: React.ElementType }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: BarChart3 },
    { id: 'users', label: 'Users', icon: Users },
    { id: 'kyc', label: 'KYC Queue', icon: UserCheck },
    { id: 'catalog', label: 'Catalog', icon: Package },
  ];

  const currentUserId = user?.id;

  // Simulated sparkline data based on stats
  const userSparkline = [40, 55, 48, 62, 70, 65, 80, 72, 90, 85, 95, fmt(stats?.totalUsers) ? Number(stats?.totalUsers) % 100 : 100];
  const activeSparkline = [30, 42, 38, 55, 60, 58, 70, 65, 78, 80, 85, 90];

  return (
    <div style={{ fontFamily: "'JetBrains Mono', 'Fira Code', monospace" }} className="min-h-screen">
      {/* Header */}
      <div className="flex items-center justify-between mb-8">
        <div className="flex items-center gap-4">
          <div className="w-10 h-10 rounded-xl bg-violet-600 flex items-center justify-center shadow-lg shadow-violet-500/30">
            <Shield className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-white tracking-tight">Admin Control Center</h1>
            <p className="text-xs text-slate-500 mt-0.5 font-sans">System management & analytics</p>
          </div>
        </div>
        <button
          onClick={refreshCurrent}
          className="flex items-center gap-2 text-xs text-slate-400 hover:text-white bg-slate-800/60 hover:bg-slate-700/60 border border-slate-700 hover:border-slate-500 px-3 py-2 rounded-lg transition-all"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh
        </button>
      </div>

      {/* Tab Navigation */}
      <div className="flex gap-1 mb-8 bg-slate-900/80 border border-slate-800 p-1 rounded-xl w-fit">
        {TABS.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              onClick={() => { setTab(t.id); setPage(0); }}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-all ${
                tab === t.id
                  ? 'bg-violet-600 text-white shadow-lg shadow-violet-500/20'
                  : 'text-slate-500 hover:text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* ─── DASHBOARD TAB ─── */}
      {tab === 'dashboard' && (
        loading ? <LoadingPage /> : stats ? (
          <div className="space-y-6">
            {/* Top stat cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                { label: 'Total Users', value: fmt(stats.totalUsers), icon: Users, accent: '#8b5cf6', spark: userSparkline, delta: `+${fmt(stats.newUsersToday)} today` },
                { label: 'Active Users', value: fmt(stats.activeUsers), icon: Activity, accent: '#10b981', spark: activeSparkline, delta: 'Currently active' },
                { label: 'Blocked', value: fmt(stats.blockedUsers), icon: AlertTriangle, accent: '#ef4444', spark: [2,1,3,2,4,3,2,4,3,2,3,Number(stats.blockedUsers)%10||3], delta: 'Restricted accounts' },
                { label: 'New This Week', value: fmt(stats.newUsersThisWeek), icon: TrendingUp, accent: '#f59e0b', spark: [5,8,6,9,7,10,8,12,10,13,11,Number(stats.newUsersThisWeek)%20||15], delta: `+${fmt(stats.newUsersToday)} today` },
              ].map(({ label, value, icon: Icon, accent, spark, delta }) => (
                <div
                  key={label}
                  className="relative bg-slate-900/80 border border-slate-800 rounded-2xl p-5 overflow-hidden group hover:border-slate-600 transition-all"
                >
                  <div className="absolute inset-0 opacity-0 group-hover:opacity-5 transition-opacity rounded-2xl" style={{ background: accent }} />
                  <div className="flex items-start justify-between mb-3">
                    <div className="w-9 h-9 rounded-xl flex items-center justify-center" style={{ background: `${accent}20` }}>
                      <Icon className="w-4 h-4" style={{ color: accent }} />
                    </div>
                    <span className="text-xs px-2 py-0.5 rounded-md" style={{ background: `${accent}15`, color: accent }}>{delta}</span>
                  </div>
                  <div className="text-2xl font-bold text-white font-mono mb-1">{value}</div>
                  <div className="text-xs text-slate-500 mb-3 font-sans">{label}</div>
                  <MiniBarChart values={spark} color={accent} />
                </div>
              ))}
            </div>

            {/* KYC Analytics + User Split */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* KYC Donut */}
              <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6">
                <div className="flex items-center gap-2 mb-5">
                  <Shield className="w-4 h-4 text-violet-400" />
                  <h3 className="text-sm font-bold text-white">KYC Overview</h3>
                </div>
                <RingChart
                  approved={stats.kycApproved || 0}
                  rejected={stats.kycRejected || 0}
                  pending={stats.kycPending || 0}
                />
              </div>

              {/* User Growth visual */}
              <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6">
                <div className="flex items-center gap-2 mb-5">
                  <TrendingUp className="w-4 h-4 text-emerald-400" />
                  <h3 className="text-sm font-bold text-white">User Acquisition</h3>
                </div>
                <div className="space-y-3">
                  {[
                    { label: 'Total Registered', value: stats.totalUsers || 0, color: '#8b5cf6', max: stats.totalUsers || 1 },
                    { label: 'Active Users', value: stats.activeUsers || 0, color: '#10b981', max: stats.totalUsers || 1 },
                    { label: 'Blocked Users', value: stats.blockedUsers || 0, color: '#ef4444', max: stats.totalUsers || 1 },
                  ].map(({ label, value, color, max }) => (
                    <div key={label}>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-slate-400 font-sans">{label}</span>
                        <span className="text-white font-mono font-bold">{fmt(value)}</span>
                      </div>
                      <div className="h-2 bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-700"
                          style={{ width: `${Math.min(100, (value / max) * 100)}%`, background: color }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        ) : null
      )}

      {/* ─── USERS TAB ─── */}
      {tab === 'users' && (
        <div className="space-y-4">
          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
            <input
              className="w-full bg-slate-900/80 border border-slate-800 focus:border-violet-500 text-white text-sm pl-10 pr-4 py-2.5 rounded-xl outline-none transition-all placeholder:text-slate-600 font-sans"
              placeholder="Search name, email, phone…"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(0); }}
            />
          </div>

          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl overflow-hidden">
            {loading ? <LoadingPage /> : users.length === 0 ? (
              <EmptyState icon={Users} title="No users found" />
            ) : (
              <>
                {/* Desktop table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-slate-800 text-xs text-slate-600 uppercase tracking-widest">
                        <th className="text-left px-5 py-3.5 font-semibold">User</th>
                        <th className="text-left px-5 py-3.5 font-semibold">Role</th>
                        <th className="text-center px-5 py-3.5 font-semibold">Status</th>
                        <th className="text-center px-5 py-3.5 font-semibold">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {users.map((u) => (() => {
                        const isSelf = u.id === currentUserId;
                        const initials = (u.name || 'U')[0].toUpperCase();
                        const colors = ['from-violet-500 to-fuchsia-500', 'from-cyan-500 to-blue-500', 'from-emerald-500 to-teal-500', 'from-orange-500 to-pink-500'];
                        const colorClass = colors[u.id % colors.length];
                        return (
                          <tr key={u.id} className="border-b border-slate-800/60 hover:bg-slate-800/30 transition-colors group">
                            <td className="px-5 py-4">
                              <div className="flex items-center gap-3">
                                <div className={`w-8 h-8 rounded-lg bg-gradient-to-br ${colorClass} text-white font-bold text-xs flex items-center justify-center shadow-sm`}>
                                  {initials}
                                </div>
                                <div>
                                  <div className="font-semibold text-white text-xs">{u.name}</div>
                                  <div className="text-xs text-slate-500 font-sans">{u.email}</div>
                                </div>
                                {isSelf && <span className="text-[10px] px-2 py-0.5 bg-violet-900/40 text-violet-400 border border-violet-800 rounded-md font-mono">YOU</span>}
                              </div>
                            </td>
                            <td className="px-5 py-4">
                              <select
                                className="bg-slate-800 border border-slate-700 focus:border-violet-500 text-white text-xs py-1.5 px-2.5 rounded-lg outline-none disabled:opacity-50 disabled:cursor-not-allowed font-mono"
                                value={u.role || 'USER'}
                                disabled={isSelf}
                                title={isSelf ? 'You cannot change your own role' : undefined}
                                onChange={(e: ChangeEvent<HTMLSelectElement>) => changeRole(u.id, e.target.value)}
                              >
                                {['USER', 'ADMIN', 'MERCHANT'].map((r) => (
                                  <option key={r} value={r}>{r}</option>
                                ))}
                              </select>
                            </td>
                            <td className="px-5 py-4 text-center">
                              <span className={`inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-lg font-mono font-semibold ${
                                u.status === 'BLOCKED'
                                  ? 'bg-red-900/30 text-red-400 border border-red-900'
                                  : 'bg-emerald-900/30 text-emerald-400 border border-emerald-900'
                              }`}>
                                <span className={`w-1.5 h-1.5 rounded-full ${u.status === 'BLOCKED' ? 'bg-red-400' : 'bg-emerald-400'}`} />
                                {u.status || 'ACTIVE'}
                              </span>
                            </td>
                            <td className="px-5 py-4">
                              <div className="flex justify-center">
                                <button
                                  className={`text-xs px-3.5 py-1.5 rounded-lg font-semibold transition-all font-mono ${
                                    isSelf ? 'bg-slate-800 text-slate-600 cursor-not-allowed' :
                                    u.status === 'BLOCKED'
                                      ? 'bg-emerald-900/40 text-emerald-400 border border-emerald-900 hover:bg-emerald-900/70'
                                      : 'bg-red-900/40 text-red-400 border border-red-900 hover:bg-red-900/70'
                                  }`}
                                  disabled={isSelf}
                                  onClick={() => blockUser(u.id, u.status === 'BLOCKED')}
                                >
                                  {isSelf ? 'Protected' : u.status === 'BLOCKED' ? 'Unblock' : 'Block'}
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })())}
                    </tbody>
                  </table>
                </div>

                {/* Mobile cards */}
                <div className="md:hidden divide-y divide-slate-800">
                  {users.map((u) => {
                    const isSelf = u.id === currentUserId;
                    return (
                      <div key={u.id} className="p-4 space-y-3">
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-violet-500 to-fuchsia-500 text-white font-bold flex items-center justify-center text-sm">
                            {(u.name || 'U')[0].toUpperCase()}
                          </div>
                          <div className="flex-1">
                            <div className="font-semibold text-white text-sm">{u.name}</div>
                            <div className="text-xs text-slate-500">{u.email}</div>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-2 items-center">
                          <StatusBadge status={u.status || 'ACTIVE'} />
                          <select
                            className="bg-slate-800 border border-slate-700 text-white text-xs py-1 px-2 rounded-lg outline-none disabled:opacity-50 font-mono"
                            value={u.role || 'USER'}
                            disabled={isSelf}
                            onChange={(e: ChangeEvent<HTMLSelectElement>) => changeRole(u.id, e.target.value)}
                          >
                            {['USER', 'ADMIN', 'MERCHANT'].map((r) => <option key={r}>{r}</option>)}
                          </select>
                          <button
                            className={`text-xs px-3 py-1 rounded-lg font-semibold font-mono ${
                              isSelf ? 'bg-slate-800 text-slate-600 cursor-not-allowed' :
                              u.status === 'BLOCKED' ? 'bg-emerald-900/40 text-emerald-400' : 'bg-red-900/40 text-red-400'
                            }`}
                            disabled={isSelf}
                            onClick={() => blockUser(u.id, u.status === 'BLOCKED')}
                          >
                            {isSelf ? 'Protected' : u.status === 'BLOCKED' ? 'Unblock' : 'Block'}
                          </button>
                        </div>
                        {isSelf && <p className="text-xs text-slate-600 font-sans">Your admin account cannot be modified.</p>}
                      </div>
                    );
                  })}
                </div>

                {totalPages > 1 && (
                  <div className="flex items-center justify-between px-5 py-3.5 border-t border-slate-800">
                    <span className="text-xs text-slate-500 font-sans">Page <span className="text-white font-mono">{page + 1}</span> / <span className="text-white font-mono">{totalPages}</span></span>
                    <div className="flex gap-2">
                      <button
                        className="flex items-center gap-1 text-xs bg-slate-800 border border-slate-700 hover:border-slate-500 text-slate-300 px-3 py-1.5 rounded-lg transition-all disabled:opacity-40"
                        disabled={page === 0}
                        onClick={() => setPage((p) => p - 1)}
                      >
                        <ChevronLeft className="w-3 h-3" /> Prev
                      </button>
                      <button
                        className="flex items-center gap-1 text-xs bg-slate-800 border border-slate-700 hover:border-slate-500 text-slate-300 px-3 py-1.5 rounded-lg transition-all disabled:opacity-40"
                        disabled={page >= totalPages - 1}
                        onClick={() => setPage((p) => p + 1)}
                      >
                        Next <ChevronRight className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* ─── KYC TAB ─── */}
      {tab === 'kyc' && (
        loading ? <LoadingPage /> : kycQueue.length === 0 ? (
          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-16 text-center">
            <div className="w-16 h-16 bg-emerald-900/30 border border-emerald-800 rounded-2xl flex items-center justify-center mx-auto mb-4">
              <Shield className="w-8 h-8 text-emerald-500" />
            </div>
            <p className="text-white font-semibold mb-1">All Clear</p>
            <p className="text-slate-500 text-sm font-sans">No pending KYC submissions</p>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center gap-2 mb-2">
              <div className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
              <span className="text-xs text-slate-400 font-sans">{kycQueue.length} submission{kycQueue.length !== 1 ? 's' : ''} awaiting review</span>
            </div>
            {kycQueue.map((k) => {
              const kycId = k.kycId ?? k.id ?? 0;
              return (
                <div key={kycId} className="bg-slate-900/80 border border-slate-800 hover:border-slate-600 rounded-2xl p-5 flex flex-wrap items-center gap-4 transition-all group">
                  <div className="w-10 h-10 rounded-xl bg-amber-900/30 border border-amber-800 flex items-center justify-center shrink-0">
                    <UserCheck className="w-5 h-5 text-amber-400" />
                  </div>
                  <div className="flex-1 min-w-48">
                    <div className="font-bold text-white text-sm">{k.userName || `User #${k.userId}`}</div>
                    <div className="text-xs text-slate-500 font-sans">{k.userEmail}</div>
                    <div className="mt-2 flex items-center gap-3 text-xs text-slate-500">
                      <span className="font-mono">Doc: <span className="text-slate-300">{k.docType}</span></span>
                      <span className="font-mono">#{k.docNumber}</span>
                      {k.docFilePath && (
                        <a href={k.docFilePath} target="_blank" rel="noreferrer"
                          className="flex items-center gap-1 text-violet-400 hover:text-violet-300 transition-colors font-sans">
                          <Eye className="w-3 h-3" /> View Doc
                        </a>
                      )}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-emerald-900/40 text-emerald-400 border border-emerald-800 hover:bg-emerald-900/70 transition-all"
                      onClick={() => approveKyc(kycId)}
                    >
                      <Check className="w-3.5 h-3.5" /> Approve
                    </button>
                    <button
                      className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-red-900/40 text-red-400 border border-red-800 hover:bg-red-900/70 transition-all"
                      onClick={() => setRejectModal(kycId)}
                    >
                      <X className="w-3.5 h-3.5" /> Reject
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )
      )}

      {/* ─── CATALOG TAB ─── */}
      {tab === 'catalog' && (
        <div className="space-y-4">
          <button
            className="flex items-center gap-2 text-xs bg-violet-600 hover:bg-violet-700 text-white px-4 py-2.5 rounded-xl transition-all font-semibold shadow-lg shadow-violet-500/20"
            onClick={openAddCatalog}
          >
            <Plus className="w-3.5 h-3.5" /> Add Catalog Item
          </button>

          {loading ? <LoadingPage /> : catalog.length === 0 ? (
            <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-12 text-center">
              <Package className="w-10 h-10 text-slate-600 mx-auto mb-3" />
              <p className="text-slate-400 text-sm font-sans">No catalog items yet. Add items to populate the rewards catalog.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {catalog.map((ci) => {
                const typeColors: Record<string, { bg: string; text: string; border: string }> = {
                  CASHBACK: { bg: 'bg-amber-900/30', text: 'text-amber-400', border: 'border-amber-800' },
                  COUPON: { bg: 'bg-blue-900/30', text: 'text-blue-400', border: 'border-blue-800' },
                  VOUCHER: { bg: 'bg-pink-900/30', text: 'text-pink-400', border: 'border-pink-800' },
                };
                const tc = typeColors[ci.type] || typeColors.CASHBACK;
                return (
                  <div key={ci.id} className="bg-slate-900/80 border border-slate-800 hover:border-slate-600 rounded-2xl p-5 flex flex-col gap-3 transition-all group">
                    <div className="flex justify-between items-start">
                      <div>
                        <div className="font-bold text-white text-sm">{ci.name}</div>
                        <span className={`inline-block text-[10px] px-2 py-0.5 rounded-md font-mono font-bold mt-1 ${tc.bg} ${tc.text} border ${tc.border}`}>
                          {ci.type}
                        </span>
                      </div>
                      <div className="text-right">
                        <div className="text-lg font-bold text-violet-400 font-mono">{ci.pointsRequired}</div>
                        <div className="text-[10px] text-slate-500">pts required</div>
                      </div>
                    </div>

                    <div className="text-xs text-slate-500 font-sans flex-1">{ci.description}</div>

                    <div className="text-xs space-y-1 font-mono">
                      {ci.stock !== undefined && <div className="text-emerald-400">{ci.stock} in stock</div>}
                      {ci.cashbackAmount !== undefined && ci.cashbackAmount > 0 && <div className="text-emerald-400">₹{ci.cashbackAmount} cashback</div>}
                      {ci.activeFrom && <div className="text-slate-500">From: {new Date(ci.activeFrom).toLocaleString()}</div>}
                      {ci.activeUntil && <div className="text-slate-500">Until: {new Date(ci.activeUntil).toLocaleString()}</div>}
                    </div>

                    <div className="flex items-center justify-between pt-3 border-t border-slate-800">
                      <span className={`text-[10px] px-2 py-0.5 rounded-md font-mono font-bold ${ci.active !== false ? 'bg-emerald-900/30 text-emerald-400 border border-emerald-900' : 'bg-red-900/30 text-red-400 border border-red-900'}`}>
                        {ci.active !== false ? '● ACTIVE' : '○ INACTIVE'}
                      </span>
                      <div className="flex gap-2">
                        <button className="text-xs text-slate-400 hover:text-white px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 transition-all" onClick={() => openEditCatalog(ci)}>Edit</button>
                        <button className="text-xs text-red-400 hover:text-red-300 px-3 py-1.5 rounded-lg bg-red-900/20 hover:bg-red-900/40 transition-all" onClick={() => ci.id && deleteCatalogItem(ci.id)}>Delete</button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Reject KYC Modal */}
      <Modal open={!!rejectModal} onClose={() => setRejectModal(null)} title="Reject KYC Submission" size="sm">
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-400 mb-2 uppercase tracking-wider">Rejection Reason</label>
            <textarea
              className="w-full bg-slate-800 border border-slate-700 focus:border-red-500 text-white text-sm px-4 py-3 rounded-xl outline-none resize-none placeholder:text-slate-600 font-sans transition-colors"
              rows={3}
              placeholder="State the reason for rejection…"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
            />
          </div>
          <div className="flex gap-3">
            <button className="flex-1 text-sm py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-slate-300 hover:bg-slate-700 transition-all" onClick={() => setRejectModal(null)}>Cancel</button>
            <button
              className="flex-1 text-sm py-2.5 rounded-xl bg-red-900/50 border border-red-800 text-red-400 hover:bg-red-900/70 transition-all font-semibold disabled:opacity-40"
              onClick={() => rejectModal && rejectKyc(rejectModal, rejectReason)}
              disabled={!rejectReason}
            >
              Reject KYC
            </button>
          </div>
        </div>
      </Modal>

      {/* Add/Edit Catalog Modal */}
      <Modal open={addCatalogModal} onClose={() => setAddCatalogModal(false)} title={catalogForm.id ? "Edit Reward Item" : "Add Reward Item"} size="lg">
        <div className="grid grid-cols-2 gap-4">
          {[
            { label: 'Name', key: 'name' as keyof CatalogForm, placeholder: 'e.g. 10% Cashback' },
            { label: 'Points Required', key: 'pointsRequired' as keyof CatalogForm, inputType: 'number', placeholder: '100' },
            { label: 'Stock', key: 'stock' as keyof CatalogForm, inputType: 'number', placeholder: '50' },
            { label: 'Cashback Amount (₹)', key: 'cashbackAmount' as keyof CatalogForm, inputType: 'number', placeholder: '0' },
            { label: 'Active From', key: 'activeFrom' as keyof CatalogForm, inputType: 'datetime-local', placeholder: '' },
            { label: 'Active Until', key: 'activeUntil' as keyof CatalogForm, inputType: 'datetime-local', placeholder: '' },
          ].map(({ label, key, inputType, placeholder }) => (
            <div key={key}>
              <label className="block text-xs font-semibold text-slate-400 mb-1.5 uppercase tracking-wider">{label}</label>
              <input
                type={inputType || 'text'}
                className="w-full bg-slate-800 border border-slate-700 focus:border-violet-500 text-white text-sm px-3 py-2.5 rounded-xl outline-none placeholder:text-slate-600 font-sans transition-colors"
                placeholder={placeholder}
                value={catalogForm[key] || ''}
                onChange={(e) => setCatalogForm({ ...catalogForm, [key]: e.target.value })}
              />
            </div>
          ))}
          <div className="col-span-2">
            <label className="block text-xs font-semibold text-slate-400 mb-1.5 uppercase tracking-wider">Type</label>
            <select
              className="w-full bg-slate-800 border border-slate-700 focus:border-violet-500 text-white text-sm px-3 py-2.5 rounded-xl outline-none font-mono"
              value={catalogForm.type}
              onChange={(e) => setCatalogForm({ ...catalogForm, type: e.target.value })}
            >
              {['CASHBACK', 'COUPON', 'VOUCHER'].map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          </div>
          <div className="col-span-2">
            <label className="block text-xs font-semibold text-slate-400 mb-1.5 uppercase tracking-wider">Description</label>
            <input
              className="w-full bg-slate-800 border border-slate-700 focus:border-violet-500 text-white text-sm px-3 py-2.5 rounded-xl outline-none placeholder:text-slate-600 font-sans transition-colors"
              placeholder="Short description of the reward"
              value={catalogForm.description}
              onChange={(e) => setCatalogForm({ ...catalogForm, description: e.target.value })}
            />
          </div>
        </div>
        <div className="flex gap-3 mt-5">
          <button className="flex-1 text-sm py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-slate-300 hover:bg-slate-700 transition-all" onClick={() => setAddCatalogModal(false)}>Cancel</button>
          <button className="flex-1 text-sm py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white transition-all font-semibold shadow-lg shadow-violet-500/20" onClick={addCatalogItem}>
            {catalogForm.id ? 'Save Changes' : 'Add Item'}
          </button>
        </div>
      </Modal>
    </div>
  );
}
