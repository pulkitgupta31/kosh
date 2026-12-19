# Synthetic statements for parser tests (fictional people and numbers).
import io, sys
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas
from pypdf import PdfReader, PdfWriter
OUT = sys.argv[1]

def pdf(name, rows, password=None, algo="RC4-128"):
    buf = io.BytesIO(); c = canvas.Canvas(buf, pagesize=A4); w, h = A4; y = h - 50
    for row in rows:
        if row == "PAGE":
            c.showPage(); y = h - 50; continue
        size = 9
        if isinstance(row, tuple) and row and row[0] == "H":
            size = 13; row = row[1:]
        cells = row if isinstance(row, (list, tuple)) else [(40, row)]
        c.setFont("Helvetica", size)
        for x, txt in cells:
            c.drawString(x, y, txt)
        y -= size + 7
    c.save()
    data = buf.getvalue()
    if password:
        r = PdfReader(io.BytesIO(data)); wtr = PdfWriter()
        for p in r.pages: wtr.add_page(p)
        wtr.encrypt(user_password=password, owner_password=password + "-own", algorithm=algo)
        b = io.BytesIO(); wtr.write(b); data = b.getvalue()
    open(f"{OUT}/{name}", "wb").write(data)

# HDFC-style: summary as header row + value row, password = first 4 letters (caps) + last 4 card digits
pdf("cc_hdfc.pdf", [
    ("H", (40, "HDFC Bank Credit Card Statement")),
    [(40, "Millennia Credit Card")],
    [(40, "Name : RAHUL SHARMA"), (330, "Statement Date : 18/11/2025")],
    [(40, "Card No : 4893 XXXX XXXX 1234"), (330, "Billing Period : 19/10/2025 to 18/11/2025")],
    [(40, "Payment Due Date"), (200, "Total Dues"), (340, "Minimum Amount Due")],
    [(40, "08/12/2025"), (200, "24,567.89"), (340, "1,230.00")],
    [(40, "Credit Limit"), (200, "Available Credit Limit"), (340, "Available Cash Limit")],
    [(40, "2,50,000"), (200, "2,25,432"), (340, "1,00,000")],
    [(40, "Domestic Transactions")],
    [(40, "Date"), (120, "Transaction Description"), (460, "Amount (in Rs.)")],
    [(40, "20/10/2025"), (120, "SWIGGY BANGALORE"), (460, "456.00")],
    [(40, "21/10/2025"), (120, "AMAZON PAY INDIA PRIVATE LIMITED"), (460, "2,349.00")],
    [(40, "25/10/2025"), (120, "NETFLIX.COM"), (460, "649.00")],
    [(40, "02/11/2025"), (120, "PAYMENT RECEIVED - THANK YOU"), (460, "18,000.00 Cr")],
    [(40, "05/11/2025"), (120, "UBER INDIA SYSTEMS PVT LTD"), (460, "312.50")],
    [(40, "10/11/2025"), (120, "BIGBASKET"), (460, "1,845.30")],
    [(40, "15/11/2025"), (120, "HP PETROL PUMP KORAMANGALA"), (460, "2,000.00")],
    [(40, "Reward Points Summary")],
    [(40, "Opening Balance"), (160, "Earned"), (260, "Redeemed"), (360, "Closing Balance")],
    [(40, "1,200"), (160, "245"), (260, "0"), (360, "1,445")],
], password="RAHU1234")

# SBI-style: "Label: value" lines, D/C suffixes, DDMMYYYY + last 4 password, AES
pdf("cc_sbi.pdf", [
    ("H", (40, "SBI Card")),
    [(40, "SimplyCLICK SBI Card Monthly Statement")],
    [(40, "Credit Card Number: XXXX XXXX XXXX 5678")],
    [(40, "Statement Date: 12 Nov 2025")],
    [(40, "Payment Due Date: 02 Dec 2025")],
    [(40, "Total Amount Due: Rs. 8,214.00")],
    [(40, "Minimum Amount Due: Rs. 410.00")],
    [(40, "Credit Limit: Rs. 1,80,000.00"), (300, "Available Credit Limit: Rs. 1,71,786.00")],
    [(40, "TRANSACTIONS FOR THE STATEMENT PERIOD")],
    [(40, "14 Oct 25"), (110, "FLIPKART INTERNET PVT LTD"), (420, "3,499.00 D")],
    [(40, "18 Oct 25"), (110, "ZOMATO LTD"), (420, "389.00 D")],
    [(40, "22 Oct 25"), (110, "PAYMENT RECEIVED BBPS"), (420, "5,000.00 C")],
    [(40, "30 Oct 25"), (110, "SPOTIFY INDIA"), (420, "119.00 D")],
    [(40, "05 Nov 25"), (110, "APOLLO PHARMACY"), (420, "1,207.00 D")],
], password="010119905678", algo="AES-128")

# CAMS CAS, password = PAN
pdf("cas_cams.pdf", [
    ("H", (40, "Consolidated Account Statement")),
    [(40, "CAMS Mailback Service"), (300, "01-Apr-2025 To 30-Nov-2025")],
    [(40, "Email Id: rahul@example.com"), (300, "PAN: ABCDE1234F")],
    [(40, "Axis Mutual Fund")],
    [(40, "Folio No: 91234567/89"), (200, "KYC: OK  PAN: OK")],
    [(40, "B205-Axis Bluechip Fund - Direct Growth - ISIN: INF846K01DP8(Advisor: DIRECT) Registrar : KFINTECH")],
    [(40, "Opening Unit Balance: 1,000.000")],
    [(40, "10-Apr-2025"), (110, "Purchase-SIP"), (260, "5,000.00"), (330, "110.230"), (400, "45.36"), (460, "1,110.230")],
    [(40, "Closing Unit Balance: 1,210.450  NAV on 28-Nov-2025: INR 58.12")],
    [(40, "Total Cost Value: 55,000.00  Market Value on 28-Nov-2025: INR 70,351.35")],
    [(40, "PPFAS Mutual Fund")],
    [(40, "Folio No: 12345678"), (200, "KYC: OK  PAN: OK")],
    [(40, "PP001ZG-Parag Parikh Flexi Cap Fund - Direct Plan Growth - ISIN: INF879O01027(Advisor: DIRECT) Registrar : CAMS")],
    [(40, "Closing Unit Balance: 2,345.678  NAV on 28-Nov-2025: INR 92.4500  Total Cost Value: 1,50,000.00")],
    [(40, "Market Value on 28-Nov-2025: INR 2,16,857.93")],
], password="ABCDE1234F")

# EPF passbook (no password)
pdf("epf.pdf", [
    ("H", (40, "Employees' Provident Fund Organisation, India")),
    [(40, "Member Passbook")],
    [(40, "Establishment ID/Name"), (170, "MHBAN0012345000 / ACME TECHNOLOGIES PRIVATE LIMITED")],
    [(40, "Member ID/Name"), (170, "MHBAN00123450000012345 / RAHUL SHARMA")],
    [(40, "UAN"), (170, "100123456789"), (300, "Date of Birth"), (400, "01-01-1990")],
    [(40, "Wage Month"), (95, "Transaction Date"), (165, "Type"), (195, "Particulars"), (330, "EPF Wages"), (380, "EPS Wages"), (430, "Employee"), (480, "Employer"), (530, "Pension")],
    [(40, "OB Int. Updated upto 31/03/2025"), (430, "2,45,600"), (480, "80,210"), (530, "96,000")],
    [(40, "Apr-2025"), (95, "15-05-2025"), (165, "CR"), (195, "Cont. For Due-Month 052025"), (330, "50,000"), (380, "15,000"), (430, "6,000"), (480, "4,750"), (530, "1,250")],
    [(40, "May-2025"), (95, "15-06-2025"), (165, "CR"), (195, "Cont. For Due-Month 062025"), (330, "50,000"), (380, "15,000"), (430, "6,000"), (480, "4,750"), (530, "1,250")],
    [(40, "Jun-2025"), (95, "15-07-2025"), (165, "CR"), (195, "Cont. For Due-Month 072025"), (330, "50,000"), (380, "15,000"), (430, "6,000"), (480, "4,750"), (530, "1,250")],
])

# Health policy schedule (no password)
pdf("policy_health.pdf", [
    ("H", (40, "Star Health and Allied Insurance Co. Ltd.")),
    [(40, "Policy Schedule - Family Health Optima Insurance Plan")],
    [(40, "Policy Number: P/141111/01/2025/012345"), (330, "Plan Name: Family Health Optima")],
    [(40, "Period of Insurance From: 15/03/2025"), (330, "Policy Period To: 14/03/2026")],
    [(40, "Sum Insured: Rs. 10,00,000"), (330, "Total Premium: Rs. 24,312.00")],
    [(40, "Premium Payment Mode: Yearly"), (330, "Nominee Name: Priya Sharma")],
])

# Home loan statement
pdf("loan_home.pdf", [
    ("H", (40, "HDFC Bank - Home Loan Statement of Account")),
    [(40, "Loan Account No: XXXXXXXX9876"), (330, "Statement Date: 01/12/2025")],
    [(40, "Loan Amount: Rs. 45,00,000"), (330, "Rate of Interest: 8.50 %")],
    [(40, "Tenure: 240 months"), (330, "EMI Amount: Rs. 39,052")],
    [(40, "Principal Outstanding: Rs. 41,23,456.78"), (330, "Next EMI Due Date: 05/01/2026")],
    [(40, "First EMI Date: 05/04/2022")],
])
# ICICI-style savings account "Statement of Transactions" (no password): one amount per row in a Withdrawal
# or Deposit column, a short name above each row and the UPI remark wrapped below it, a page break, and a
# legend at the end that mentions loans and cards.
W, D, B = 395, 462, 530
def txn(no, date, amt, bal, col):
    return [(40, str(no)), (70, date), (W if col == "w" else D, amt), (B, bal)]
pdf("bank_icici.pdf", [
    ("H", (90, "Statement of Transactions in Account no. 000101234567 in INR for the period December 1, 2026 - December 19, 2026")),
    [(40, "DEMO USER"), (360, "Your Base Branch: ICICI BANK LIMITED,")],
    [(40, "1, SAMPLE ROAD, MUMBAI"), (360, "SAMPLE BRANCH, MUMBAI, MH, IN")],
    [(70, "Transaction"), (W, "Withdrawal"), (D, "Deposit"), (B, "Balance")],
    [(40, "S No."), (120, "Cheque Number"), (200, "Transaction Remarks")],
    [(70, "Date"), (W, "Amount (INR)"), (D, "Amount (INR)"), (B, "(INR)")],
    [(200, "RAVI KUMAR")],
    txn(1, "01.12.2026", "5000.00", "15000.00", "d"),
    [(200, "UPI/RAVI KUMAR/XXvi@okaxis/UPI/AXIS")],
    [(200, "BANK/600000000701/AXIabc123def456")],
    [(200, "7890ab")],
    [(200, "TEA SHOP")],
    txn(2, "03.12.2026", "250.00", "14750.00", "w"),
    [(200, "UPI/TEA SHOP/XXop@ybl/Send Money/Kotak")],
    [(200, "Mahi/600000000702/AXB1A2B3C4D5E6F")],
    [(200, "Internet b")],
    txn(3, "05.12.2026", "12000.00", "2750.00", "w"),
    [(200, "BIL/INFT/FL00000001/Personal Loan XX00001 EMI")],
    "PAGE",
    [(540, "2")],
    [(70, "Transaction"), (W, "Withdrawal"), (D, "Deposit"), (B, "Balance")],
    [(40, "S No."), (120, "Cheque Number"), (200, "Transaction Remarks")],
    [(70, "Date"), (W, "Amount (INR)"), (D, "Amount (INR)"), (B, "(INR)")],
    [(200, "ACME PVT L")],
    txn(4, "10.12.2026", "30000.00", "32750.00", "d"),
    [(200, "NEFT-ACME0001-ACME PVT LTD-SALARY")],
    [(200, "DEMO USER")],
    txn(5, "19.12.2026", "100.00", "32650.00", "w"),
    [(200, "UPI/DEMO USER/XX48@goaxb/Send")],
    [(200, "Money/HSBC/600000000705/AXB9F8E7D6C5B4A")],
    [(40, "Sincerly,")],
    [(40, "Team ICICI Bank")],
    [(40, "Legends for transactions in your Account Statement")],
    [(40, "LNPY - Linked loan payment"), (300, "VPS/IPS - Debit card transaction")],
    [(40, "PAVC - Pay any Visa credit card"), (300, "IMPS - Immediate Payment Service")],
])
print("fixtures written")
