"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.seedFinance = seedFinance;
/**
 * Phase 4 seed: finance — chart of accounts, funds, donations with receipts
 * and BALANCED posted journal entries, pledges, expenses, bank data.
 * Deterministic; runs as the owner role.
 */
const drizzle_orm_1 = require("drizzle-orm");
const schema_1 = require("../src/schema");
function mulberry32(seed) {
    let a = seed;
    return () => {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
const rand = mulberry32(20260404);
const randInt = (min, max) => min + Math.floor(rand() * (max - min + 1));
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
/** Chart of accounts (codes are tenant data, seeded identically per church). */
const CHART = [
    { code: '1000', name: 'Cash on Hand', type: 'asset' },
    { code: '1010', name: 'Mobile Money Wallet', type: 'asset' },
    { code: '1020', name: 'Bank Account', type: 'asset' },
    { code: '2000', name: 'Accrued Liabilities', type: 'liability' },
    { code: '3000', name: 'Church Equity', type: 'equity' },
    { code: '4000', name: 'Tithes Income', type: 'income' },
    { code: '4010', name: 'Offerings Income', type: 'income' },
    { code: '4020', name: 'Missions Income', type: 'income' },
    { code: '4030', name: 'Building Fund Income', type: 'income' },
    { code: '4040', name: 'Welfare Income', type: 'income' },
    { code: '5000', name: 'Ministry Expenses', type: 'expense' },
    { code: '5010', name: 'Utilities', type: 'expense' },
    { code: '5020', name: 'Welfare Disbursements', type: 'expense' },
    { code: '5030', name: 'Media & Equipment', type: 'expense' },
];
const FUND_DEFS = [
    { name: 'Tithes', accountCode: '4000', restricted: false, description: 'General tithes.' },
    { name: 'Offerings', accountCode: '4010', restricted: false, description: 'Sunday and midweek offerings.' },
    { name: 'Missions', accountCode: '4020', restricted: true, description: 'Missions and church planting.' },
    { name: 'Building Fund', accountCode: '4030', restricted: true, description: 'Sanctuary construction project.' },
    { name: 'Welfare Fund', accountCode: '4040', restricted: true, description: 'Benevolence and member support.' },
];
async function seedFinance(db, input) {
    const { hkmTenantId, lwcTenantId, hkmMemberIds, hkmTreasuryMemberId } = input;
    // ── Chart of accounts + funds + period (both churches) ──────────────────
    const accountRows = await db
        .insert(schema_1.accounts)
        .values([
        ...CHART.map((a) => ({ tenantId: hkmTenantId, code: a.code, name: a.name, type: a.type })),
        ...CHART.map((a) => ({ tenantId: lwcTenantId, code: a.code, name: a.name, type: a.type })),
    ])
        .returning({ id: schema_1.accounts.id, tenantId: schema_1.accounts.tenantId, code: schema_1.accounts.code });
    const hkmAccount = (code) => accountRows.find((a) => a.tenantId === hkmTenantId && a.code === code).id;
    const lwcAccount = (code) => accountRows.find((a) => a.tenantId === lwcTenantId && a.code === code).id;
    const fundRows = await db
        .insert(schema_1.funds)
        .values([
        ...FUND_DEFS.map((f) => ({
            tenantId: hkmTenantId,
            name: f.name,
            description: f.description,
            accountId: hkmAccount(f.accountCode),
            isRestricted: f.restricted,
        })),
        ...FUND_DEFS.slice(0, 3).map((f) => ({
            tenantId: lwcTenantId,
            name: f.name,
            description: f.description,
            accountId: lwcAccount(f.accountCode),
            isRestricted: f.restricted,
        })),
    ])
        .returning({ id: schema_1.funds.id, tenantId: schema_1.funds.tenantId, name: schema_1.funds.name, accountId: schema_1.funds.accountId });
    const hkmFunds = fundRows.filter((f) => f.tenantId === hkmTenantId);
    const periodRows = await db
        .insert(schema_1.fiscalPeriods)
        .values([
        { tenantId: hkmTenantId, name: 'FY 2025', startsAt: '2025-01-01', endsAt: '2025-12-31', status: 'closed' },
        { tenantId: hkmTenantId, name: 'FY 2026', startsAt: '2026-01-01', endsAt: '2026-12-31', status: 'open' },
        { tenantId: lwcTenantId, name: 'FY 2026', startsAt: '2026-01-01', endsAt: '2026-12-31', status: 'open' },
    ])
        .returning({ id: schema_1.fiscalPeriods.id, tenantId: schema_1.fiscalPeriods.tenantId, name: schema_1.fiscalPeriods.name });
    const hkmPeriod = periodRows.find((p) => p.tenantId === hkmTenantId && p.name === 'FY 2026');
    // ── HKM donations (6 months) + receipts + balanced posted entries ──────
    const CHANNEL_ACCOUNT = {
        cash: '1000',
        mobile_money: '1010',
        bank: '1020',
    };
    const channels = ['cash', 'cash', 'mobile_money', 'mobile_money', 'mobile_money', 'bank'];
    const today = new Date();
    const receiptSeq = 0;
    const donationValues = [];
    for (let daysAgo = 180; daysAgo >= 0; daysAgo -= 1) {
        const d = new Date(today);
        d.setDate(d.getDate() - daysAgo);
        const dow = d.getDay();
        // giving clusters on Sundays and midweek services
        const sessions = dow === 0 ? 3 : dow === 3 ? 1 : rand() < 0.15 ? 1 : 0;
        for (let s = 0; s < sessions; s++) {
            const fund = pick(hkmFunds);
            const isTithe = fund.name === 'Tithes';
            const amount = isTithe ? randInt(5, 90) * 100 : randInt(2, 40) * 50;
            donationValues.push({
                tenantId: hkmTenantId,
                memberId: rand() < 0.6 ? pick(hkmMemberIds) : null,
                fundId: fund.id,
                amount: amount.toFixed(2),
                currency: 'KES',
                channel: pick(channels),
                donationDate: d.toISOString().slice(0, 10),
                status: 'completed',
                notes: null,
            });
        }
    }
    const donationRows = await db
        .insert(schema_1.donations)
        .values(donationValues)
        .returning({ id: schema_1.donations.id, fundId: schema_1.donations.fundId, amount: schema_1.donations.amount, channel: schema_1.donations.channel, donationDate: schema_1.donations.donationDate });
    await db.insert(schema_1.paymentTransactions).values(donationRows.map((donation, i) => ({
        tenantId: hkmTenantId,
        donationId: donation.id,
        provider: 'simulated',
        providerRef: `SIM-${String(i).padStart(6, '0')}`,
        status: 'completed',
        amount: donation.amount,
        currency: 'KES',
        payload: JSON.stringify({ simulated: true, channel: donation.channel }),
    })));
    await db.insert(schema_1.receipts).values(donationRows.map((donation, i) => ({
        tenantId: hkmTenantId,
        donationId: donation.id,
        receiptNumber: `RCT-2026-${String(i + 1).padStart(5, '0')}`,
    })));
    // Journal entries: one per donation, always balanced.
    const entryValues = donationRows.map((donation) => ({
        tenantId: hkmTenantId,
        fiscalPeriodId: hkmPeriod.id,
        entryDate: donation.donationDate,
        reference: 'GIVING',
        description: 'Giving recorded',
        status: 'draft',
    }));
    const entryRows = await db
        .insert(schema_1.journalEntries)
        .values(entryValues)
        .returning({ id: schema_1.journalEntries.id });
    const fundById = new Map(hkmFunds.map((f) => [f.id, f]));
    const lineValues = donationRows.flatMap((donation, i) => {
        const fund = fundById.get(donation.fundId);
        const debitAccount = hkmAccount(CHANNEL_ACCOUNT[donation.channel] ?? '1000');
        return [
            {
                tenantId: hkmTenantId,
                entryId: entryRows[i].id,
                accountId: debitAccount,
                debit: donation.amount,
                credit: '0.00',
                memo: `${donation.channel.replace('_', ' ')} giving`,
            },
            {
                tenantId: hkmTenantId,
                entryId: entryRows[i].id,
                accountId: fund.accountId,
                debit: '0.00',
                credit: donation.amount,
                memo: fund.name,
            },
        ];
    });
    await db.insert(schema_1.journalLines).values(lineValues);
    // A few expense entries (posted): debit expense, credit cash.
    const expenseDefs = [
        { title: 'Sunday service refreshments', amount: '4500.00', category: 'ministry', account: '5000' },
        { title: 'Electricity bill — December', amount: '12800.00', category: 'utilities', account: '5010' },
        { title: 'Welfare support — bereaved family', amount: '20000.00', category: 'welfare', account: '5020' },
        { title: 'Livestream camera repair', amount: '9500.00', category: 'media', account: '5030' },
        { title: 'Youth camp transport deposit', amount: '30000.00', category: 'ministry', account: '5000' },
    ];
    for (const expense of expenseDefs) {
        const [entry] = await db
            .insert(schema_1.journalEntries)
            .values({
            tenantId: hkmTenantId,
            fiscalPeriodId: hkmPeriod.id,
            entryDate: new Date(today.getTime() - randInt(5, 60) * 86400000).toISOString().slice(0, 10),
            reference: 'EXPENSE',
            description: expense.title,
            status: 'draft',
        })
            .returning({ id: schema_1.journalEntries.id });
        await db.insert(schema_1.journalLines).values([
            { tenantId: hkmTenantId, entryId: entry.id, accountId: hkmAccount(expense.account), debit: expense.amount, credit: '0.00', memo: expense.title },
            { tenantId: hkmTenantId, entryId: entry.id, accountId: hkmAccount('1000'), debit: '0.00', credit: expense.amount, memo: 'Cash payment' },
        ]);
    }
    // Post all seeded entries in one verified batch — the balance
    // constraint trigger validates every entry during this update.
    await db.execute((0, drizzle_orm_1.sql) `UPDATE journal_entries SET status = 'posted', posted_at = now() WHERE tenant_id = ${hkmTenantId} AND status = 'draft'`);
    // ── Pledges ──────────────────────────────────────────────────────────────
    const buildingFund = hkmFunds.find((f) => f.name === 'Building Fund');
    const missionsFund = hkmFunds.find((f) => f.name === 'Missions');
    await db.insert(schema_1.pledges).values(hkmMemberIds.slice(0, 10).map((memberId, i) => {
        const amount = randInt(10, 100) * 500;
        const fulfilled = i < 4 ? (amount * randInt(2, 8) / 10).toFixed(2) : '0.00';
        return {
            tenantId: hkmTenantId,
            memberId,
            fundId: i % 2 === 0 ? buildingFund.id : missionsFund.id,
            amount: amount.toFixed(2),
            fulfilledAmount: fulfilled,
            dueDate: '2027-06-30',
            status: Number(fulfilled) >= amount ? 'fulfilled' : 'open',
        };
    }));
    // ── Expense requests (approval workflow states) ─────────────────────────
    const expenseRequestDefs = [
        { title: 'Choir robes (12 pieces)', amount: '36000.00', category: 'ministry', status: 'submitted' },
        { title: 'Water tank replacement — Ruai', amount: '24500.00', category: 'utilities', status: 'submitted' },
        { title: 'Children ministry supplies', amount: '8000.00', category: 'ministry', status: 'approved' },
        { title: 'Sound mixer rental (youth camp)', amount: '15000.00', category: 'media', status: 'approved' },
        { title: 'Guest preacher honorarium', amount: '10000.00', category: 'ministry', status: 'paid' },
        { title: 'Photography for thanksgiving', amount: '6500.00', category: 'media', status: 'rejected' },
    ];
    await db.insert(schema_1.expenses).values(expenseRequestDefs.map((request) => ({
        tenantId: hkmTenantId,
        requestedByMemberId: hkmTreasuryMemberId,
        title: request.title,
        amount: request.amount,
        category: request.category,
        status: request.status,
        decidedByMemberId: ['approved', 'paid', 'rejected'].includes(request.status) ? hkmTreasuryMemberId : null,
        decidedAt: ['approved', 'paid', 'rejected'].includes(request.status) ? new Date() : null,
        notes: 'Seeded demo expense request.',
    })));
    // ── Bank account + transactions ──────────────────────────────────────────
    const [bankAccount] = await db
        .insert(schema_1.bankAccounts)
        .values([
        { tenantId: hkmTenantId, name: 'Main Operating Account', bankName: 'Equity Bank', accountMask: '****8821', currency: 'KES' },
        { tenantId: lwcTenantId, name: 'Operating Account', bankName: 'KCB Bank', accountMask: '****5510', currency: 'KES' },
    ])
        .returning({ id: schema_1.bankAccounts.id });
    const bankTxValues = [];
    for (let i = 0; i < 30; i++) {
        const inbound = rand() < 0.7;
        bankTxValues.push({
            tenantId: hkmTenantId,
            bankAccountId: bankAccount.id,
            transactionDate: new Date(today.getTime() - randInt(0, 90) * 86400000).toISOString().slice(0, 10),
            direction: inbound ? 'in' : 'out',
            amount: (inbound ? randInt(10, 200) * 100 : randInt(5, 80) * 100).toFixed(2),
            reference: `BNK-${String(i + 1).padStart(4, '0')}`,
            reconciled: rand() < 0.75,
        });
    }
    await db.insert(schema_1.bankTransactions).values(bankTxValues);
    // Small LWC donation set.
    const lwcFunds = fundRows.filter((f) => f.tenantId === lwcTenantId);
    const lwcDonations = await db
        .insert(schema_1.donations)
        .values(Array.from({ length: 25 }, () => ({
        tenantId: lwcTenantId,
        memberId: null,
        fundId: pick(lwcFunds).id,
        amount: (randInt(2, 40) * 50).toFixed(2),
        currency: 'KES',
        channel: pick(['cash', 'mobile_money']),
        donationDate: new Date(today.getTime() - randInt(0, 120) * 86400000).toISOString().slice(0, 10),
        status: 'completed',
    })))
        .returning({ id: schema_1.donations.id });
    await db.insert(schema_1.receipts).values(lwcDonations.map((donation, i) => ({
        tenantId: lwcTenantId,
        donationId: donation.id,
        receiptNumber: `LWC-RCT-${String(i + 1).padStart(4, '0')}`,
    })));
}
