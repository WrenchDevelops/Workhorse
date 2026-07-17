import { describe, expect, it } from "vite-plus/test";

import { FINANCE_DEMO_DATA, financeTotals, formatMoney } from "./model";

describe("finance model", () => {
  it("stores every financial amount as integer minor units", () => {
    const amounts = [
      ...FINANCE_DEMO_DATA.accounts.flatMap((account) => [
        account.currentBalanceMinor,
        account.availableBalanceMinor ?? 0,
        account.creditLimitMinor ?? 0,
      ]),
      ...FINANCE_DEMO_DATA.transactions.map((transaction) => transaction.amountMinor),
      ...FINANCE_DEMO_DATA.recurring.map((item) => item.typicalAmountMinor),
    ];
    expect(amounts.every(Number.isSafeInteger)).toBe(true);
  });

  it("does not count a linked cross-source duplicate twice", () => {
    const totals = financeTotals(FINANCE_DEMO_DATA);
    const visibleExpenses = FINANCE_DEMO_DATA.transactions.filter(
      (transaction) => transaction.direction === "expense" && !transaction.duplicateOfTransactionId,
    );
    expect(totals.spendingMinor).toBe(
      visibleExpenses.reduce((sum, transaction) => sum + transaction.amountMinor, 0),
    );
  });

  it("formats minor units without floating-point storage", () => {
    expect(formatMoney(12_345)).toContain("123.45");
  });
});
