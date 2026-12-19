# Kosh

A personal money app for India. It keeps your credit cards, bills, loans, insurance, investments, EPF and
subscriptions in one place by reading the statements you already get by e-mail, and shows which of your
cards earns most for each kind of spend along with the offers on them.

Kosh runs in two ways:

| | As a Claude artifact | Self-hosted (this folder on GitHub Pages) |
|---|---|---|
| E-mail | The Gmail connected to Claude (one mailbox) | Any number of Gmail and Outlook mailboxes |
| Your data | Private to you in your Claude account, on every device | On your phone only (IndexedDB), plus backups you make |
| Claude features | Reads unusual PDFs, finds card offers on the web | Not available |
| Fund prices | Updated when you import a new CAS | Can refresh from mfapi.in |

## What it does

- **Cards**: every card with its latest bill, due date, minimum due, credit used and spending by category,
  read from the statement PDF, including the transactions.
- **Card offers**: for each kind of spend (Amazon, Flipkart, food delivery, groceries, fuel, travel and more),
  the card that earns most and the next best. Offers come from your bank e-mails, ones you add, and,
  inside Claude, a web search that only keeps offers with an https source.
- **Net worth**: what you own (funds, shares, deposits, PPF, NPS, EPF, savings, property) minus what you owe.
- **Investments**: mutual funds and demat holdings from your CAS (CAMS, KFintech, NSDL, CDSL), plus
  fixed deposits, PPF, NPS, gold and anything else you add.
- **EPF**: balance, pension (EPS) and monthly contributions from the EPF passbook PDF or the EPFO balance SMS,
  and an estimate of today's balance.
- **Loans**: EMI schedule, balance, interest left, and what a prepayment would save.
- **Insurance**: cover, premiums and renewal reminders.
- **Subscriptions**: renewals from receipts in your mail, plus recurring charges found in card statements.
- **Reminders**: one calendar file (.ics) with every due date for the next 12 months.
- **Locked PDFs**: Indian statements are password protected. Add your name, date of birth, PAN and mobile
  once (they stay on the device) and Kosh tries the usual combinations, including card endings mentioned
  in the e-mail. A password that works is remembered for that sender.

## What it cannot do

- **Bank and card accounts directly.** India's Account Aggregator network only serves RBI-licensed
  institutions, so a personal app cannot join it. Kosh reads statements instead.
- **EPFO directly.** EPFO has no public API for personal apps. Use the passbook PDF or the balance SMS.
- **Move money.** Kosh only reads.
- **Scanned PDFs.** Statements must contain text (nearly all bank e-mails do).

## Self-hosting on GitHub Pages

1. Put this folder in a GitHub repository (the `tests` folder is optional). On GitHub's free plan, Pages only
   publishes **public** repositories. That is safe here: the code holds none of your data, which stays in the
   browser on your phone. The empty `.nojekyll` file tells GitHub to serve the files exactly as they are.
2. In the repository, open **Settings → Pages**, choose **Deploy from a branch**, branch `main`, folder `/ (root)`.
3. Open `https://<your-user>.github.io/<repo>/` on your phone.
   - **iPhone**: Safari → Share → **Add to Home Screen**.
   - **Android**: Chrome menu → **Install app**.
4. Open Kosh from the Home Screen and do everything there, sign-ins included: a Home Screen app keeps its
   own storage, separate from the browser's.

### Gmail sign-in (about five minutes)

1. Go to [Google Cloud console](https://console.cloud.google.com/), create a project.
2. **APIs & Services → Library**: enable the **Gmail API**.
3. **OAuth consent screen**: user type **External**, publishing status **Testing**, add each Gmail address
   you will connect as a **test user**, and add the scope `https://www.googleapis.com/auth/gmail.readonly`.
4. **Credentials → Create credentials → OAuth client ID → Web application**.
   - Authorized JavaScript origin: `https://<your-user>.github.io`
   - Authorized redirect URI: your exact Kosh address, as shown in **Settings → Mail sign-in** in the app.
5. Copy the client ID into Kosh: **Settings → Mail sign-in → Set app IDs**.
6. **Inbox → Add Gmail**, once for each mailbox.

Google's sign-in for browser apps lasts an hour, so Kosh asks you to sign in again when it next searches
after that. Read-only access is all Kosh asks for; it never sends, changes or deletes mail.

### Outlook / Hotmail sign-in

1. Go to [Azure portal → App registrations](https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade) → **New registration**.
2. Supported account types: **Accounts in any organizational directory and personal Microsoft accounts**.
3. Redirect URI: platform **Single-page application (SPA)**, value = your exact Kosh address.
4. **API permissions → Add → Microsoft Graph → Delegated**: `Mail.Read`, `offline_access`, `openid`, `email`.
5. Copy the **Application (client) ID** into Kosh: **Settings → Mail sign-in → Set app IDs**.
6. **Inbox → Add Outlook**. Microsoft keeps a browser app signed in for about a day; after that Kosh asks you to sign in again.

### One Gmail inside Claude, several mailboxes

Inside Claude, Kosh reads the one Gmail connected to Claude. To include other mailboxes there, add a
forwarding rule in each of them for mail from your banks, card issuers, insurers, CAMS, KFintech and EPFO,
sending it to that Gmail.

## Privacy

- Statement PDFs are never stored: Kosh keeps only what it reads from them.
- PDF unlock details and mail sign-ins stay on the device (`localStorage`), never in the synced data.
- Self-hosted, nothing leaves your phone except requests to Google, Microsoft and (if you tap
  **Update fund prices**) mfapi.in.
- Inside Claude, your records are stored privately in your Claude account. Only documents you choose to
  have Claude read, and the names of your cards when you ask Claude to find offers, are sent to Claude.
- **Settings → Backup** downloads everything as one file, optionally locked with a passphrase
  (PBKDF2-SHA256, 310,000 rounds, AES-256-GCM).

## Card reward rates

Rates are a starting point and banks change them often. The cards below were checked against each bank's
own pages in December 2026; other cards in the list show as not yet checked in the app. On any card,
**Reward rates** lets you set your own, and yours always win.

- [HDFC Bank Millennia](https://www.hdfcbank.com/personal/products/cards/millennia-cards/millennia-credit-card)
- [ICICI Bank Amazon Pay](https://icicibank.com/personal-banking/cards/amazon-pay/benefits-features)
- [SBI Card Cashback](https://www.sbicard.com/sbi-card-en/assets/docs/pdf/cashback-revised.pdf)
- [Axis Bank ACE](https://www.axis.bank.in/cards/credit-card/axis-bank-ace-credit-card)
- [Flipkart Axis Bank](https://www.axis.bank.in/cards/credit-card/flipkart-axisbank-credit-card)
- [HSBC Live+](https://www.hsbc.co.in/credit-cards/products/live-plus)

## Development

Plain ES modules, no build step. Serve the folder with any static server:

```sh
python3 -m http.server 8000
```

Tests for the statement readers use made-up PDFs in `tests/fixtures`:

```sh
node --test tests/parsers.test.mjs
python3 tests/make_fixtures.py   # rebuild the PDFs (needs reportlab and pypdf)
```

After changing any file, bump `VERSION` in `sw.js` so installed copies pick up the change.

| Folder | What is in it |
|---|---|
| `js/parse` | PDF text, password guesses, readers for each statement type, Claude extraction |
| `js/mail` | Gmail connector (Claude), Gmail and Outlook APIs (self-hosted), search queries, sync |
| `js/pages` | One file per screen |
| `js/data` | Card catalog, categories, sample data |
| `vendor` | Preact 10.29.8 and hooks (MIT), htm 3.1.1 (Apache-2.0), PDF.js 5.4.624 (Apache-2.0) |

Kosh is not made by, or connected to, any bank, card company, insurer, EPFO or other app.
