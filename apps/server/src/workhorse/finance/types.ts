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

export type NormalizedFinancialAccount = {
  id: string;
  userId: string;
  connectionId?: string;
  source: FinancialSource;
  displayName: string;
  institution: string;
  type: "checking" | "savings" | "credit" | "loan" | "investment" | "asset" | "liability";
  currentBalanceMinor: number;
  availableBalanceMinor?: number;
  currency: string;
  mask?: string;
  version: number;
};

export type NormalizedFinancialTransaction = {
  id: string;
  userId: string;
  accountId: string;
  source: FinancialSource;
  externalId?: string;
  rawRecordId?: string;
  merchantName?: string;
  originalDescription: string;
  amountMinor: number;
  currency: string;
  direction: "income" | "expense" | "transfer";
  authorizedAt?: string;
  postedAt?: string;
  pending: boolean;
  categoryId?: string;
  userCategoryOverride?: string;
  notes?: string;
  tags: string[];
  excludedFromAnalytics: boolean;
  duplicateOfTransactionId?: string;
  normalizationVersion: number;
  createdAt: string;
  updatedAt: string;
};

export type ConnectionSession = { id: string; authorizationUrl: string; expiresAt: string };
export type ConnectedInstitution = { id: string; name: string; source: FinancialSource };
export type TransactionSyncResult = {
  transactions: NormalizedFinancialTransaction[];
  nextCursor?: string;
  hasMore: boolean;
};

export interface FinancialDataProvider {
  createConnectionSession(userId: string): Promise<ConnectionSession>;
  exchangeConnectionToken(token: string): Promise<ConnectedInstitution>;
  syncAccounts(connectionId: string): Promise<NormalizedFinancialAccount[]>;
  syncTransactions(connectionId: string, cursor?: string): Promise<TransactionSyncResult>;
  disconnect(connectionId: string): Promise<void>;
}

export type FinanceFeatureFlags = {
  financeWorkspaceEnabled: boolean;
  financeLiveBankConnectionsEnabled: boolean;
  financeGmailIngestionEnabled: boolean;
  financeImportsEnabled: boolean;
  financeAIInsightsEnabled: boolean;
  financeNotificationsEnabled: boolean;
};

export type FinanceConnectionStatus = {
  flags: FinanceFeatureFlags;
  google: {
    connected: boolean;
    oauthConfigured: boolean;
    email?: string;
    scopes: string[];
  };
  ledger: {
    hasData: boolean;
    lastSyncedAt?: string;
    transactionCount: number;
    billCount: number;
  };
};

export type FinanceSnapshotAccount = {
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

export type FinanceSnapshotTransaction = {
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

export type FinanceSnapshotRecurring = {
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

export type FinanceSnapshot = {
  accounts: FinanceSnapshotAccount[];
  transactions: FinanceSnapshotTransaction[];
  recurring: FinanceSnapshotRecurring[];
  lastSyncedAt?: string;
  ingestStats?: {
    scanned: number;
    parsed: number;
    skippedDuplicate: number;
    skippedUnmatched: number;
  };
};
