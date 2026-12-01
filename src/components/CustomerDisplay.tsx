import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import Logo from './Logo';
import {
  formatCustomerMoney,
  idleCustomerDisplaySnapshot,
  normalizeCustomerDisplayTheme,
  readCustomerDisplaySnapshot,
  subscribeCustomerDisplay,
  type CustomerDisplaySnapshot,
  type CustomerDisplayTheme,
} from '../lib/customerDisplay';

/**
 * Read-only customer-facing display. Receives cart snapshots from the cashier POS
 * on the same device (BroadcastChannel + localStorage). No stock, costs, or controls.
 * Theme is chosen by the merchant in Settings → Visuals (independent of cashier UI).
 */
export default function CustomerDisplay() {
  const [snapshot, setSnapshot] = useState<CustomerDisplaySnapshot | null>(() => readCustomerDisplaySnapshot());

  useEffect(() => {
    document.title = snapshot?.businessName
      ? `${snapshot.businessName} · Customer`
      : 'Customer display · Mostawdaee';
    document.documentElement.classList.add('customer-display-root');
    return () => {
      document.documentElement.classList.remove('customer-display-root');
    };
  }, [snapshot?.businessName]);

  useEffect(() => subscribeCustomerDisplay(setSnapshot), []);

  const view =
    snapshot ||
    idleCustomerDisplaySnapshot({
      language: 'ar',
      businessName: 'مستودعي',
      currency: 'JOD',
      theme: 'dark',
    });

  const isRtl = view.language === 'ar';
  const theme = normalizeCustomerDisplayTheme(view.theme);
  const money = (n: number) => formatCustomerMoney(n, view.currency, view.language);
  const ui = themeStyles(theme);
  const storeLogo = typeof view.logoUrl === 'string' ? view.logoUrl.trim() : '';

  return (
    <div
      className={`min-h-screen w-full flex flex-col overflow-hidden select-none ${ui.shell}`}
      dir={isRtl ? 'rtl' : 'ltr'}
      aria-live="polite"
      data-customer-theme={theme}
    >
      <header className={`px-8 pt-8 pb-4 flex items-center justify-between gap-4 border-b ${ui.border}`}>
        <div className="flex items-center gap-4 min-w-0">
          <BrandMark src={storeLogo} size={48} ui={ui} animate />
          <div className="min-w-0">
            <h1 className={`text-2xl sm:text-3xl font-black tracking-tight truncate ${ui.title}`}>
              {view.businessName || (isRtl ? 'مستودعي' : 'Mostawdaee')}
            </h1>
            <p className={`text-sm font-semibold ${ui.muted}`}>
              {isRtl ? 'شاشة العميل' : 'Customer display'}
            </p>
          </div>
        </div>
        <div className="text-end shrink-0">
          <p className={`text-xs uppercase tracking-[0.2em] font-bold ${ui.subtle}`}>
            {new Date(view.updatedAt || Date.now()).toLocaleTimeString(isRtl ? 'ar-EG' : 'en-GB', {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </p>
        </div>
      </header>

      <main className="flex-1 flex flex-col min-h-0 px-6 sm:px-10 py-6">
        <AnimatePresence mode="wait">
          {view.status === 'paid' ? (
            <motion.div
              key="paid"
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              className="flex-1 flex flex-col items-center justify-center text-center gap-4"
            >
              <p className={`text-4xl sm:text-5xl font-black ${ui.success}`}>
                {isRtl ? 'شكراً لتسوقكم' : 'Thank you'}
              </p>
              <p className={`text-xl font-semibold ${ui.muted}`}>
                {isRtl ? 'تمت عملية الدفع' : 'Payment complete'}
              </p>
              {typeof view.changeDue === 'number' && view.changeDue > 0 && (
                <div className={`mt-4 rounded-3xl border px-10 py-6 ${ui.successBox}`}>
                  <p className={`text-sm font-bold uppercase tracking-wider ${ui.successLabel}`}>
                    {isRtl ? 'الباقي' : 'Change'}
                  </p>
                  <p className={`text-4xl sm:text-5xl font-black tabular-nums mt-2 ${ui.successAmount}`}>
                    {money(view.changeDue)}
                  </p>
                </div>
              )}
              <p className={`text-3xl font-black tabular-nums mt-2 ${ui.title}`}>{money(view.total)}</p>
            </motion.div>
          ) : view.status === 'cart' && view.lines.length > 0 ? (
            <motion.div
              key="cart"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="flex-1 flex flex-col min-h-0 gap-6"
            >
              <div className={`flex-1 min-h-0 overflow-y-auto rounded-3xl border ${ui.panel}`}>
                <table className="w-full text-start">
                  <thead className={`sticky top-0 backdrop-blur border-b ${ui.thead}`}>
                    <tr className={`text-xs uppercase tracking-wider ${ui.muted}`}>
                      <th className="px-5 py-4 font-bold">{isRtl ? 'الصنف' : 'Item'}</th>
                      <th className="px-4 py-4 font-bold text-center w-28">{isRtl ? 'الكمية' : 'Qty'}</th>
                      <th className="px-4 py-4 font-bold text-end w-36">{isRtl ? 'السعر' : 'Price'}</th>
                      <th className="px-5 py-4 font-bold text-end w-40">{isRtl ? 'المجموع' : 'Total'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {view.lines.map((line) => (
                      <tr key={line.key} className={`border-b last:border-0 ${ui.rowBorder}`}>
                        <td className={`px-5 py-4 text-lg sm:text-xl font-bold ${ui.title}`}>{line.description}</td>
                        <td className={`px-4 py-4 text-center text-base font-semibold tabular-nums ${ui.muted}`}>
                          {line.quantityLabel}
                        </td>
                        <td className={`px-4 py-4 text-end text-base tabular-nums ${ui.muted}`}>
                          {money(line.unitPrice)}
                        </td>
                        <td className={`px-5 py-4 text-end text-lg sm:text-xl font-black tabular-nums ${ui.accent}`}>
                          {money(line.total)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className={`rounded-3xl border px-6 sm:px-8 py-5 space-y-2 ${ui.summary}`}>
                <Row label={isRtl ? 'المجموع الفرعي' : 'Subtotal'} value={money(view.subtotal)} muted ui={ui} />
                {view.discount > 0 && (
                  <Row label={isRtl ? 'الخصم' : 'Discount'} value={`− ${money(view.discount)}`} accent="rose" ui={ui} />
                )}
                {view.taxAmount > 0 && (
                  <Row label={isRtl ? 'الضريبة' : 'Tax'} value={money(view.taxAmount)} muted ui={ui} />
                )}
                <div className={`flex items-end justify-between gap-4 pt-3 border-t ${ui.border}`}>
                  <div>
                    <p className={`text-sm font-bold uppercase tracking-wider ${ui.muted}`}>
                      {isRtl ? 'الإجمالي' : 'Total'}
                    </p>
                    <p className={`text-xs font-semibold mt-1 ${ui.subtle}`}>
                      {view.itemCount} {isRtl ? 'قطعة' : 'units'}
                    </p>
                  </div>
                  <p className={`text-4xl sm:text-5xl font-black tabular-nums tracking-tight ${ui.title}`}>
                    {money(view.total)}
                  </p>
                </div>
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="idle"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="flex-1 flex flex-col items-center justify-center text-center gap-5"
            >
              <BrandMark src={storeLogo} size={88} ui={ui} animate animate3d />
              <p className={`text-3xl sm:text-4xl font-black tracking-tight ${ui.title}`}>
                {isRtl ? 'أهلاً بكم' : 'Welcome'}
              </p>
              <p className={`text-lg font-semibold max-w-md ${ui.muted}`}>
                {isRtl
                  ? 'ستظهر هنا أصناف فاتورتك أثناء المسح عند الكاشير.'
                  : 'Your items will appear here as the cashier scans them.'}
              </p>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      <footer className={`px-8 py-4 border-t text-center text-[11px] font-semibold tracking-wide ${ui.border} ${ui.subtle}`}>
        Mostawdaee
      </footer>
    </div>
  );
}

type ThemeUi = ReturnType<typeof themeStyles>;

function BrandMark({
  src,
  size,
  ui,
  animate,
  animate3d,
}: {
  src: string;
  size: number;
  ui: ThemeUi;
  animate?: boolean;
  animate3d?: boolean;
}) {
  if (src) {
    return (
      <div
        className={`shrink-0 overflow-hidden rounded-2xl border flex items-center justify-center ${ui.logoFrame}`}
        style={{ width: size, height: size }}
      >
        <img
          src={src}
          alt=""
          className="max-w-full max-h-full object-contain p-1"
          referrerPolicy="no-referrer"
        />
      </div>
    );
  }
  return <Logo size={size} animate={animate} animate3d={animate3d} />;
}

function themeStyles(theme: CustomerDisplayTheme) {
  if (theme === 'light') {
    return {
      shell: 'bg-[#f4f7fb] text-slate-900',
      title: 'text-slate-900',
      muted: 'text-slate-500',
      subtle: 'text-slate-400',
      border: 'border-slate-200',
      panel: 'border-slate-200 bg-white shadow-sm',
      thead: 'bg-white/95 border-slate-200',
      rowBorder: 'border-slate-100',
      summary: 'border-slate-200 bg-white shadow-sm',
      accent: 'text-cyan-700',
      success: 'text-emerald-700',
      successBox: 'border-emerald-200 bg-emerald-50',
      successLabel: 'text-emerald-700/80',
      successAmount: 'text-emerald-800',
      rose: 'text-rose-600',
      logoFrame: 'border-slate-200 bg-white',
    };
  }
  return {
    shell: 'bg-[#0b1220] text-white',
    title: 'text-white',
    muted: 'text-slate-400',
    subtle: 'text-slate-500',
    border: 'border-white/10',
    panel: 'border-white/10 bg-white/[0.03]',
    thead: 'bg-[#121a2b]/95 border-white/10',
    rowBorder: 'border-white/5',
    summary: 'border-white/10 bg-gradient-to-br from-white/[0.06] to-transparent',
    accent: 'text-cyan-200',
    success: 'text-emerald-300',
    successBox: 'border-emerald-400/30 bg-emerald-500/10',
    successLabel: 'text-emerald-200/80',
    successAmount: 'text-emerald-200',
    rose: 'text-rose-300',
    logoFrame: 'border-white/10 bg-white/5',
  };
}

function Row({
  label,
  value,
  muted,
  accent,
  ui,
}: {
  label: string;
  value: string;
  muted?: boolean;
  accent?: 'rose';
  ui: ThemeUi;
}) {
  return (
    <div className="flex items-center justify-between gap-4 text-base sm:text-lg">
      <span className={`font-bold ${muted ? ui.muted : accent === 'rose' ? ui.rose : ui.title}`}>
        {label}
      </span>
      <span
        className={`font-black tabular-nums ${
          accent === 'rose' ? ui.rose : muted ? ui.muted : ui.title
        }`}
      >
        {value}
      </span>
    </div>
  );
}
