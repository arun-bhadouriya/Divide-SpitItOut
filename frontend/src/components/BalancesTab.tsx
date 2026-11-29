import { ArrowRight } from 'lucide-react';
import type { GroupBalanceReport, Settlement, SimplifiedDebt } from '../types';
import { initials } from './Sidebar';

interface BalancesTabProps {
  balanceReport: GroupBalanceReport;
  settlements: Settlement[];
  memberNameMap: Map<string, string>;
  onSettleDebt: (debt: SimplifiedDebt) => void;
}

export function BalancesTab({
  balanceReport,
  settlements,
  memberNameMap,
  onSettleDebt,
}: BalancesTabProps) {
  const buckets =
    balanceReport.currencyBalances && balanceReport.currencyBalances.length > 0
      ? balanceReport.currencyBalances
      : [
          {
            currency: balanceReport.currency,
            balances: balanceReport.balances,
            simplifiedDebts: balanceReport.simplifiedDebts,
          },
        ];

  return (
    <div className="stack">
      {buckets.map((bucket) => (
        <div key={bucket.currency} className="grid-2">
          <div className="card">
            <div className="row-between" style={{ marginBottom: '0.75rem' }}>
              <h3 style={{ margin: 0 }}>Net Member Balances</h3>
              <span className="badge">{bucket.currency}</span>
            </div>
            <div className="stack">
              {bucket.balances.map((b) => (
                <div key={b.userId} className="row-between">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                    <div className="avatar-circle" style={{ width: 28, height: 28, fontSize: '0.72rem' }}>
                      {initials(memberNameMap.get(b.userId) ?? b.userId)}
                    </div>
                    <span>{memberNameMap.get(b.userId) ?? b.userId}</span>
                  </div>
                  <span
                    className={
                      b.netCents > 0 ? 'amount-pos' : b.netCents < 0 ? 'amount-neg' : 'muted'
                    }
                  >
                    {b.netCents > 0 ? '+' : ''}
                    {b.netAmount} {bucket.currency}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="card">
            <div className="row-between" style={{ marginBottom: '0.75rem' }}>
              <h3 style={{ margin: 0 }}>
                {balanceReport.simplifyDebts ? 'Suggested Settlements' : 'Direct Pairwise Debts'}
              </h3>
              <span className="badge">
                {balanceReport.simplifyDebts ? 'Simplified' : 'Direct'}
              </span>
            </div>
            {bucket.simplifiedDebts.length === 0 ? (
              <p className="muted">Everyone is settled up in {bucket.currency}!</p>
            ) : (
              <div className="stack">
                {bucket.simplifiedDebts.map((debt, idx) => (
                  <div key={idx} className="row-between">
                    <span style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                      <strong>{memberNameMap.get(debt.fromUserId) ?? debt.fromUserId}</strong>
                      <ArrowRight size={14} />
                      <strong>{memberNameMap.get(debt.toUserId) ?? debt.toUserId}</strong>
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <span>
                        {debt.amount} {bucket.currency}
                      </span>
                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{ padding: '0.3rem 0.65rem', minHeight: 32 }}
                        onClick={() => onSettleDebt(debt)}
                      >
                        Settle
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ))}

      {settlements.length > 0 && (
        <div className="card">
          <h3 style={{ marginTop: 0, marginBottom: '0.65rem' }}>Recent Settlements</h3>
          <div className="stack">
            {settlements.map((s) => (
              <div key={s.id} className="muted row-between">
                <span>
                  {memberNameMap.get(s.fromUserId) ?? s.fromUserId} paid{' '}
                  {memberNameMap.get(s.toUserId) ?? s.toUserId}
                  {s.note ? ` · ${s.note}` : ''}
                </span>
                <span>
                  {s.amount} {s.currency}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
