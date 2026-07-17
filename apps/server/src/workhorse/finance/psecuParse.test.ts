import { describe, expect, it } from "@effect/vitest";

import { linkSoftDuplicates, type DedupCandidate } from "./dedup.ts";
import { parseFinanceEmail, type GmailIngestMessage } from "./psecuParse.ts";

const base = (overrides: Partial<GmailIngestMessage>): GmailIngestMessage => ({
  gmailId: "msg-1",
  from: "PSECU <alerts@notifications.psecu.com>",
  subject: "Debit Card Purchase",
  internalDate: "2026-07-15T12:00:00.000Z",
  snippet: "",
  bodyText: "",
  ...overrides,
});

describe("parseFinanceEmail", () => {
  it("parses PSECU purchase alerts deterministically", () => {
    const event = parseFinanceEmail(
      base({
        subject: "PSECU Debit Card Purchase Alert",
        bodyText:
          "A debit card purchase of $84.26 was made at Giant Food on 07/15/2026. Available balance is $1,240.12.",
      }),
    );
    expect(event).toMatchObject({
      kind: "purchase",
      merchantName: "Giant Food",
      amountMinor: 8426,
      direction: "expense",
      pending: false,
      sourceLabel: "psecu",
      availableBalanceMinor: 124012,
      category: "Food & dining",
    });
  });

  it("parses deposits", () => {
    const event = parseFinanceEmail(
      base({
        subject: "Deposit Posted",
        bodyText: "A deposit of $3,248.50 posted to your account on July 14, 2026.",
      }),
    );
    expect(event).toMatchObject({
      kind: "deposit",
      amountMinor: 324850,
      direction: "income",
      category: "Income",
    });
  });

  it("parses bill-due related emails that are not from PSECU", () => {
    const event = parseFinanceEmail(
      base({
        from: "Fiber Internet <billing@fiber.example>",
        subject: "Payment due for Fiber Internet",
        bodyText: "Your bill of $79.99 is due on 07/22/2026. Autopay is enabled.",
      }),
    );
    expect(event).toMatchObject({
      kind: "bill",
      amountMinor: 7999,
      sourceLabel: "related",
      autoPay: true,
      category: "Utilities",
    });
  });

  it("rejects unrelated email without financial context", () => {
    expect(
      parseFinanceEmail(
        base({
          from: "News <news@example.com>",
          subject: "Weekend newsletter",
          bodyText: "Here are this week's stories.",
        }),
      ),
    ).toBeNull();
  });
});

describe("linkSoftDuplicates", () => {
  it("links matching amount/day/merchant without deleting either row", () => {
    const rows: DedupCandidate[] = [
      {
        id: "a",
        amountMinor: 675,
        postedAt: "2026-07-15T10:00:00.000Z",
        merchantName: "Coffee House",
      },
      {
        id: "b",
        amountMinor: 675,
        postedAt: "2026-07-15T18:00:00.000Z",
        merchantName: "COFFEE HOUSE 0182",
      },
    ];
    const linked = linkSoftDuplicates(rows);
    expect(linked[0]?.duplicateOfTransactionId).toBeUndefined();
    expect(linked[1]?.duplicateOfTransactionId).toBe("a");
  });
});
