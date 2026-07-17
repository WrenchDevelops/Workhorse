export type FinancialSource =
  | "plaid"
  | "teller"
  | "mx"
  | "finicity"
  | "akoya"
  | "gmail"
  | "csv"
  | "ofx"
  | "qfx"
  | "qbo"
  | "manual";

export type FinancialAccount = {
  id: string;
  name: string;
  institution: string;
  group: "Cash" | "Credit cards" | "Loans" | "Investments" | "Manual assets";
  mask?: string;
  currentBalanceMinor: number;
  availableBalanceMinor?: number;
  creditLimitMinor?: number;
  currency: string;
  source: FinancialSource;
  health: "healthy" | "attention" | "manual";
  lastSyncedAt: string;
};

export type FinancialTransaction = {
  id: string;
  accountId: string;
  merchantName: string;
  originalDescription: string;
  amountMinor: number;
  currency: string;
  direction: "income" | "expense" | "transfer";
  postedAt: string;
  pending: boolean;
  category: string;
  source: FinancialSource;
  confidence?: number;
  duplicateOfTransactionId?: string;
};

export type RecurringFinancialItem = {
  id: string;
  name: string;
  typicalAmountMinor: number;
  nextExpectedAt: string;
  frequency: "weekly" | "biweekly" | "monthly" | "quarterly" | "annual";
  autoPay: boolean;
  essential: boolean;
  confidence: number;
  source: FinancialSource;
};

export type FinanceWorkspaceData = {
  accounts: FinancialAccount[];
  transactions: FinancialTransaction[];
  recurring: RecurringFinancialItem[];
  lastSyncedAt?: string;
};

const now = new Date();
const isoDaysFromNow = (days: number) => {
  const value = new Date(now);
  value.setDate(value.getDate() + days);
  return value.toISOString();
};

export const FINANCE_DEMO_DATA: FinanceWorkspaceData = {
  accounts: [
    {
      id: "demo-checking",
      name: "Everyday Checking",
      institution: "PSECU",
      group: "Cash",
      mask: "2048",
      currentBalanceMinor: 428_640,
      availableBalanceMinor: 410_214,
      currency: "USD",
      source: "manual",
      health: "manual",
      lastSyncedAt: now.toISOString(),
    },
    {
      id: "demo-savings",
      name: "Emergency Savings",
      institution: "Demo Credit Union",
      group: "Cash",
      mask: "1182",
      currentBalanceMinor: 1_284_022,
      availableBalanceMinor: 1_284_022,
      currency: "USD",
      source: "manual",
      health: "manual",
      lastSyncedAt: now.toISOString(),
    },
    {
      id: "demo-card",
      name: "Cash Rewards",
      institution: "Demo Bank",
      group: "Credit cards",
      mask: "7741",
      currentBalanceMinor: 84_932,
      availableBalanceMinor: 415_068,
      creditLimitMinor: 500_000,
      currency: "USD",
      source: "manual",
      health: "manual",
      lastSyncedAt: now.toISOString(),
    },
  ],
  transactions: [
    {
      id: "demo-payroll",
      accountId: "demo-checking",
      merchantName: "Acme Payroll",
      originalDescription: "ACH CREDIT ACME PAYROLL",
      amountMinor: 324_850,
      currency: "USD",
      direction: "income",
      postedAt: isoDaysFromNow(-2),
      pending: false,
      category: "Income",
      source: "manual",
    },
    {
      id: "demo-grocery",
      accountId: "demo-card",
      merchantName: "Giant Food",
      originalDescription: "GIANT 06142",
      amountMinor: 8_426,
      currency: "USD",
      direction: "expense",
      postedAt: isoDaysFromNow(-1),
      pending: true,
      category: "Food & dining",
      source: "manual",
    },
    {
      id: "demo-internet",
      accountId: "demo-card",
      merchantName: "Fiber Internet",
      originalDescription: "FIBER INTERNET AUTOPAY",
      amountMinor: 7_999,
      currency: "USD",
      direction: "expense",
      postedAt: isoDaysFromNow(-4),
      pending: false,
      category: "Utilities",
      source: "manual",
    },
    {
      id: "demo-refund",
      accountId: "demo-card",
      merchantName: "Online Shop",
      originalDescription: "ONLINE SHOP REFUND",
      amountMinor: 3_249,
      currency: "USD",
      direction: "income",
      postedAt: isoDaysFromNow(-5),
      pending: false,
      category: "Refunds",
      source: "manual",
    },
    {
      id: "demo-transfer",
      accountId: "demo-checking",
      merchantName: "Savings transfer",
      originalDescription: "ONLINE TRANSFER TO SAVINGS",
      amountMinor: 50_000,
      currency: "USD",
      direction: "transfer",
      postedAt: isoDaysFromNow(-6),
      pending: false,
      category: "Transfers",
      source: "manual",
    },
    {
      id: "demo-gmail-psecu",
      accountId: "demo-checking",
      merchantName: "Coffee House",
      originalDescription: "Purchase alert parsed from PSECU email",
      amountMinor: 675,
      currency: "USD",
      direction: "expense",
      postedAt: isoDaysFromNow(-1),
      pending: true,
      category: "Food & dining",
      source: "gmail",
      confidence: 0.82,
    },
    {
      id: "demo-provider-duplicate",
      accountId: "demo-checking",
      merchantName: "Coffee House",
      originalDescription: "COFFEE HOUSE 0182",
      amountMinor: 675,
      currency: "USD",
      direction: "expense",
      postedAt: isoDaysFromNow(-1),
      pending: false,
      category: "Food & dining",
      source: "plaid",
      duplicateOfTransactionId: "demo-gmail-psecu",
    },
  ],
  recurring: [
    {
      id: "demo-rent",
      name: "Rent",
      typicalAmountMinor: 165_000,
      nextExpectedAt: isoDaysFromNow(6),
      frequency: "monthly",
      autoPay: true,
      essential: true,
      confidence: 1,
      source: "manual",
    },
    {
      id: "demo-phone",
      name: "Mobile phone",
      typicalAmountMinor: 7_800,
      nextExpectedAt: isoDaysFromNow(9),
      frequency: "monthly",
      autoPay: true,
      essential: true,
      confidence: 0.95,
      source: "manual",
    },
    {
      id: "demo-streaming",
      name: "Streaming service",
      typicalAmountMinor: 1_599,
      nextExpectedAt: isoDaysFromNow(3),
      frequency: "monthly",
      autoPay: true,
      essential: false,
      confidence: 0.91,
      source: "manual",
    },
  ],
};

export const formatMoney = (amountMinor: number, currency = "USD") =>
  new Intl.NumberFormat(undefined, { style: "currency", currency }).format(amountMinor / 100);

export function financeTotals(data: FinanceWorkspaceData) {
  const cashMinor = data.accounts
    .filter((account) => account.group === "Cash")
    .reduce((sum, account) => sum + account.currentBalanceMinor, 0);
  const creditMinor = data.accounts
    .filter((account) => account.group === "Credit cards")
    .reduce((sum, account) => sum + account.currentBalanceMinor, 0);
  const incomeMinor = data.transactions
    .filter((transaction) => transaction.direction === "income")
    .reduce((sum, transaction) => sum + transaction.amountMinor, 0);
  const spendingMinor = data.transactions
    .filter(
      (transaction) => transaction.direction === "expense" && !transaction.duplicateOfTransactionId,
    )
    .reduce((sum, transaction) => sum + transaction.amountMinor, 0);
  const upcomingBillsMinor = data.recurring.reduce((sum, item) => sum + item.typicalAmountMinor, 0);
  const investmentsMinor = data.accounts
    .filter((account) => account.group === "Investments")
    .reduce((sum, account) => sum + account.currentBalanceMinor, 0);
  return {
    cashMinor,
    creditMinor,
    incomeMinor,
    spendingMinor,
    upcomingBillsMinor,
    investmentsMinor,
    remainingMinor: cashMinor - creditMinor - upcomingBillsMinor,
  };
}
