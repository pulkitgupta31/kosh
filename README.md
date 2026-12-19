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
- **EPF**: balance, pension (EPS), interest and monthly contributions from the EPF passbook PDF or the EPFO
  balance SMS, and an estimate of today's balance. **Update from EPFO** opens EPFO's passbook site; after you
  sign in there, one share brings the passbook back (see [EPF passbook from EPFO](#epf-passbook-from-epfo-about-five-minutes-once)).
- **Loans**: EMI schedule, balance, interest left, and what a prepayment would save.
- **Insurance**: cover, premiums and renewal reminders.
- **Subscriptions**: renewals from receipts in your mail, plus recurring charges found in card statements.
- **Bank texts**: card spends, UPI payments, other debits, money coming in and card bills from your bank's SMS
  alerts, so this month's spending shows before the statement arrives. Every bank account the texts mention
  is listed, and its balance follows its latest text, and money moved between your own accounts counts as a transfer, not spending. On iPhone a
  Shortcut saves the texts for you.
- **Reminders**: one calendar file (.ics) with every due date for the next 12 months.
- **Locked PDFs**: Indian statements are password protected. Add your name, date of birth, PAN and mobile
  once (they stay on the device) and Kosh tries the usual combinations, including card endings mentioned
  in the e-mail. A password that works is remembered for that sender.

## What it cannot do

- **Bank and card accounts directly.** India's Account Aggregator network only serves RBI-licensed
  institutions, so a personal app cannot join it. Kosh reads statements instead.
- **EPFO directly.** EPFO has no public API for personal apps, and its sign-in has a captcha. You sign in
  yourself and share the passbook PDF back to Kosh, or use the balance SMS. Kosh never asks for your UAN
  password.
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

## Bank texts on iPhone (about ten minutes)

Kosh cannot read your messages itself. So a Shortcut on your iPhone passes each bank text on as it arrives:
it sends the text to a small **texts inbox** on your own mail bridge, and Kosh collects whatever is waiting
each time you open it (or tap **Inbox → Bank texts → Check for new texts**). Nothing to import by hand.
The Shortcut also keeps every text in a file in iCloud Drive, as a backup you can import yourself.

### 1. Give the bridge somewhere to keep texts (once)

The texts inbox is `api/sms.js`, part of the same Vercel project as the mail bridge
(see [Yahoo, AOL and iCloud Mail](#yahoo-aol-and-icloud-mail-your-own-mail-bridge-about-ten-minutes) to
deploy it), and it uses the same `KOSH_BRIDGE_KEY`. Texts wait there in a small Redis database from the
Vercel Marketplace. Upstash Redis has a free plan that is plenty for this.

1. In Vercel, open the bridge's project → **Storage** → **Create Database** (or **Browse Marketplace**) →
   **Upstash** → **Redis**. Pick the free plan and the region nearest you (Mumbai if it is offered).
2. Connect the database to the bridge's project, for all environments. Vercel adds `KV_REST_API_URL` and
   `KV_REST_API_TOKEN` to the project's environment variables by itself. (If you link an Upstash database
   by hand instead, `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` work too.)
3. **Deployments → … → Redeploy**, so the bridge picks the new variables up.
4. Open `https://your-kosh.vercel.app/api/sms` in a browser. It should say `"ready":true` and
   `"storage":true`.
5. In Kosh, check **Settings → Yahoo, AOL and iCloud** has your bridge address and key. Kosh collects texts
   from the same bridge, even if you do not read any Yahoo, AOL or iCloud mailbox.

The inbox keeps only texts Kosh reads as bank alerts: anything else the Shortcut sends (a friend's message
that happens to say `Rs`) is dropped on arrival. Each text is deleted as soon as Kosh has saved it on your
phone, and after 30 days if Kosh never collects it. Up to 1,000 texts can wait at once. Requests without the
bridge key are refused, and the bridge never logs a text.

### 2. Make the automation (iOS 17 or later), in the **Shortcuts** app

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
   `kosh-sms.txt` in the **Shortcuts** folder of iCloud Drive, and turn on **Make New Line**. This is the
   backup; keep it before the next action, so a text is saved even when the phone is offline.
5. Add the action **Get Contents of URL**:
   - URL: `https://your-kosh.vercel.app/api/sms` (your bridge's address, ending in `/api/sms`).
   - Tap **Show More**. **Method**: **POST**.
   - **Headers** → **Add new header**: key `X-Kosh-Key`, value your bridge key (`KOSH_BRIDGE_KEY`).
   - **Request Body**: **JSON**. Add three **Text** fields: `text` set to **Shortcut Input** (**Content**),
     `date` set to **Current Date** (ISO 8601, with the time), and, if your iPhone offers it, `from` set to
     **Shortcut Input** (**Sender**).
6. Tap **Done**. Make the same automation three more times, with **Message Contains** set to `INR`,
   `debited` and `credited`, because banks word their texts differently. A text caught twice is kept once.
   (Or make one Shortcut with steps 3 to 5 and have each automation run it.)

To check it, open **Inbox → Bank texts** in Kosh after the next bank text: it says when it last checked and
what came in. If the bridge cannot be reached, the text still waits in `kosh-sms.txt`.

The saved file looks like this (made-up texts):

```text
=== Kosh SMS ===
2026-12-18T20:15:40+05:30
Spent Rs.1,250.00 On HDFC Bank Card 1234 At SWIGGY On 2026-12-18:20:15:33
=== Kosh SMS ===
2026-12-18T21:02:10+05:30
Sent Rs.450.00 From HDFC Bank A/C *5678 To AMIT VERMA On 18/12/26 Ref 600000000001
```

**The backup file**: to bring in texts the bridge missed, **Inbox → Bank texts → Import texts file**, then
**Browse → iCloud Drive → Shortcuts → kosh-sms.txt**. Texts Kosh already has are skipped.

However they arrive, card spends are matched to your cards by their last four digits and show on the card under **Since the last bill**, and every spend counts in **Spending** on Home until the statement with
it is imported. Bill texts add the bill and its due date. **Undo** on the Inbox entry removes what that
import added. You can also paste one or more texts in **Inbox → Paste text** (put a blank line between texts).

Kosh reads spends, UPI and account debits, ATM withdrawals, money coming into an account, balance texts and
card bill alerts. It skips OTPs, offers, card refunds and card payments, declined or failed payments, payments
that are only scheduled, and texts from anyone other than a bank. It keeps only the amount, who paid or was
paid, the date, the card or account ending and the balance, never the text itself. Bank texts carry less than
a statement, so the statement PDF is still the full record.

**Bank accounts and balances.** Every bank account your texts mention is listed on **Money → Bank accounts**
by bank and ending (`HDFC Bank ••1234`), never the whole number. A text that moves money in or out of an
account adds it if Kosh does not have it yet; until a text shows its balance (`Avl Bal`), it says **Balance not
known yet**, and you can tap it to type the balance. After that, every text for the account keeps the balance up
to date: the balance the bank writes in the text wins, and a text without one adds or takes off its amount. One
account shown with different masks (`XX765`, `XX0765`) is listed once. Card spends, debit card spends, ATM
withdrawals and endings of your saved cards never add a bank account. Texts saved before this added their
accounts once, the first time Kosh opened after the update. Bank accounts are kept apart from investments:
add one yourself with **Money → Bank accounts → Add** (bank and the last four digits). Tap an account to see
every money-in and money-out Kosh has for it, month by month, and tap a transaction for its details. A statement PDF
only replaces a balance that is older than the statement, and **Undo** on an import removes the accounts it
added and puts the balances back as they were.

**Bank account statements.** Upload a savings account statement or transaction history PDF (ICICI's
"Statement of Transactions" is read today; statements laid out like it, with Withdrawal, Deposit and Balance
columns, should read too) in **Inbox**. Kosh sets the account's balance from it and adds each transaction to the
account, so its page on **Money → Bank accounts** shows the whole month. Whether a row is money out or in comes
from the balance after it. Importing the same statement again adds nothing.

**Each payment counted once.** The same payment often reaches Kosh more than once: as a bank text, as the
bank's alert e-mail, and for a card, as a line in the card's statement. A text and an alert e-mail are one
payment when they agree on money in or out, the amount, the day (one day apart at most), the account or card
ending, the bank, and the bank's reference number where both show one. Kosh keeps one record with the most of
both (the payee's name, the longer ending, a balance only the e-mail gave). Two texts are never merged, and each
record takes one e-mail at most, so two real payments of the same amount on one day stay two. Card spends from
texts and e-mails stop counting once the card's statement covering their date is imported, also when the card
was added after the text came in. A bank account statement's transactions are matched the same way, so a
payment already saved from a text or e-mail is counted once.

**Transfers between your own accounts.** Money going out of one of your accounts and the same amount coming
into another of yours within a day is marked as a transfer: neither counts in **Spending**. Both texts reached
your phone, so both accounts are yours. If two payments of the same amount could pair either way, Kosh leaves
them as they are. A transfer that was saved as spending before Kosh read money-in texts is fixed the next time
you import the file.

The file holds every text that contains `Rs`, `INR`, `debited` or `credited`, including any from people you know. It
stays in your iCloud Drive. To start it afresh, delete `kosh-sms.txt` in the Files app; the Shortcut makes
a new one with the next text.

## EPF passbook from EPFO (about five minutes, once)

EPFO cannot hand your passbook to another app, and only you should sign in there (UAN, password and a
captcha). So the trip is: Kosh opens EPFO, you sign in and open the passbook, one share sends the PDF to the
**documents inbox** on your own bridge (`api/docs.js`), and Kosh reads it the moment you switch back.

It uses the same Vercel project, `KOSH_BRIDGE_KEY` and Upstash Redis as [Bank texts on iPhone](#bank-texts-on-iphone-about-ten-minutes);
nothing new to set up on Vercel. `https://your-kosh.vercel.app/api/docs` should say `"ready":true` and
`"storage":true`.

### Make the Shortcut "Send to Kosh" (iOS 17 or later), in the **Shortcuts** app

1. **Shortcuts → +**. Name it `Send to Kosh`.
2. Tap **ⓘ** (or the name at the top → **Details**) and turn on **Show in Share Sheet**. Back in the editor, tap
   the blue word in **Receive … input from Share Sheet** and choose only **PDFs**. Set **If there's no input**
   to **Stop and Respond**.
3. Add the action **Base64 Encode**. Its input is **Shortcut Input**. Tap the arrow on the action and set
   **Line Breaks** to **None**.
4. Add the action **Get Contents of URL**:
   - URL: `https://your-kosh.vercel.app/api/docs` (your bridge's address, ending in `/api/docs`).
   - Tap **Show More**. **Method**: **POST**.
   - **Headers** → **Add new header**: key `X-Kosh-Key`, value your bridge key (the same as for bank texts).
   - **Request Body**: **JSON**. Add a **Text** field `data` set to **Base64 Encoded**, and a **Text** field
     `name` set to **Shortcut Input** → **Name**.
5. Add the action **Get Dictionary Value**: get **Value** for `message` in **Contents of URL**.
6. Add the action **Show Notification** with **Dictionary Value** in it. Tap **Done**.

### Each time

1. In Kosh, **Money → EPF → Update from EPFO**. EPFO's passbook site opens.
2. Sign in, pick your member ID and open the passbook PDF.
3. Tap **Share → Send to Kosh**. The notification says `Sent to Kosh`.
4. Switch back to Kosh. It reads the passbook straight away and shows the EPF page with the new balance,
   your share, your employer's share, pension, interest and each month's contributions. If it does not, tap
   **Check now**.

A passbook covers one financial year. Share last year's too, and its months are added; nothing is counted
twice, and the balance always comes from the newest passbook. Sharing the same PDF again changes nothing.

The documents inbox keeps only PDFs, at most 3 MB each and 20 at once, until Kosh has read them, and deletes
anything not collected within 3 days. A locked PDF waits there until you unlock it in **Inbox**. Requests
without the bridge key are refused, and the bridge never logs a file. Any other statement PDF Kosh reads
(card bill, CAS, policy) can be shared the same way.

## Privacy

- Statement PDFs are never stored on your phone: Kosh keeps only what it reads from them. The same goes for bank texts.
- PDF unlock details and mail sign-ins stay on the device (`localStorage`), never in the synced data.
- Self-hosted, nothing leaves your phone except requests to Google, Microsoft, your own mail bridge (if you
  add Yahoo, AOL or iCloud) and (if you tap **Update fund prices**) mfapi.in.
- The mail bridge stores no mail. Its key, its address and each app password stay on your phone, and are
  sent to the bridge with each request over https.
- The texts inbox on the bridge holds bank texts only until Kosh collects them (30 days at most), in the
  Upstash database on your own Vercel account. Texts that are not bank alerts are never kept.
- The documents inbox holds a PDF you shared (such as your EPF passbook) only until Kosh reads it, 3 days at
  most, in the same database. Your EPFO sign-in never touches Kosh or the bridge.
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
| `api` | The mail bridge, a Vercel function that reads Yahoo, AOL and iCloud Mail over IMAP (imapflow, MIT), and the texts inbox (`sms.js`) |
| `js/pages` | One file per screen |
| `js/data` | Card catalog, categories, sample data |
| `vendor` | Preact 10.29.8 and hooks (MIT), htm 3.1.1 (Apache-2.0), PDF.js 5.4.624 (Apache-2.0) |

Kosh is not made by, or connected to, any bank, card company, insurer, EPFO or other app.
