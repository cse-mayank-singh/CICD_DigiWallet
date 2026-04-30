import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Wallet, Plus, ArrowDownLeft, Download, RefreshCw,
  CheckCircle, XCircle, Loader, ArrowUpLeft, Eye, EyeOff,
  CreditCard, Calendar, ChevronLeft, ChevronRight,
  FileText, TrendingDown, TrendingUp, Banknote, ArrowRight
} from 'lucide-react';
import { walletApi, userApi } from '../../core/api';
import { Modal, StatusBadge, LoadingPage, EmptyState } from '../../shared/components/UI';
import { toast } from '../../shared/components/Toast';
import { useNotifications } from '../../store/NotificationContext';
import { useAuth } from '../../store/AuthContext';
import NoWalletBanner from '../../shared/components/NoWalletBanner';

function isWalletNotFound(err: unknown): boolean {
  const e = err as any;
  const status: number = e?.response?.status;
  const msg: string = (e?.response?.data?.message || '').toLowerCase();
  return (
    status === 404 ||
    msg.includes('wallet not found') ||
    msg.includes('wallet does not exist') ||
    msg.includes('no wallet') ||
    msg.includes('wallet not activated') ||
    msg.includes('wallet inactive')
  );
}

type KycStatus = 'NOT_SUBMITTED' | 'PENDING' | 'REJECTED' | 'APPROVED' | null;

declare global {
  interface Window { Razorpay: any; }
}

function fmt(a: number | string | undefined | null): string {
  return `₹${Number(a || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;
}
function fmtDate(d?: string | null): string {
  return d ? new Date(d).toLocaleString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  }) : '—';
}
function fmtDateShort(d?: string | null): string {
  return d ? new Date(d).toLocaleString('en-IN', {
    day: '2-digit', month: 'short',
  }) : '—';
}

function loadRazorpayScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (window.Razorpay) return resolve(true);
    const existing = document.querySelector<HTMLScriptElement>('script[src="https://checkout.razorpay.com/v1/checkout.js"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(true));
      existing.addEventListener('error', () => resolve(false));
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.crossOrigin = 'anonymous';
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

type PayStatus = 'idle' | 'creatingOrder' | 'paying' | 'verifying' | 'success' | 'failed';

interface Balance { balance: number; status?: string; lastUpdated?: string; }
interface LedgerEntry { id: number; type: string; amount: number; description?: string; referenceId?: string; createdAt?: string; }

// Mini area-chart sparkline using SVG
function Sparkline({ entries }: { entries: LedgerEntry[] }) {
  if (entries.length === 0) return null;
  const credits = entries.filter(e => e.type === 'CREDIT').slice(0, 12).reverse();
  const debits = entries.filter(e => e.type === 'DEBIT').slice(0, 12).reverse();

  // Running balance simulation
  let running = 0;
  const points = entries.slice().reverse().slice(0, 14).map(e => {
    running += e.type === 'CREDIT' ? e.amount : -e.amount;
    return running;
  });

  const min = Math.min(...points, 0);
  const max = Math.max(...points, 1);
  const w = 280;
  const h = 60;
  const pts = points.map((v, i) => {
    const x = (i / Math.max(points.length - 1, 1)) * w;
    const y = h - ((v - min) / (max - min)) * h;
    return `${x},${y}`;
  }).join(' ');

  const areaPath = `M0,${h} L${pts.split(' ').map(p => p).join(' L')} L${w},${h} Z`;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-16 opacity-60" preserveAspectRatio="none">
      <defs>
        <linearGradient id="spark-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#818cf8" stopOpacity="0.4" />
          <stop offset="100%" stopColor="#818cf8" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill="url(#spark-fill)" />
      <polyline points={pts} fill="none" stroke="#818cf8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function WalletPage() {
  const { user } = useAuth();
  const { addNotification } = useNotifications();

  const [balance, setBalance] = useState<Balance | null>(null);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [walletMissing, setWalletMissing] = useState(false);
  const [kycStatus, setKycStatus] = useState<KycStatus>(null);
  const [hideBalance, setHideBalance] = useState(false);

  const [addModal, setAddModal] = useState(false);
  const [amount, setAmount] = useState('');
  const [payStatus, setPayStatus] = useState<PayStatus>('idle');
  const [lastPayment, setLastPayment] = useState<{ paymentId: string; orderId: string } | null>(null);
  const [failMsg, setFailMsg] = useState('');

  const payStatusRef = useRef<PayStatus>('idle');
  const setPayStatusSafe = (v: PayStatus | ((prev: PayStatus) => PayStatus)) => {
    const next = typeof v === 'function' ? v(payStatusRef.current) : v;
    payStatusRef.current = next;
    setPayStatus(next);
  };

  const [withdrawModal, setWithdrawModal] = useState(false);
  const [withdrawAmt, setWithdrawAmt] = useState('');
  const [withdrawLoading, setWithdrawLoading] = useState(false);

  const [stmtFrom, setStmtFrom] = useState('');
  const [stmtTo, setStmtTo] = useState('');

  const loadData = useCallback(async () => {
    try {
      const kycRes = await userApi.kycStatus().catch(() => null);
      if (kycRes) setKycStatus(kycRes.data?.data?.status ?? null);

      const [bRes, lRes] = await Promise.allSettled([
        walletApi.balance(),
        walletApi.ledger(page, 15),
      ]);

      if (bRes.status === 'rejected') {
        if (isWalletNotFound(bRes.reason)) { setWalletMissing(true); setLoading(false); return; }
        toast.error('Failed to load wallet balance');
      } else {
        setWalletMissing(false);
        setBalance(bRes.value.data.data);
      }

      if (lRes.status === 'fulfilled') {
        setLedger(lRes.value.data.content || []);
        setTotalPages(lRes.value.data.totalPages || 1);
      }
    } catch { toast.error('Failed to load wallet data'); }
    finally { setLoading(false); }
  }, [page]);

  useEffect(() => { loadData(); }, [loadData]);

  const resetAddModal = () => {
    setAddModal(false); setAmount(''); setPayStatusSafe('idle'); setLastPayment(null); setFailMsg('');
  };

  const handleAddMoney = async () => {
    const rupees = Number(amount);
    if (!rupees || rupees < 1) return toast.error('Enter a valid amount (min ₹1)');
    setPayStatusSafe('creatingOrder');
    const sdkReady = await loadRazorpayScript();
    if (!sdkReady) { toast.error('Could not load Razorpay SDK.'); setPayStatusSafe('idle'); return; }

    let order: any;
    try {
      const res = await walletApi.createOrder(rupees);
      order = res.data;
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to create payment order');
      setPayStatusSafe('idle'); return;
    }

    if (!order?.orderId) { toast.error('Invalid order received.'); setPayStatusSafe('idle'); return; }

    setPayStatusSafe('paying');
    const options = {
      key: import.meta.env.VITE_RAZORPAY_KEY,
      amount: order.amount, currency: order.currency || 'INR',
      name: 'DigiWallet', description: 'Wallet Top-up', order_id: order.orderId,
      handler: async function (response: any) {
        setPayStatusSafe('verifying');
        await verifyPayment(response);
      },
      prefill: { name: user?.fullName || '', email: user?.email || '' },
      theme: { color: '#7c3aed' },
      modal: {
        ondismiss: () => {
          if (payStatusRef.current === 'paying') { setPayStatusSafe('idle'); toast.info('Payment cancelled'); }
        },
      },
    };

    const rzp = new window.Razorpay(options);
    rzp.on('payment.failed', (response: any) => {
      const msg = response.error.description || 'Payment was not completed';
      setFailMsg(msg); setPayStatusSafe('failed');
      addNotification({ title: 'Payment Failed', message: msg, type: 'error' });
    });
    rzp.open();
  };

  const verifyPayment = async (rzpResponse: any) => {
    const payload = {
      razorpayPaymentId: rzpResponse.razorpay_payment_id,
      razorpayOrderId: rzpResponse.razorpay_order_id,
      razorpaySignature: rzpResponse.razorpay_signature,
    };
    try {
      await walletApi.verifyPayment(payload);
      setLastPayment({ paymentId: rzpResponse.razorpay_payment_id, orderId: rzpResponse.razorpay_order_id });
      setPayStatusSafe('success');
      toast.success(`${fmt(amount)} added to your wallet!`, 'Top-up Successful');
      addNotification({ title: 'Wallet Topped Up', message: `${fmt(amount)} credited via Razorpay`, type: 'success' });
      setTimeout(loadData, 800);
    } catch (err: any) {
      const msg = err.response?.data?.message || 'Verification failed — contact support';
      setFailMsg(msg); setPayStatusSafe('failed'); toast.error(msg);
    }
  };

  const handleWithdraw = async () => {
    if (!withdrawAmt || Number(withdrawAmt) < 1) return toast.error('Enter a valid amount');
    setWithdrawLoading(true);
    try {
      await walletApi.withdraw({ amount: Number(withdrawAmt) });
      toast.success(`${fmt(withdrawAmt)} withdrawn successfully`);
      addNotification({ title: 'Withdrawal Successful', message: `${fmt(withdrawAmt)} withdrawn`, type: 'success' });
      setWithdrawModal(false); setWithdrawAmt(''); loadData();
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Withdrawal failed');
    } finally { setWithdrawLoading(false); }
  };

  const downloadStatement = async () => {
    if (!stmtFrom || !stmtTo) return toast.error('Select date range');
    try {
      const res = await walletApi.downloadStatement(stmtFrom, stmtTo);
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const a = document.createElement('a'); a.href = url; a.download = `statement_${stmtFrom}_${stmtTo}.csv`; a.click();
      window.URL.revokeObjectURL(url);
      toast.success('Statement downloaded');
    } catch { toast.error('Failed to download statement'); }
  };

  if (loading) return <LoadingPage />;

  if (walletMissing) {
    return (
      <div className="space-y-6 animate-fade-in">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-bold text-white" style={{ fontFamily: "'JetBrains Mono', monospace" }}>Wallet</h1>
          <button className="p-2 text-slate-400 hover:text-white bg-slate-800 border border-slate-700 rounded-xl transition-all" onClick={loadData}><RefreshCw className="w-4 h-4" /></button>
        </div>
        <NoWalletBanner kycStatus={kycStatus} variant="page" />
      </div>
    );
  }

  const quickAmounts = [100, 500, 1000, 2000, 5000];
  const isProcessing = ['creatingOrder', 'paying', 'verifying'].includes(payStatus);

  // Compute simple stats from ledger
  const totalIn = ledger.filter(e => e.type === 'CREDIT').reduce((s, e) => s + e.amount, 0);
  const totalOut = ledger.filter(e => e.type === 'DEBIT').reduce((s, e) => s + e.amount, 0);

  const AddMoneyContent = () => {
    if (payStatus === 'creatingOrder') return (
      <div className="flex flex-col items-center gap-4 py-12">
        <div className="w-16 h-16 rounded-2xl bg-violet-900/40 border border-violet-800 flex items-center justify-center">
          <Loader className="w-8 h-8 text-violet-400 animate-spin" />
        </div>
        <p className="font-bold text-white">Creating payment order…</p>
        <p className="text-sm text-slate-500">Connecting to Razorpay</p>
      </div>
    );

    if (payStatus === 'paying') return (
      <div className="flex flex-col items-center gap-4 py-12">
        <div className="w-16 h-16 rounded-2xl bg-violet-900/40 border border-violet-800 flex items-center justify-center">
          <CreditCard className="w-8 h-8 text-violet-400 animate-pulse" />
        </div>
        <p className="font-bold text-white">Razorpay checkout is open</p>
        <p className="text-sm text-slate-500">Complete the payment in the Razorpay popup</p>
      </div>
    );

    if (payStatus === 'verifying') return (
      <div className="flex flex-col items-center gap-4 py-12">
        <div className="w-16 h-16 rounded-2xl bg-violet-900/40 border border-violet-800 flex items-center justify-center">
          <Loader className="w-8 h-8 text-violet-400 animate-spin" />
        </div>
        <p className="font-bold text-white">Verifying payment…</p>
        <p className="text-sm text-slate-500">Crediting your wallet — please wait</p>
      </div>
    );

    if (payStatus === 'success') return (
      <div className="flex flex-col items-center gap-5 py-4">
        <div className="w-20 h-20 rounded-3xl bg-emerald-900/40 border border-emerald-800 flex items-center justify-center">
          <CheckCircle className="w-10 h-10 text-emerald-400" />
        </div>
        <div className="text-center">
          <p className="font-bold text-xl text-emerald-400">Payment Successful!</p>
          <p className="text-slate-500 text-sm mt-1">{fmt(amount)} added to your wallet</p>
        </div>
        {lastPayment && (
          <div className="w-full bg-slate-800 border border-slate-700 rounded-2xl p-4 space-y-2 text-xs font-mono">
            <div className="flex justify-between">
              <span className="text-slate-500">Payment ID</span>
              <span className="text-white truncate ml-4">{lastPayment.paymentId}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Order ID</span>
              <span className="text-white truncate ml-4">{lastPayment.orderId}</span>
            </div>
          </div>
        )}
        <button className="w-full py-3 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-sm font-semibold transition-all" onClick={resetAddModal}>Done</button>
      </div>
    );

    if (payStatus === 'failed') return (
      <div className="flex flex-col items-center gap-5 py-4">
        <div className="w-20 h-20 rounded-3xl bg-red-900/40 border border-red-800 flex items-center justify-center">
          <XCircle className="w-10 h-10 text-red-400" />
        </div>
        <div className="text-center">
          <p className="font-bold text-xl text-red-400">Payment Failed</p>
          <p className="text-slate-500 text-sm mt-1">{failMsg}</p>
        </div>
        <div className="flex gap-3 w-full">
          <button className="flex-1 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-slate-300 text-sm hover:bg-slate-700 transition-all" onClick={resetAddModal}>Cancel</button>
          <button className="flex-1 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-sm font-semibold transition-all" onClick={() => { setPayStatusSafe('idle'); setFailMsg(''); }}>Try Again</button>
        </div>
      </div>
    );

    return (
      <div className="space-y-5">
        <div>
          <label className="block text-xs font-semibold text-slate-400 mb-2 uppercase tracking-wider">Amount (₹)</label>
          <div className="relative">
            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-2xl font-bold text-slate-500 font-mono">₹</span>
            <input
              className="w-full bg-slate-800 border border-slate-700 focus:border-violet-500 text-white text-2xl font-mono pl-10 pr-4 py-3 rounded-xl outline-none placeholder:text-slate-600 transition-colors"
              type="number" min="1" placeholder="0"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleAddMoney()}
              onWheel={(e) => e.currentTarget.blur()}
              autoFocus
            />
          </div>
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-400 mb-2 uppercase tracking-wider">Quick Select</label>
          <div className="flex gap-2 flex-wrap">
            {quickAmounts.map((a) => (
              <button
                key={a}
                className={`px-3.5 py-2 rounded-xl text-xs font-mono font-bold border-2 transition-all active:scale-95 ${
                  Number(amount) === a
                    ? 'bg-violet-600 text-white border-violet-600 shadow-lg shadow-violet-500/20'
                    : 'border-slate-700 text-slate-400 hover:border-violet-500 hover:text-violet-400 bg-slate-800'
                }`}
                onClick={() => setAmount(String(a))}
              >
                ₹{a.toLocaleString()}
              </button>
            ))}
          </div>
        </div>
        {Number(amount) > 0 && (
          <div className="flex items-center justify-between p-4 bg-violet-900/20 border border-violet-800 rounded-xl">
            <span className="text-sm text-slate-400">You will be charged</span>
            <span className="font-bold text-xl text-violet-400 font-mono">{fmt(amount)}</span>
          </div>
        )}
        <button
          className="w-full text-sm py-3.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white font-semibold flex items-center justify-center gap-2 transition-all shadow-lg shadow-violet-500/20 disabled:opacity-40"
          onClick={handleAddMoney}
          disabled={!amount || Number(amount) < 1}
        >
          <CreditCard className="w-4 h-4" />
          Pay {amount ? fmt(amount) : ''} via Razorpay
        </button>
        <p className="text-xs text-center text-slate-600">🔒 Secured by Razorpay · UPI · Cards · Net Banking</p>
      </div>
    );
  };

  return (
    <div className="space-y-5 animate-fade-in" style={{ fontFamily: "'JetBrains Mono', 'Fira Code', monospace" }}>
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-600 flex items-center justify-center shadow-lg shadow-indigo-500/30">
            <Wallet className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-orange">Wallet</h1>
            <p className="text-xs text-slate-500 font-sans mt-0.5">Balance & transactions</p>
          </div>
        </div>
        <button
          className="flex items-center gap-2 text-xs text-slate-400 hover:text-white bg-slate-800/60 hover:bg-slate-700/60 border border-slate-700 hover:border-slate-500 px-3 py-2 rounded-lg transition-all"
          onClick={loadData}
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh
        </button>
      </div>

      {/* Balance hero */}
      <div className="relative bg-slate-900 border border-slate-800 rounded-3xl overflow-hidden">
        {/* Subtle grid pattern */}
        <div className="absolute inset-0 opacity-5"
          style={{
            backgroundImage: 'linear-gradient(rgba(99,102,241,0.5) 1px, transparent 1px), linear-gradient(90deg, rgba(99,102,241,0.5) 1px, transparent 1px)',
            backgroundSize: '40px 40px'
          }}
        />
        {/* Glow */}
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-96 h-32 bg-indigo-600/20 blur-3xl rounded-full" />

        <div className="relative p-7">
          <div className="flex items-center justify-between mb-1">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span className={`w-1.5 h-1.5 rounded-full ${balance?.status === 'ACTIVE' ? 'bg-emerald-400' : 'bg-amber-400'} animate-pulse`} />
              {balance?.status || 'ACTIVE'}
            </div>
            <button
              className="flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-300 bg-slate-800 hover:bg-slate-700 border border-slate-700 px-3 py-1.5 rounded-lg transition-all"
              onClick={() => setHideBalance(v => !v)}
            >
              {hideBalance ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
              {hideBalance ? 'Show' : 'Hide'}
            </button>
          </div>

          <div className="mb-1">
            <div className="text-xs text-slate-500 mb-1">Available Balance</div>
            <div className="text-5xl font-bold text-white tracking-tight">
              {hideBalance ? '₹ ••••••' : fmt(balance?.balance)}
            </div>
          </div>
          <div className="text-xs text-slate-600 mb-6 font-sans">Updated {fmtDate(balance?.lastUpdated)}</div>

          {/* Sparkline from ledger */}
          {ledger.length > 0 && (
            <div className="mb-6 -mx-1">
              <Sparkline entries={ledger} />
            </div>
          )}

          <div className="flex gap-3 flex-wrap">
            <button
              className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2.5 rounded-xl text-sm font-bold transition-all active:scale-95 shadow-lg shadow-indigo-500/30"
              onClick={() => setAddModal(true)}
            >
              <Plus className="w-4 h-4" /> Add Money
            </button>
            <button
              className="flex items-center gap-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 hover:border-slate-500 text-slate-300 hover:text-white px-5 py-2.5 rounded-xl text-sm font-bold transition-all active:scale-95"
              onClick={() => setWithdrawModal(true)}
            >
              <ArrowUpLeft className="w-4 h-4" /> Withdraw
            </button>
          </div>
        </div>

        {/* Mini stats row */}
        <div className="grid grid-cols-2 border-t border-slate-800">
          <div className="px-7 py-4 border-r border-slate-800">
            <div className="text-xs text-slate-500 mb-0.5 font-sans">Total In (this page)</div>
            <div className="text-sm font-bold text-emerald-400 font-mono">{fmt(totalIn)}</div>
          </div>
          <div className="px-7 py-4">
            <div className="text-xs text-slate-500 mb-0.5 font-sans">Total Out (this page)</div>
            <div className="text-sm font-bold text-red-400 font-mono">{fmt(totalOut)}</div>
          </div>
        </div>
      </div>

      {/* Statement download */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5">
        <div className="flex items-center gap-2 mb-4">
          <FileText className="w-4 h-4 text-indigo-400" />
          <h2 className="font-bold text-sm text-white">Download Statement</h2>
        </div>
        <div className="flex flex-wrap gap-3 items-end">
          <div className="flex-1 min-w-32">
            <label className="block text-xs text-slate-500 mb-1.5 font-sans">From</label>
            <div className="relative">
              <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-600" />
              <input
                type="date"
                className="w-full bg-slate-800 border border-slate-700 focus:border-indigo-500 text-white text-sm pl-9 pr-3 py-2.5 rounded-xl outline-none font-sans transition-colors"
                value={stmtFrom}
                onChange={(e) => setStmtFrom(e.target.value)}
              />
            </div>
          </div>
          <div className="flex-1 min-w-32">
            <label className="block text-xs text-slate-500 mb-1.5 font-sans">To</label>
            <div className="relative">
              <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-600" />
              <input
                type="date"
                className="w-full bg-slate-800 border border-slate-700 focus:border-indigo-500 text-white text-sm pl-9 pr-3 py-2.5 rounded-xl outline-none font-sans transition-colors"
                value={stmtTo}
                onChange={(e) => setStmtTo(e.target.value)}
              />
            </div>
          </div>
          <button
            className="flex items-center gap-2 text-sm bg-slate-800 border border-slate-700 hover:border-indigo-500 text-slate-300 hover:text-white px-4 py-2.5 rounded-xl transition-all"
            onClick={downloadStatement}
          >
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
        </div>
      </div>

      {/* Ledger */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Banknote className="w-4 h-4 text-slate-500" />
            <h2 className="font-bold text-sm text-white">Transaction Ledger</h2>
          </div>
          <span className="text-xs text-slate-600 font-sans">{ledger.length} entries</span>
        </div>

        {ledger.length === 0 ? (
          <div className="py-12">
            <EmptyState icon={Wallet} title="No ledger entries yet" desc="Your transaction history will appear here after your first transaction." />
          </div>
        ) : (
          <div className="divide-y divide-slate-800/60">
            {ledger.map((entry, idx) => (
              <div key={entry.id} className="flex items-center gap-4 px-5 py-4 hover:bg-slate-800/30 transition-colors group">
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                  entry.type === 'CREDIT'
                    ? 'bg-emerald-900/40 border border-emerald-800 text-emerald-400'
                    : 'bg-red-900/40 border border-red-800 text-red-400'
                }`}>
                  {entry.type === 'CREDIT'
                    ? <TrendingDown className="w-4 h-4" />
                    : <TrendingUp className="w-4 h-4" />}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-white text-xs">{entry.description || entry.referenceId || 'Transaction'}</div>
                  <div className="text-xs text-slate-600 font-sans mt-0.5">{fmtDate(entry.createdAt)}</div>
                </div>
                <div className={`font-bold text-sm shrink-0 font-mono ${entry.type === 'CREDIT' ? 'text-emerald-400' : 'text-red-400'}`}>
                  {entry.type === 'CREDIT' ? '+' : '−'}{fmt(entry.amount)}
                </div>
              </div>
            ))}
          </div>
        )}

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
      </div>

      {/* Add Money Modal */}
      <Modal
        open={addModal}
        onClose={isProcessing ? () => {} : resetAddModal}
        title={
          payStatus === 'success' ? '🎉 Top-up Successful' :
          payStatus === 'failed' ? '❌ Payment Failed' :
          isProcessing ? '⏳ Processing…' : 'Add Money'
        }
      >
        <AddMoneyContent />
      </Modal>

      {/* Withdraw Modal */}
      <Modal open={withdrawModal} onClose={() => { setWithdrawModal(false); setWithdrawAmt(''); }} title="Withdraw Funds">
        <div className="space-y-5">
          <div className="p-4 bg-slate-800 border border-slate-700 rounded-2xl flex items-center gap-3">
            <Wallet className="w-5 h-5 text-indigo-400" />
            <div>
              <div className="text-xs text-slate-500 font-sans">Available Balance</div>
              <div className="font-bold text-xl text-white font-mono">{fmt(balance?.balance)}</div>
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-400 mb-2 uppercase tracking-wider">Withdrawal Amount (₹)</label>
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-xl font-bold text-slate-500 font-mono">₹</span>
              <input
                className="w-full bg-slate-800 border border-slate-700 focus:border-indigo-500 text-white text-2xl font-mono pl-9 pr-4 py-3 rounded-xl outline-none placeholder:text-slate-600 transition-colors"
                type="number" min="1" placeholder="0"
                value={withdrawAmt}
                onChange={(e) => setWithdrawAmt(e.target.value)}
                onWheel={(e) => e.currentTarget.blur()}
                autoFocus
              />
            </div>
          </div>
          <button
            className="w-full py-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold flex items-center justify-center gap-2 transition-all disabled:opacity-40 shadow-lg shadow-indigo-500/20"
            onClick={handleWithdraw}
            disabled={withdrawLoading || !withdrawAmt || Number(withdrawAmt) < 1}
          >
            {withdrawLoading
              ? <><Loader className="w-4 h-4 animate-spin" /> Processing…</>
              : <><ArrowDownLeft className="w-4 h-4" /> Withdraw {withdrawAmt ? fmt(withdrawAmt) : ''}</>
            }
          </button>
        </div>
      </Modal>
    </div>
  );
}
