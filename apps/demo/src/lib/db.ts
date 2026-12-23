import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import fs from "node:fs";
import { scryptSync, randomBytes } from "node:crypto";

export type Role = "platform_admin" | "owner" | "admin" | "pastor" | "finance" | "member";

export interface Tenant {
  id: number;
  slug: string;
  name: string;
  city: string;
  country: string;
  currency: string;
  plan_code: string;
  is_active: number;
  created_at: string;
}

export interface User {
  id: number;
  tenant_id: number | null;
  email: string;
  full_name: string;
  role: Role;
  phone: string;
  is_active: number;
}

const DB_PATH = process.env.CHURCH_DB_PATH || path.join(process.cwd(), "data", "church.db");

// Deterministic RNG so the demo dataset is reproducible.
function mulberry32(seed: number) {
  let a = seed;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function isoDaysAgo(days: number): string {
  const d = new Date(Date.now() - days * 86400000);
  return d.toISOString().slice(0, 10);
}

function openDb(): DatabaseSync {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const db = new DatabaseSync(DB_PATH);
  db.exec("PRAGMA journal_mode = WAL;");
  migrate(db);
  seedIfEmpty(db);
  return db;
}

let _db: DatabaseSync | null = null;
export function getDB(): DatabaseSync {
  if (!_db) {
    const g = globalThis as unknown as { __ccDb?: DatabaseSync };
    if (g.__ccDb) _db = g.__ccDb;
    else {
      _db = openDb();
      g.__ccDb = _db;
    }
  }
  return _db;
}

function migrate(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      price_kes INTEGER NOT NULL,
      max_members INTEGER NOT NULL,
      features TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS tenants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      city TEXT NOT NULL,
      country TEXT NOT NULL,
      currency TEXT NOT NULL DEFAULT 'KES',
      plan_code TEXT NOT NULL DEFAULT 'starter',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER REFERENCES tenants(id),
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL REFERENCES tenants(id),
      member_code TEXT NOT NULL,
      full_name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'member',
      joined_at TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      UNIQUE (tenant_id, member_code)
    );

    CREATE TABLE IF NOT EXISTS families (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL REFERENCES tenants(id),
      name TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS family_members (
      family_id INTEGER NOT NULL REFERENCES families(id),
      member_id INTEGER NOT NULL REFERENCES members(id),
      role_in_family TEXT NOT NULL DEFAULT 'member',
      PRIMARY KEY (family_id, member_id)
    );

    CREATE TABLE IF NOT EXISTS services (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL REFERENCES tenants(id),
      title TEXT NOT NULL,
      service_type TEXT NOT NULL,
      day_of_week TEXT NOT NULL,
      start_time TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS attendance_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL REFERENCES tenants(id),
      service_id INTEGER NOT NULL REFERENCES services(id),
      session_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'recorded',
      recorded_by TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS attendance_headcounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL REFERENCES attendance_sessions(id),
      category TEXT NOT NULL,
      headcount INTEGER NOT NULL DEFAULT 0,
      UNIQUE (session_id, category)
    );

    CREATE TABLE IF NOT EXISTS groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL REFERENCES tenants(id),
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'ministry',
      leader_member_id INTEGER REFERENCES members(id),
      meets_on TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS group_members (
      group_id INTEGER NOT NULL REFERENCES groups(id),
      member_id INTEGER NOT NULL REFERENCES members(id),
      PRIMARY KEY (group_id, member_id)
    );

    CREATE TABLE IF NOT EXISTS funds (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL REFERENCES tenants(id),
      name TEXT NOT NULL,
      restricted INTEGER NOT NULL DEFAULT 0,
      description TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS donations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL REFERENCES tenants(id),
      member_id INTEGER REFERENCES members(id),
      fund_id INTEGER NOT NULL REFERENCES funds(id),
      amount INTEGER NOT NULL,
      channel TEXT NOT NULL DEFAULT 'mpesa',
      reference TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'completed',
      donated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pledges (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL REFERENCES tenants(id),
      member_id INTEGER NOT NULL REFERENCES members(id),
      fund_id INTEGER NOT NULL REFERENCES funds(id),
      amount INTEGER NOT NULL,
      fulfilled_amount INTEGER NOT NULL DEFAULT 0,
      due_date TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS prayer_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL REFERENCES tenants(id),
      member_id INTEGER REFERENCES members(id),
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'new',
      is_private INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS care_cases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL REFERENCES tenants(id),
      member_id INTEGER NOT NULL REFERENCES members(id),
      category TEXT NOT NULL,
      summary TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'normal',
      status TEXT NOT NULL DEFAULT 'open',
      assigned_to INTEGER REFERENCES users(id),
      due_date TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sermons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL REFERENCES tenants(id),
      title TEXT NOT NULL,
      series TEXT NOT NULL DEFAULT '',
      preacher TEXT NOT NULL,
      scripture TEXT NOT NULL DEFAULT '',
      summary TEXT NOT NULL DEFAULT '',
      preached_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL REFERENCES tenants(id),
      title TEXT NOT NULL,
      starts_at TEXT NOT NULL,
      location TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL REFERENCES tenants(id),
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      published_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS contact_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL REFERENCES tenants(id),
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER,
      user_id INTEGER,
      action TEXT NOT NULL,
      entity TEXT NOT NULL DEFAULT '',
      detail TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
}

function seedIfEmpty(db: DatabaseSync) {
  const count = (db.prepare("SELECT COUNT(*) AS c FROM users").get() as { c: number }).c;
  if (count > 0) return;

  const rng = mulberry32(20261223);
  const pick = <T,>(arr: T[]): T => arr[Math.floor(rng() * arr.length)];
  const int = (min: number, max: number) => min + Math.floor(rng() * (max - min + 1));
  const run = (sql: string, ...args: unknown[]) => db.prepare(sql).run(...args);

  // ---- plans ----
  run("INSERT INTO plans (code, name, price_kes, max_members, features) VALUES (?,?,?,?,?)",
    "starter", "Starter", 0, 200, "Public site, members, attendance, giving");
  run("INSERT INTO plans (code, name, price_kes, max_members, features) VALUES (?,?,?,?,?)",
    "growth", "Growth", 2500, 1000, "Starter + groups, pastoral care, prayer wall, announcements");
  run("INSERT INTO plans (code, name, price_kes, max_members, features) VALUES (?,?,?,?,?)",
    "premium", "Premium", 6000, 10000, "Growth + finance workflows, communication hub, API access");

  // ---- tenants ----
  const hkm = run(
    "INSERT INTO tenants (slug, name, city, country, currency, plan_code, is_active, created_at) VALUES (?,?,?,?,?,?,1,?)",
    "hkm", "HKM Ministries", "Nairobi", "Kenya", "KES", "growth", isoDaysAgo(430)
  ).lastInsertRowid as number;

  const grace = run(
    "INSERT INTO tenants (slug, name, city, country, currency, plan_code, is_active, created_at) VALUES (?,?,?,?,?,?,1,?)",
    "grace", "Grace Community Church", "Kisumu", "Kenya", "KES", "starter", isoDaysAgo(180)
  ).lastInsertRowid as number;

  const DEMO_PASSWORD = "Church@2026";
  const pwHash = hashPassword(DEMO_PASSWORD);
  const addUsers: Array<[number | null, string, string, Role, string]> = [
    [null, "platform@churchconnect.dev", "Platform Administrator", "platform_admin", "+254700000001"],
    [hkm, "owner@hkm.example", "David Mwangi", "owner", "+254711100101"],
    [hkm, "admin@hkm.example", "Grace Wanjiru", "admin", "+254711100102"],
    [hkm, "pastor@hkm.example", "Mary Achieng", "pastor", "+254711100103"],
    [hkm, "finance@hkm.example", "Peter Kamau", "finance", "+254711100104"],
    [grace, "owner@grace.example", "Joseph Otieno", "owner", "+254722200201"],
  ];
  for (const [tenantId, email, name, role, phone] of addUsers) {
    run("INSERT INTO users (tenant_id, email, password_hash, full_name, role, phone) VALUES (?,?,?,?,?,?)",
      tenantId, email, pwHash, name, role, phone);
  }

  const pastorUserId = (db.prepare("SELECT id FROM users WHERE email = ?").get("pastor@hkm.example") as { id: number }).id;

  // ---- members ----
  const hkmNames = [
    "David Mwangi", "Grace Wanjiru", "Mary Achieng", "Peter Kamau", "Samuel Kariuki",
    "Esther Njeri", "John Mutua", "Faith Chebet", "Daniel Ochieng", "Ruth Atieno",
    "Stephen Kimani", "Joy Wambui", "Paul Omondi", "Martha Nyambura", "Isaac Kiptoo",
    "Rebecca Cherono", "Joseph Lelei", "Naomi Wairimu", "Caleb Otieno", "Hellen Adhiambo",
    "Simon Mburu", "Lydia Mukami", "Brian Wafula", "Cynthia Anyango",
  ];
  const hkmMemberIds: number[] = [];
  hkmNames.forEach((name, i) => {
    const status = i < 20 ? "member" : i === 20 ? "visitor" : "regular";
    const id = run(
      "INSERT INTO members (tenant_id, member_code, full_name, phone, email, status, joined_at) VALUES (?,?,?,?,?,?,?)",
      hkm, `HKM-${String(i + 1).padStart(4, "0")}`, name,
      `+2547${int(10000000, 99999999)}`, "", status, isoDaysAgo(int(30, 900))
    ).lastInsertRowid as number;
    hkmMemberIds.push(id);
  });

  const graceNames = ["Joseph Otieno", "Sarah Achieng", "Michael Ouma", "Priscah Akinyi", "Victor Ochieng", "Brenda Onyango"];
  const graceMemberIds: number[] = [];
  graceNames.forEach((name, i) => {
    const id = run(
      "INSERT INTO members (tenant_id, member_code, full_name, phone, status, joined_at) VALUES (?,?,?,?,?,?)",
      grace, `GCC-${String(i + 1).padStart(4, "0")}`, name,
      `+2547${int(10000000, 99999999)}`, "member", isoDaysAgo(int(20, 150))
    ).lastInsertRowid as number;
    graceMemberIds.push(id);
  });

  // ---- families ----
  const fam1 = run("INSERT INTO families (tenant_id, name) VALUES (?,?)", hkm, "Mwangi Family").lastInsertRowid as number;
  const fam2 = run("INSERT INTO families (tenant_id, name) VALUES (?,?)", hkm, "Ochieng Family").lastInsertRowid as number;
  run("INSERT INTO family_members (family_id, member_id, role_in_family) VALUES (?,?,?)", fam1, hkmMemberIds[0], "head");
  run("INSERT INTO family_members (family_id, member_id, role_in_family) VALUES (?,?,?)", fam1, hkmMemberIds[6], "spouse");
  run("INSERT INTO family_members (family_id, member_id, role_in_family) VALUES (?,?,?)", fam2, hkmMemberIds[8], "head");
  run("INSERT INTO family_members (family_id, member_id, role_in_family) VALUES (?,?,?)", fam2, hkmMemberIds[9], "spouse");

  // ---- services & attendance ----
  const sunday = run(
    "INSERT INTO services (tenant_id, title, service_type, day_of_week, start_time) VALUES (?,?,?,?,?)",
    hkm, "Sunday Celebration Service", "sunday_service", "Sunday", "09:00"
  ).lastInsertRowid as number;
  run("INSERT INTO services (tenant_id, title, service_type, day_of_week, start_time) VALUES (?,?,?,?,?)",
    hkm, "Midweek Prayer & Word", "prayer", "Wednesday", "18:00");
  run("INSERT INTO services (tenant_id, title, service_type, day_of_week, start_time) VALUES (?,?,?,?,?)",
    hkm, "Youth Service", "youth", "Saturday", "15:00");

  for (let w = 5; w >= 0; w--) {
    const d = isoDaysAgo(w * 7);
    const sid = run(
      "INSERT INTO attendance_sessions (tenant_id, service_id, session_date, status, recorded_by) VALUES (?,?,?,'recorded',?)",
      hkm, sunday, d, "Grace Wanjiru"
    ).lastInsertRowid as number;
    run("INSERT INTO attendance_headcounts (session_id, category, headcount) VALUES (?,?,?)", sid, "adults", int(180, 260));
    run("INSERT INTO attendance_headcounts (session_id, category, headcount) VALUES (?,?,?)", sid, "youth", int(35, 60));
    run("INSERT INTO attendance_headcounts (session_id, category, headcount) VALUES (?,?,?)", sid, "children", int(25, 45));
  }

  const graceSunday = run(
    "INSERT INTO services (tenant_id, title, service_type, day_of_week, start_time) VALUES (?,?,?,?,?)",
    grace, "Sunday Service", "sunday_service", "Sunday", "10:00"
  ).lastInsertRowid as number;
  for (let w = 3; w >= 0; w--) {
    const sid = run(
      "INSERT INTO attendance_sessions (tenant_id, service_id, session_date, status) VALUES (?,?,?,'recorded')",
      grace, graceSunday, isoDaysAgo(w * 7)
    ).lastInsertRowid as number;
    run("INSERT INTO attendance_headcounts (session_id, category, headcount) VALUES (?,?,?)", sid, "adults", int(40, 70));
    run("INSERT INTO attendance_headcounts (session_id, category, headcount) VALUES (?,?,?)", sid, "children", int(5, 15));
  }

  // ---- groups ----
  const groupSpecs: Array<[string, string, string]> = [
    ["Praise & Worship Choir", "ministry", "Saturday"],
    ["Ushering & Protocol", "department", "Sunday"],
    ["Media & Sound", "department", "Sunday"],
    ["Sunday School", "ministry", "Sunday"],
    ["Youth Fellowship", "ministry", "Saturday"],
    ["Hospitality", "department", "Sunday"],
  ];
  groupSpecs.forEach(([name, cat, meets], i) => {
    const gid = run(
      "INSERT INTO groups (tenant_id, name, category, leader_member_id, meets_on) VALUES (?,?,?,?,?)",
      hkm, name, cat, hkmMemberIds[i], meets
    ).lastInsertRowid as number;
    for (let m = 0; m < int(4, 8); m++) {
      try {
        run("INSERT INTO group_members (group_id, member_id) VALUES (?,?)", gid, pick(hkmMemberIds));
      } catch { /* duplicate member in group — ignore */ }
    }
  });
  run("INSERT INTO groups (tenant_id, name, category, meets_on) VALUES (?,?,?,'Sunday')", grace, "Grace Worship Team", "ministry");

  // ---- funds & donations ----
  const fundSpecs: Array<[string, number, string]> = [
    ["General Fund", 0, "Day-to-day ministry operations"],
    ["Building Fund", 1, "Sanctuary expansion project"],
    ["Missions Fund", 1, "Local and regional missions"],
    ["Welfare Fund", 1, "Member support and benevolence"],
  ];
  const fundIds: number[] = [];
  fundSpecs.forEach(([name, restricted, desc]) => {
    fundIds.push(
      run("INSERT INTO funds (tenant_id, name, restricted, description) VALUES (?,?,?,?)", hkm, name, restricted, desc).lastInsertRowid as number
    );
  });
  const graceFund = run("INSERT INTO funds (tenant_id, name, restricted) VALUES (?,?,0)", grace, "General Fund").lastInsertRowid as number;

  const channels = ["mpesa", "mpesa", "mpesa", "cash", "bank"];
  const amounts = [200, 500, 1000, 1500, 2000, 2500, 5000, 7500, 10000];
  for (let i = 0; i < 42; i++) {
    run(
      "INSERT INTO donations (tenant_id, member_id, fund_id, amount, channel, reference, status, donated_at) VALUES (?,?,?,?,?,?,?,?)",
      hkm, rng() < 0.8 ? pick(hkmMemberIds) : null, pick(fundIds), pick(amounts),
      pick(channels), `MPESA-${int(100000, 999999)}`, "completed",
      isoDaysAgo(int(0, 75)) + " 10:30:00"
    );
  }
  for (let i = 0; i < 6; i++) {
    run(
      "INSERT INTO donations (tenant_id, member_id, fund_id, amount, channel, reference, status, donated_at) VALUES (?,?,?,?,?,?,?,?)",
      grace, pick(graceMemberIds), graceFund, pick([200, 500, 1000]), "mpesa",
      `MPESA-${int(100000, 999999)}`, "completed", isoDaysAgo(int(0, 40)) + " 09:00:00"
    );
  }

  run("INSERT INTO pledges (tenant_id, member_id, fund_id, amount, fulfilled_amount, due_date) VALUES (?,?,?,?,?,?)",
    hkm, hkmMemberIds[0], fundIds[1], 100000, 45000, isoDaysAgo(-120));
  run("INSERT INTO pledges (tenant_id, member_id, fund_id, amount, fulfilled_amount, due_date) VALUES (?,?,?,?,?,?)",
    hkm, hkmMemberIds[2], fundIds[1], 50000, 50000, isoDaysAgo(-60));

  // ---- prayer requests ----
  const prayers: Array<[string, string, string, number]> = [
    ["Healing for Mama Njeri", "Mama Njeri is admitted at Kenyatta Hospital. Pray for quick recovery and peace for the family.", "praying", 0],
    ["Job opportunity for Brian", "Brian Wafula is seeking employment after completing his studies. Pray for open doors.", "new", 0],
    ["National exams", "Our candidates begin KCSE this week. Pray for focus and calm.", "praying", 0],
    ["Thanksgiving for new converts", "Eight visitors gave their lives to Christ last Sunday. Glory to God!", "answered", 0],
    ["Restoration of a marriage", "A family in our congregation is walking through a difficult season. Pray for reconciliation.", "new", 1],
  ];
  prayers.forEach(([title, body, status, isPrivate], i) => {
    run(
      "INSERT INTO prayer_requests (tenant_id, member_id, title, body, status, is_private, created_at) VALUES (?,?,?,?,?,?,?)",
      hkm, hkmMemberIds[i], title, body, status, isPrivate, isoDaysAgo(int(1, 20)) + " 08:00:00"
    );
  });

  // ---- care cases ----
  const care: Array<[number, string, string, string, string]> = [
    [0, "hospital_visit", "Follow up on Mama Njeri at Kenyatta Hospital and pray with the family.", "high", "open"],
    [3, "welfare", "Support with food basket after loss of employment.", "normal", "in_progress"],
    [9, "bereavement", "Condolence visit — lost an uncle last week.", "high", "in_progress"],
    [14, "counseling", "Pre-marital counseling sessions for Isaac and Rebecca.", "normal", "open"],
    [21, "welfare", "School fees assistance request for two children.", "normal", "closed"],
  ];
  care.forEach(([mi, category, summary, priority, status]) => {
    run(
      "INSERT INTO care_cases (tenant_id, member_id, category, summary, priority, status, assigned_to, due_date, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
      hkm, hkmMemberIds[mi], category, summary, priority, status, pastorUserId, isoDaysAgo(-int(3, 20)), isoDaysAgo(int(2, 25)) + " 11:00:00"
    );
  });

  // ---- sermons ----
  const sermons: Array<[string, string, string, string, string, number]> = [
    ["Faith That Moves Mountains", "Rooted", "Pastor Mary Achieng", "Mark 11:22-24", "Genuine faith anchors in God's character, not in the size of our requests.", 7],
    ["The Heart of Worship", "Rooted", "Pastor Mary Achieng", "John 4:19-24", "Worship is a life poured out, not only a song sung on Sunday.", 14],
    ["Building Strong Families", "Home & Altar", "David Mwangi", "Joshua 24:14-15", "The family is the first altar; guard it with intentionality.", 21],
    ["Servanthood in the Kingdom", "Rooted", "Pastor Mary Achieng", "Mark 10:42-45", "Greatness in the kingdom is measured in towels and basins.", 28],
    ["Walking in the Spirit", "Rooted", "Pastor Mary Achieng", "Galatians 5:16-25", "The Spirit-led life overflows with fruit that blesses the city.", 35],
    ["A Church Without Walls", "Sent", "Pastor Mary Achieng", "Acts 1:8", "From Jerusalem to the ends of the earth — including Nairobi.", 42],
  ];
  sermons.forEach(([title, series, preacher, scripture, summary, daysAgo]) => {
    run("INSERT INTO sermons (tenant_id, title, series, preacher, scripture, summary, preached_at) VALUES (?,?,?,?,?,?,?)",
      hkm, title, series, preacher, scripture, summary, isoDaysAgo(daysAgo) + " 09:00:00");
  });

  // ---- events ----
  const events: Array<[string, number, string, string]> = [
    ["Sunday Celebration Service", 2, "Main Sanctuary, Nairobi", "Join us for worship and the word every Sunday at 9:00 AM."],
    ["Youth Ignite Night", 5, "Fellowship Hall", "An evening of worship, testimony and pizza for teens and young adults."],
    ["Community Medical Camp", 12, "Church Compound", "Free checkups and screening in partnership with county health workers."],
    ["Building Fund Harambee", 19, "Main Sanctuary", "A special fundraising Sunday towards the sanctuary expansion."],
  ];
  events.forEach(([title, inDays, location, description]) => {
    run("INSERT INTO events (tenant_id, title, starts_at, location, description) VALUES (?,?,?,?,?)",
      hkm, title, isoDaysAgo(-inDays) + " 09:00:00", location, description);
  });

  // ---- announcements ----
  const ann: Array<[string, string, number]> = [
    ["Water project at Kajiado", "We are raising KES 300,000 for a borehole at our Kajiado mission point. Give towards Missions Fund via M-Pesa.", 3],
    ["New members class", "All new members are invited to the foundations class starting next Saturday at 10:00 AM.", 6],
    ["Choir auditions", "The choir is recruiting new voices. Auditions after service this Sunday.", 10],
  ];
  ann.forEach(([title, body, daysAgo]) => {
    run("INSERT INTO announcements (tenant_id, title, body, published_at) VALUES (?,?,?,?)", hkm, title, body, isoDaysAgo(daysAgo) + " 08:00:00");
  });
}
