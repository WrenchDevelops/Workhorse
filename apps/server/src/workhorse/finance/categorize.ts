const RULES: ReadonlyArray<{ category: string; pattern: RegExp }> = [
  { category: "Income", pattern: /\b(payroll|direct deposit|salary|paycheck|wages)\b/i },
  { category: "Rent", pattern: /\b(rent|landlord|apartment)\b/i },
  {
    category: "Utilities",
    pattern:
      /\b(electric|gas bill|water|utility|utilities|internet|fiber|comcast|verizon|at&t|phone|mobile)\b/i,
  },
  { category: "Insurance", pattern: /\binsurance\b/i },
  {
    category: "Subscriptions",
    pattern:
      /\b(netflix|spotify|hulu|disney|subscription|streaming|prime video|youtube premium)\b/i,
  },
  {
    category: "Food & dining",
    pattern:
      /\b(grocery|groceries|restaurant|cafe|coffee|food|dining|giant|wegmans|walmart|target)\b/i,
  },
  {
    category: "Transport",
    pattern: /\b(uber|lyft|gas station|fuel|parking|transit|shell|exxon|bp)\b/i,
  },
  {
    category: "Healthcare",
    pattern: /\b(pharmacy|hospital|clinic|medical|dental|cvs|walgreens)\b/i,
  },
  { category: "Transfers", pattern: /\b(transfer|savings|to checking|from checking)\b/i },
  { category: "Refunds", pattern: /\b(refund|credit memo|returned)\b/i },
];

export function categorizeFromText(...parts: Array<string | undefined>): string {
  const haystack = parts.filter(Boolean).join(" ");
  for (const rule of RULES) {
    if (rule.pattern.test(haystack)) return rule.category;
  }
  return "Uncategorized";
}
