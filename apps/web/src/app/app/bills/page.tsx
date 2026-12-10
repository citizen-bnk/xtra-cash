"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { formatZAR, type Loan, type WalletState } from "@xtra/shared";
import {
  Alert,
  Button,
  Field,
  Loading,
  Modal,
  MoneyInput,
  RecordActions,
  useApi,
  useAuth,
} from "@xtra/ui";
import { ArrowRight, ReceiptText, Wallet } from "lucide-react";

export default function BillsPage() {
  const { client } = useAuth();
  const loans = useApi((c) => c.consumer.loans());
  const balance = useApi((c) => c.request<WalletState>("GET", "/wallet"));
  const [selected, setSelected] = useState<Loan | null>(null);
  const [amount, setAmount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const paymentKey = useRef("");
  const pending = useRef(false);
  const available = balance.data?.availableCents ?? 0;
  const bills = (loans.data || []).filter(
    (l) => l.outstandingCents > 0 && l.status !== "SETTLED",
  );

  const refresh = useCallback(() => {
    void loans.reload();
    void balance.reload();
  }, [loans.reload, balance.reload]);
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible" && !pending.current) refresh();
    }, 20000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [refresh]);

  function open(loan: Loan) {
    setSelected(loan);
    setAmount(
      Math.min(
        loan.outstandingCents,
        loan.nextDue
          ? loan.nextDue.amountCents - loan.nextDue.paidCents
          : loan.outstandingCents,
      ),
    );
    paymentKey.current = crypto.randomUUID();
    setError("");
    setMessage("");
  }
  async function pay() {
    if (!selected || !amount || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await client.consumer.repay(selected.id, amount, paymentKey.current);
      setSelected(null);
      setMessage(
        "Repayment received. Your wallet and loan balance have been updated.",
      );
      refresh();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Could not confirm the repayment. Retry to check the same payment.",
      );
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="mx-auto max-w-2xl space-y-4">
      <header className="flex items-center gap-3">
        <ReceiptText className="h-7 w-7 text-brand" />
        <div>
          <h1 className="text-2xl font-bold">Loan repayments</h1>
          <p className="text-sm text-muted">
            Your loan repayments, in one place.
          </p>
        </div>
      </header>
      <Link
        href="/app/wallet"
        className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm"
      >
        <Wallet className="h-5 w-5 text-brand" />
        <span className="flex-1 text-sm">Wallet balance</span>
        <strong>{balance.data ? formatZAR(available) : "—"}</strong>
        <ArrowRight size={16} />
      </Link>
      {message && <Alert tone="green">{message}</Alert>}
      {(loans.error || balance.error) && (
        <Alert tone="red">
          {loans.error || balance.error}
          <Button size="sm" variant="secondary" onClick={refresh}>
            Refresh
          </Button>
        </Alert>
      )}
      {loans.loading && !loans.data && <Loading />}
      <div className="space-y-2">
        {bills.map((loan) => (
          <div
            key={loan.id}
            className="flex items-center gap-3 rounded-2xl border bg-white px-4 py-3"
          >
            <button
              type="button"
              onClick={() => open(loan)}
              className="min-w-0 flex-1 text-left"
            >
              <span className="flex items-center gap-2">
                <strong className="truncate text-sm">{loan.lenderName}</strong>
                <span className="ml-auto shrink-0 text-sm font-bold">
                  {formatZAR(
                    loan.nextDue
                      ? loan.nextDue.amountCents - loan.nextDue.paidCents
                      : loan.outstandingCents,
                  )}
                </span>
              </span>
              <span className="block truncate text-xs text-muted">
                {loan.offerName} ·{" "}
                {loan.nextDue
                  ? "Due " +
                    new Date(loan.nextDue.dueDate).toLocaleDateString("en-ZA")
                  : "Outstanding balance"}
              </span>
            </button>
            <RecordActions
              label={"Actions for " + loan.lenderName}
              actions={[
                { label: "Pay from wallet", onSelect: () => open(loan) },
                {
                  label: "View loan and schedule",
                  href: "/app/loans/" + loan.id,
                },
              ]}
            />
          </div>
        ))}
        {loans.data && !bills.length && (
          <p className="rounded-2xl border bg-white p-5 text-sm text-muted">
            You have no outstanding loan bills.
          </p>
        )}
      </div>
      <Modal
        open={!!selected}
        onClose={() => {
          if (!busy) setSelected(null);
        }}
        title="Pay loan from wallet"
      >
        {selected && (
          <div className="space-y-4">
            <div>
              <h2 className="font-bold">{selected.lenderName}</h2>
              <p className="text-sm text-muted">{selected.offerName}</p>
            </div>
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between">
                <dt>Outstanding</dt>
                <dd>{formatZAR(selected.outstandingCents)}</dd>
              </div>
              <div className="flex justify-between">
                <dt>Wallet balance</dt>
                <dd>{formatZAR(available)}</dd>
              </div>
            </dl>
            <Field label="Repayment amount">
              <MoneyInput
                cents={amount}
                disabled={busy}
                onCents={(value) => {
                  setAmount(value);
                  paymentKey.current = crypto.randomUUID();
                }}
              />
            </Field>
            <p className="text-xs text-muted">
              Payment reduces your oldest unpaid instalments first.
            </p>
            {error && <Alert tone="red">{error}</Alert>}
            {amount != null && amount > available && (
              <Alert tone="amber">
                Add funds to your wallet to pay this amount.{" "}
                <Link href="/app/wallet" className="underline">
                  Open wallet
                </Link>
              </Alert>
            )}
            <Button
              className="w-full"
              loading={busy}
              disabled={
                !amount ||
                amount < 1 ||
                amount > available ||
                amount > selected.outstandingCents ||
                !balance.data
              }
              onClick={pay}
            >
              Confirm payment {amount ? formatZAR(amount) : ""}
            </Button>
          </div>
        )}
      </Modal>
    </section>
  );
}
