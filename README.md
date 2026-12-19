# Kosh

A personal money app for India. It keeps your credit cards, bills, loans, insurance, investments, EPF and
subscriptions in one place by reading the statements you already get by e-mail, and shows which of your
cards earns most for each kind of spend along with the offers on them.

Kosh runs in two ways:

| | As a Claude artifact | Self-hosted (this folder on GitHub Pages) |
|---|---|---|
| E-mail | The Gmail connected to Claude (one mailbox) | Any number of Gmail and Outlook mailboxes, plus Yahoo, AOL and iCloud Mail through your own mail bridge |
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
- **Bank texts**: card spends, UPI payments, other debits, money coming in and card bills from your bank's SMS
  alerts, so this month's spending shows before the statement arrives. Each bank account's balance follows its
  latest text, and money moved between your own accounts counts as a transfer, not spending. On iPhone a
  Shortcut saves the texts for you.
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
2. In the repository, open **Settings → Pages** and set Source to **GitHub Actions**. The CI/CD workflow then
   publishes the app each time the tests pass on `main`. (A fork without the workflow can use **Deploy from a
   branch**, branch `main`, folder `/ (root)`.)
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

### Yahoo, AOL and iCloud Mail (your own mail bridge, about ten minutes)

These services have no sign-in that a web app can use, only IMAP with an app password, and a browser cannot
speak IMAP. So Kosh asks a small function you deploy yourself, `api/imap.js`, to read the mailbox for it. The
bridge keeps nothing: each request brings the app password, the bridge signs in, reads, and answers in JSON.
It opens folders read-only (nothing is marked read, moved or deleted), reads your inbox, archive and your own
folders but never Sent, Drafts, Trash or spam, and logs no mail.

1. **Make the bridge key**: any random string of 16 characters or more, for example the output of
   `openssl rand -base64 24`. Keep it somewhere safe; you will paste it into Kosh too.
2. **Deploy to Vercel** (the free Hobby plan is enough): go to [vercel.com/new](https://vercel.com/new),
   import this repository, and before deploying open **Environment Variables** and add:

   | Name | Value |
   |---|---|
   | `KOSH_BRIDGE_KEY` | the key from step 1 |
   | `KOSH_ALLOWED_ORIGINS` | the address Kosh runs at, without a path, e.g. `https://<your-user>.github.io` |

   Leave the framework preset as **Other** and the build settings empty. If you add or change a variable
   later, redeploy for it to take effect.
3. **Make an app password** for each mailbox. Kosh never uses your main password.
   - **Yahoo**: Yahoo account → **Account security** → **Generate app password** (two-step verification must be on).
   - **AOL**: AOL account → **Account security** → **Generate app password**.
   - **iCloud**: [account.apple.com](https://account.apple.com) → **Sign-In and Security** → **App-Specific Passwords**.
4. In Kosh: **Settings → Yahoo, AOL and iCloud → Set up bridge**. Paste your Vercel address
   (`https://<project>.vercel.app`, Kosh adds `/api/imap`) and the key, then tap **Test it**.
5. **Inbox → Add Yahoo**, choose the service, enter the address and app password, and tap **Check and add**.
   Kosh checks the sign-in through the bridge before keeping the app password on this device.

If you revoke an app password, Kosh stops at that mailbox and asks for a new one. The bridge can return
an attachment of up to 3 MB (Vercel's limit on a response); statement PDFs are far smaller.

### One Gmail inside Claude, several mailboxes

Inside Claude, Kosh reads the one Gmail connected to Claude. To include other mailboxes there, add a
forwarding rule in each of them for mail from your banks, card issuers, insurers, CAMS, KFintech and EPFO,
sending it to that Gmail.

## Bank texts on iPhone (about five minutes)

Kosh cannot read your messages itself, and a Shortcut cannot hand them straight to the Home Screen copy of
Kosh. So a Shortcut saves each bank text to a file in iCloud Drive, and you open that file in Kosh now and
then. Kosh adds what is new and skips texts it already has, so open the same file as often as you like.

**Make the automation** (iOS 17 or later), in the **Shortcuts** app:

1. **Automation → +** (or **New Automation**) → **Message**.
2. Leave **Sender** empty. In **Message Contains**, type `Rs`. Choose **Run Immediately**, and turn off
   **Notify When Run** if it is there. Tap **Next**, then **New Blank Automation**.
3. Add the action **Text**, and in it write three lines:
   - `=== Kosh SMS ===`
   - the variable **Current Date**. Tap it and set **Date Format** to **ISO 8601**, with the time.
   - the variable **Shortcut Input**. If your iPhone offers a choice, pick **Content**. If it also offers
     **Sender**, you can put a line `From: ` followed by **Sender** just above it; Kosh uses it to tell
     banks apart.
4. Add the action **Append to Text File**. Set it to append the **Text** from step 3 to the file
   `kosh-sms.txt` in the **Shortcuts** folder of iCloud Drive, and turn on **Make New Line**.
5. Tap **Done**. Make the same automation three more times, with **Message Contains** set to `INR`,
   `debited` and `credited`, because banks word their texts differently. A text caught twice is only
   imported once.

The saved file looks like this (made-up texts):

```text
=== Kosh SMS ===
2026-12-18T20:15:40+05:30
Spent Rs.1,250.00 On HDFC Bank Card 1234 At SWIGGY On 2026-12-18:20:15:33
=== Kosh SMS ===
2026-12-18T21:02:10+05:30
Sent Rs.450.00 From HDFC Bank A/C *5678 To AMIT VERMA On 18/12/26 Ref 600000000001
```

**Bring the texts into Kosh**: **Inbox → Bank texts → Import texts file**, then **Browse → iCloud Drive →
Shortcuts → kosh-sms.txt**. Card spends are matched to your cards by their last four digits and show on the
card under **Since the last bill**, and every spend counts in **Spending** on Home until the statement with
it is imported. Bill texts add the bill and its due date. **Undo** on the Inbox entry removes what that
import added. You can also paste one or more texts in **Inbox → Paste text** (put a blank line between texts).

Kosh reads spends, UPI and account debits, ATM withdrawals, money coming into an account, balance texts and
card bill alerts. It skips OTPs, offers, card refunds and card payments, declined or failed payments, payments
that are only scheduled, and texts from anyone other than a bank. It keeps only the amount, who paid or was
paid, the date, the card or account ending and the balance, never the text itself. Bank texts carry less than
a statement, so the statement PDF is still the full record.

**Bank balances.** Add each bank account once in **Money → Investments → Add** (type **Savings account**), with the bank
and the last four digits of the account number. After that, every text for that account keeps its balance on
**Money → Bank accounts** up to date: the balance the bank writes in the text (`Avl Bal`) wins, and a text
without one adds or takes off its amount. A text with a balance for an account Kosh does not have yet adds the
account by itself. A statement PDF only replaces a balance that is older than the statement, and **Undo** on an
import puts the balances back as they were.

**Transfers between your own accounts.** Money going out of one of your accounts and the same amount coming
into another of yours within a day is marked as a transfer: neither counts in **Spending**. Both texts reached
your phone, so both accounts are yours. If two payments of the same amount could pair either way, Kosh leaves
them as they are. A transfer that was saved as spending before Kosh read money-in texts is fixed the next time
you import the file.

The file holds every text that contains `Rs`, `INR`, `debited` or `credited`, including any from people you know. It
stays in your iCloud Drive. To start it afresh, delete `kosh-sms.txt` in the Files app; the Shortcut makes
a new one with the next text.

## Privacy

- Statement PDFs are never stored: Kosh keeps only what it reads from them. The same goes for bank texts.
- PDF unlock details and mail sign-ins stay on the device (`localStorage`), never in the synced data.
- Self-hosted, nothing leaves your phone except requests to Google, Microsoft, your own mail bridge (if you
  add Yahoo, AOL or iCloud) and (if you tap **Update fund prices**) mfapi.in.
- The mail bridge stores nothing. Its key, its address and each app password stay on your phone, and are
  sent to the bridge with each request over https.
- Inside Claude, your records are stored privately in your Claude account. Only documents you choose to
  have Claude read, and the names of your cards when you ask Claude to find offers, are sent to Claude.
- **Settings → Backup** downloads everything as one file, optionally locked with a passphrase
  (PBKDF2-SHA256, 310,000 rounds, AES-256-GCM).

## Card by card

What Kosh reads for each of these cards. Add the card in **Cards** with its last four digits (for American
Express, the last four of the five digits Amex shows) and pick it from Kosh's list, so texts, e-mails and
statements land on it.

| Card | Texts | E-mail | Statement PDF (usual password) |
|---|---|---|---|
| American Express Platinum Reserve | Spends and bill alerts | Bill notices (Amex India e-mails a notice, not the PDF) and spend alerts | Download it from Amex and add it in Inbox |
| SBI Card Cashback | Spends, bill and due alerts | Statements and spend alerts | Opens with date of birth (DDMMYYYY) and the card's last four digits |
| Kiwi (YES BANK RuPay) | UPI spends from the card, bill and due alerts | Statements from Kiwi or YES BANK, and alerts | YES BANK's open with the first four letters of your name in capitals and DDMM of your date of birth; Kiwi does not say how its own PDF is locked, so Kosh asks once and remembers it |
| ICICI Bank Amazon Pay | Spends and bill alerts | Statements and spend alerts | Opens with the first four letters of your name in small letters and DDMM |
| HDFC Bank Swiggy | Spends, bill and due alerts | Statements and spend alerts | Opens with the first four letters of your name in capitals and DDMM |

Kosh tries these passwords from the unlock details you add in **Settings**; it never stores
a bank password in its code. HDFC Bank stops texting UPI payments of ₹500 or less from 1 January 2027 and
ICICI Bank stops texting payments of ₹500 or less from 7 January 2027; both keep e-mailing them, which is
why Kosh also reads card alert e-mails. A spend that arrives as both a text and an e-mail is saved once.

## Card reward rates

Rates are a starting point and banks change them often. The cards below were checked against each bank's
own pages in December 2026; other cards in the list show as not yet checked in the app. On any card,
**Reward rates** lets you set your own, and yours always win.

- [HDFC Bank Millennia](https://www.hdfcbank.com/personal/products/cards/millennia-cards/millennia-credit-card)
- [HDFC Bank Swiggy](https://www.hdfc.bank.in/credit-cards/swiggy-hdfc-bank-credit-card), [Swiggy Ornge](https://www.hdfc.bank.in/credit-cards/swiggy-ornge-hdfc-bank-credit-card) and [Swiggy BLCK](https://www.hdfc.bank.in/credit-cards/swiggy-blck-hdfc-bank-credit-card)
- [ICICI Bank Amazon Pay](https://www.icici.bank.in/personal-banking/cards/credit-card/amazon-pay-credit-card)
- [SBI Card Cashback](https://www.sbicard.com/sbi-card-en/assets/docs/pdf/cashback-revised.pdf) (caps revised from 1 April 2026)
- [American Express Platinum Reserve](https://www.americanexpress.com/in/credit-cards/platinum-reserve-credit-card/)
- [Kiwi (YES BANK RuPay on UPI)](https://gokiwi.in/rewards-policy-v2), from Kiwi's rewards policy
- [Axis Bank ACE](https://www.axis.bank.in/cards/credit-card/axis-bank-ace-credit-card)
- [Flipkart Axis Bank](https://www.axis.bank.in/cards/credit-card/flipkart-axisbank-credit-card)
- [HSBC Live+](https://www.hsbc.co.in/credit-cards/products/live-plus)

## Development

Plain ES modules, no build step. Serve the folder with any static server:

```sh
python3 -m http.server 8000
```

Tests use made-up PDFs in `tests/fixtures` and, for the mail bridge, a local IMAP test server with
fictional mail:

```sh
npm install                      # imapflow for the bridge, hoodiecrow-imap for its tests
npm test                         # statement readers, the bridge, and the Yahoo flow end to end
python3 tests/make_fixtures.py   # rebuild the PDFs (needs reportlab and pypdf)
```

GitHub runs the same tests on Node 20 and 22 for every push to `main` and every pull request, then
publishes the app to GitHub Pages once the tests on `main` pass (`.github/workflows/ci-cd.yml`). For that,
set **Settings → Pages → Source** to **GitHub Actions** once. The mail bridge deploys through Vercel's own
GitHub link: every push to `main` updates it, and every pull request gets a preview.

To run the bridge on your computer against a test IMAP server, set `KOSH_BRIDGE_TEST_IMAP=host:port`;
it points every mailbox at that plain IMAP server and is ignored on Vercel.

After changing any file, bump `VERSION` in `sw.js` so installed copies pick up the change.

| Folder | What is in it |
|---|---|
| `js/parse` | PDF text, password guesses, readers for each statement type, Claude extraction |
| `js/mail` | Gmail connector (Claude), Gmail and Outlook APIs and the mail bridge client (self-hosted), search queries, sync |
| `api` | The mail bridge, a Vercel function that reads Yahoo, AOL and iCloud Mail over IMAP (imapflow, MIT) |
| `js/pages` | One file per screen |
| `js/data` | Card catalog, categories, sample data |
| `vendor` | Preact 10.29.8 and hooks (MIT), htm 3.1.1 (Apache-2.0), PDF.js 5.4.624 (Apache-2.0) |

Kosh is not made by, or connected to, any bank, card company, insurer, EPFO or other app.
