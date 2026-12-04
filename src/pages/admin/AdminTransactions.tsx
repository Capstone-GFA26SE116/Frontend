import { useCallback, useState } from "react";
import { listInvoices, listPaymentTransactions } from "../../lib/admin-api";
import {
  AdminEmptyState,
  AdminErrorState,
  AdminLoading,
  AdminPill,
  AdminToast,
} from "./admin-shared";
import { EMPTY_TOAST } from "./admin-constants";
import type { AdminToastState } from "./admin-constants";
import { useAdminLoad } from "./useAdminLoad";
import "./admin.css";

/**
 * Transactions & invoices page.
 *
 * API:
 *   GET /api/payment-transactions?status=&userId=&planId=&from=&to=&page=&pageSize=
 *   GET /api/invoices?userId=&from=&to=&search=&page=&pageSize=
 *
 * The total row count is in the `X-Total-Count` header when paginated.
 */

const VND = new Intl.NumberFormat("en-US");

const TX_STATUSES = [
  "Pending",
  "Succeeded",
  "Failed",
  "Cancelled",
  "Expired",
];

const PAGE_SIZE = 20;

function formatVnd(value: number): string {
  return `${VND.format(value)} VND`;
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function statusTone(status: string): "success" | "danger" | "warn" | "neutral" {
  if (status === "Succeeded") return "success";
  if (status === "Failed") return "danger";
  if (status === "Pending") return "warn";
  return "neutral";
}

export function AdminTransactions() {
  const [tab, setTab] = useState<"transactions" | "invoices">("transactions");

  // --- Filters transactions ---
  const [txStatus, setTxStatus] = useState("");
  const [txFrom, setTxFrom] = useState("");
  const [txTo, setTxTo] = useState("");
  const [txPage, setTxPage] = useState(1);

  // --- Invoice filters ---
  const [invSearch, setInvSearch] = useState("");
  const [invFrom, setInvFrom] = useState("");
  const [invTo, setInvTo] = useState("");
  const [invPage, setInvPage] = useState(1);

  const [toast, setToast] = useState<AdminToastState>(EMPTY_TOAST);

  const closeToast = useCallback(() => setToast(EMPTY_TOAST), []);

  /**
   * Transactions and invoices share one load round (setState after `await`).
   */
  const { data, loading, error, reload } = useAdminLoad(
    async () => {
      const txToIso = txTo
        ? new Date(new Date(txTo).getTime() + 86400000).toISOString()
        : undefined;

      const [txRes, invRes] = await Promise.all([
        listPaymentTransactions({
          status: txStatus || undefined,
          from: txFrom ? new Date(txFrom).toISOString() : undefined,
          to: txToIso,
          page: txPage,
          pageSize: PAGE_SIZE,
        }),
        listInvoices({
          search: invSearch || undefined,
          from: invFrom ? new Date(invFrom).toISOString() : undefined,
          to: invTo
            ? new Date(new Date(invTo).getTime() + 86400000).toISOString()
            : undefined,
          page: invPage,
          pageSize: PAGE_SIZE,
        }),
      ]);

      const allFailed = !txRes.ok && !invRes.ok;

      return {
        ok: !allFailed,
        error: allFailed
          ? (txRes.error ?? invRes.error ?? "Could not load the data.")
          : undefined,
        data: {
          transactions: txRes.ok ? (txRes.data ?? []) : [],
          txTotal: txRes.ok ? (txRes.totalCount ?? txRes.data?.length ?? 0) : 0,
          invoices: invRes.ok ? (invRes.data ?? []) : [],
          invTotal: invRes.ok ? (invRes.totalCount ?? invRes.data?.length ?? 0) : 0,
        },
      };
    },
    [txStatus, txFrom, txTo, txPage, invSearch, invFrom, invTo, invPage],
  );

  const transactions = data?.transactions ?? [];
  const txTotal = data?.txTotal ?? 0;
  const invoices = data?.invoices ?? [];
  const invTotal = data?.invTotal ?? 0;

  return (
    <div className="adm-page">
      <div className="adm-page-head">
        <div>
          <span className="adm-eyebrow">FINANCE</span>
          <h1 className="adm-page-title">Transactions & Invoices</h1>
          <p className="adm-page-sub">
            Filter by status, user, plan and date range. The total row count
            comes from the <code>X-Total-Count</code> header.
          </p>
        </div>
      </div>

      {/* ============ Tabs ============ */}
      <div className="adm-tabs" role="tablist" aria-label="Data type">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "transactions"}
          className={`adm-tab${tab === "transactions" ? " adm-tab--on" : ""}`}
          onClick={() => setTab("transactions")}
        >
          <span className="material-symbols-outlined" aria-hidden="true">
            receipt_long
          </span>
          Transactions
          <span className="adm-tab__count adm-mono">{txTotal}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "invoices"}
          className={`adm-tab${tab === "invoices" ? " adm-tab--on" : ""}`}
          onClick={() => setTab("invoices")}
        >
          <span className="material-symbols-outlined" aria-hidden="true">
            description
          </span>
          Invoices
          <span className="adm-tab__count adm-mono">{invTotal}</span>
        </button>
      </div>

      {/* ============ Filters transactions ============ */}
      {tab === "transactions" && (
        <section className="adm-card adm-card--filter">
          <div className="adm-filter adm-filter--wrap">
            <div className="adm-field">
              <label className="adm-label" htmlFor="adm-tx-status">
                Status
              </label>
              <select
                id="adm-tx-status"
                className="adm-input adm-select"
                value={txStatus}
                onChange={(e) => {
                  setTxStatus(e.target.value);
                  setTxPage(1);
                }}
              >
                <option value="">All</option>
                {TX_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div className="adm-field">
              <label className="adm-label" htmlFor="adm-tx-from">
                From date
              </label>
              <input
                id="adm-tx-from"
                type="date"
                className="adm-input adm-mono"
                value={txFrom}
                onChange={(e) => {
                  setTxFrom(e.target.value);
                  setTxPage(1);
                }}
              />
            </div>

            <div className="adm-field">
              <label className="adm-label" htmlFor="adm-tx-to">
                To date
              </label>
              <input
                id="adm-tx-to"
                type="date"
                className="adm-input adm-mono"
                value={txTo}
                onChange={(e) => {
                  setTxTo(e.target.value);
                  setTxPage(1);
                }}
              />
            </div>

            <div className="adm-filter__actions">
              <button
                type="button"
                className="adm-btn adm-btn--outline"
                onClick={() => {
                  setTxStatus("");
                  setTxFrom("");
                  setTxTo("");
                  setTxPage(1);
                }}
              >
                Reset
              </button>
            </div>
          </div>
        </section>
      )}

      {/* ============ Invoice filters ============ */}
      {tab === "invoices" && (
        <section className="adm-card adm-card--filter">
          <div className="adm-filter adm-filter--wrap">
            <div className="adm-field adm-field--grow">
              <label className="adm-label" htmlFor="adm-inv-search">
                Search
              </label>
              <div className="adm-search">
                <span className="material-symbols-outlined adm-search__icon" aria-hidden="true">
                  search
                </span>
                <input
                  id="adm-inv-search"
                  type="search"
                  className="adm-input adm-search__input"
                  placeholder="Invoice number, plan name, payer name or email…"
                  value={invSearch}
                  onChange={(e) => setInvSearch(e.target.value)}
                />
              </div>
            </div>

            <div className="adm-field">
              <label className="adm-label" htmlFor="adm-inv-from">
                From date
              </label>
              <input
                id="adm-inv-from"
                type="date"
                className="adm-input adm-mono"
                value={invFrom}
                onChange={(e) => {
                  setInvFrom(e.target.value);
                  setInvPage(1);
                }}
              />
            </div>

            <div className="adm-field">
              <label className="adm-label" htmlFor="adm-inv-to">
                To date
              </label>
              <input
                id="adm-inv-to"
                type="date"
                className="adm-input adm-mono"
                value={invTo}
                onChange={(e) => {
                  setInvTo(e.target.value);
                  setInvPage(1);
                }}
              />
            </div>

            <div className="adm-filter__actions">
              <button
                type="button"
                className="adm-btn adm-btn--outline"
                onClick={() => {
                  setInvSearch("");
                  setInvFrom("");
                  setInvTo("");
                  setInvPage(1);
                }}
              >
                Reset
              </button>
            </div>
          </div>
        </section>
      )}

      {/* ============ Table ============ */}
      <section className="adm-card">
        {loading ? (
          <AdminLoading label="Loading data…" />
        ) : error ? (
          <AdminErrorState message={error} onRetry={reload} />
        ) : tab === "transactions" ? (
          transactions.length === 0 ? (
            <AdminEmptyState
              icon="receipt_long"
              title="No transactions found"
              hint="Try clearing the status filter or widening the date range."
            />
          ) : (
            <>
              <div className="adm-table-wrap">
                <table className="adm-table">
                  <thead>
                    <tr>
                      <th scope="col">Order ID</th>
                      <th scope="col">Payment gateway</th>
                      <th scope="col" className="adm-table__num">Amount</th>
                      <th scope="col">Status</th>
                      <th scope="col" className="adm-table__num">Created</th>
                      <th scope="col" className="adm-table__num">Paid at</th>
                      <th scope="col">User ID</th>
                    </tr>
                  </thead>
                  <tbody>
                    {transactions.map((tx) => (
                      <tr key={tx.id}>
                        <td className="adm-mono adm-table__strong">{tx.orderCode}</td>
                        <td className="adm-mono">{tx.gateway}</td>
                        <td className="adm-table__num adm-mono">{formatVnd(tx.amount)}</td>
                        <td>
                          <AdminPill tone={statusTone(tx.status)}>{tx.status}</AdminPill>
                        </td>
                        <td className="adm-table__num adm-mono adm-table__nowrap">
                          {formatDateTime(tx.createdAt)}
                        </td>
                        <td className="adm-table__num adm-mono adm-table__nowrap">
                          {formatDateTime(tx.paidAt)}
                        </td>
                        <td className="adm-mono adm-table__id">{tx.userId}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination
                page={txPage}
                totalCount={txTotal}
                onPageChange={setTxPage}
              />
            </>
          )
        ) : invoices.length === 0 ? (
          <AdminEmptyState
            icon="description"
            title="No invoices found"
            hint="Try a different keyword or widen the date range."
          />
        ) : (
          <>
            <div className="adm-table-wrap">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th scope="col">Invoice number</th>
                    <th scope="col">Plan</th>
                    <th scope="col" className="adm-table__num">Amount</th>
                    <th scope="col">Payer</th>
                    <th scope="col" className="adm-table__num">Valid period</th>
                    <th scope="col" className="adm-table__num">Issued at</th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.map((inv) => (
                    <tr key={inv.id}>
                      <td className="adm-mono adm-table__strong">{inv.invoiceNumber}</td>
                      <td>{inv.planName}</td>
                      <td className="adm-table__num adm-mono">{formatVnd(inv.amount)}</td>
                      <td>
                        <div className="adm-user-cell__info">
                          <span>{inv.billingName || "—"}</span>
                          <span className="adm-user-cell__email">{inv.billingEmail}</span>
                        </div>
                      </td>
                      <td className="adm-table__num adm-mono adm-table__nowrap">
                        {formatDateTime(inv.periodStart)} → {formatDateTime(inv.periodEnd)}
                      </td>
                      <td className="adm-table__num adm-mono adm-table__nowrap">
                        {formatDateTime(inv.issuedAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              page={invPage}
              totalCount={invTotal}
              onPageChange={setInvPage}
            />
          </>
        )}
      </section>

      <AdminToast toast={toast} onClose={closeToast} />
    </div>
  );
}

/** Small pagination (shared by the 2 tabs). */
function Pagination({
  page,
  totalCount,
  onPageChange,
}: {
  page: number;
  totalCount: number;
  onPageChange: (p: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  if (totalCount === 0) return null;

  const from = (page - 1) * PAGE_SIZE + 1;
  const to = Math.min(page * PAGE_SIZE, totalCount);

  return (
    <div className="adm-pagination">
      <span className="adm-pagination__info">
        <span className="adm-mono">{from}</span>–<span className="adm-mono">{to}</span> /{" "}
        <span className="adm-mono">{totalCount}</span>
      </span>
      <div className="adm-pagination__controls">
        <button
          type="button"
          className="adm-btn adm-btn--outline adm-btn--sm"
          onClick={() => onPageChange(page - 1)}
          disabled={page <= 1}
        >
          <span className="material-symbols-outlined" aria-hidden="true">
            chevron_left
          </span>
          Previous
        </button>
        <span className="adm-pagination__page adm-mono">
          {page} / {totalPages}
        </span>
        <button
          type="button"
          className="adm-btn adm-btn--outline adm-btn--sm"
          onClick={() => onPageChange(page + 1)}
          disabled={page >= totalPages}
        >
          Sau
          <span className="material-symbols-outlined" aria-hidden="true">
            chevron_right
          </span>
        </button>
      </div>
    </div>
  );
}
