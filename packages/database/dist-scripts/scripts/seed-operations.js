"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.seedOperations = seedOperations;
const schema_1 = require("../src/schema");
/** Deterministic RNG local to this module (same stream as main seed). */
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
const rand = mulberry32(20261223);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const randInt = (min, max) => min + Math.floor(rand() * (max - min + 1));
/** The last N dates matching `weekday` (0=Sunday) up to today. */
function lastWeekdays(weekday, count) {
    const out = [];
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    while (out.length < count) {
        if (d.getDay() === weekday) {
            out.push(d.toISOString().slice(0, 10));
        }
        d.setDate(d.getDate() - 1);
    }
    return out;
}
function futureDate(daysAhead) {
    const d = new Date();
    d.setDate(d.getDate() + daysAhead);
    d.setHours(10, 0, 0, 0);
    return d;
}
function pastDate(daysBack) {
    const d = new Date();
    d.setDate(d.getDate() - daysBack);
    d.setHours(10, 0, 0, 0);
    return d;
}
async function seedOperations(db, input) {
    const { hkmTenantId, lwcTenantId, hkmMembers, lwcMembers, serviceRows } = input;
    // ── Families (HKM): group the generated members into households ──────────
    const memberPool = hkmMembers.filter((m) => m.status === 'member');
    const familyCount = 10;
    const usedFamilyNames = new Set();
    const familyValues = [];
    for (let i = 0; familyValues.length < familyCount && i * 2 < memberPool.length; i += 1) {
        const head = memberPool[i * 2];
        let name = `${head.lastName} Family`;
        if (usedFamilyNames.has(name))
            name = `${head.lastName}–${memberPool[i * 2 + 1]?.lastName ?? i} Family`;
        if (usedFamilyNames.has(name))
            continue; // cannot happen twice, but stay safe
        usedFamilyNames.add(name);
        familyValues.push({ tenantId: hkmTenantId, familyName: name });
    }
    const familyRows = await db
        .insert(schema_1.families)
        .values(familyValues)
        .returning({ id: schema_1.families.id });
    const familiesCreated = familyRows.length;
    const familyMemberValues = [];
    for (let i = 0; i < familiesCreated; i++) {
        const head = memberPool[i * 2];
        const spouse = memberPool[i * 2 + 1];
        const child = memberPool[familiesCreated * 2 + i];
        familyMemberValues.push({ tenantId: hkmTenantId, familyId: familyRows[i].id, memberId: head.id, relationship: 'head', isPrimary: true }, { tenantId: hkmTenantId, familyId: familyRows[i].id, memberId: spouse.id, relationship: 'spouse' });
        if (child) {
            familyMemberValues.push({ tenantId: hkmTenantId, familyId: familyRows[i].id, memberId: child.id, relationship: 'child' });
        }
    }
    await db.insert(schema_1.familyMembers).values(familyMemberValues);
    // ── Ministries ────────────────────────────────────────────────────────────
    const ministrySpecs = [
        { name: 'Worship & Music', category: 'worship', description: 'Choir, band and worship leading.' },
        { name: 'Ushering & Protocol', category: 'service', description: 'Welcoming, seating and order.' },
        { name: 'Media & Sound', category: 'technical', description: 'Sound engineering, livestream and media.' },
        { name: 'Children Ministry', category: 'children', description: 'Sunday school and child care.' },
        { name: 'Youth Ministry', category: 'youth', description: 'Teens and young adults.' },
        { name: 'Hospitality & Welfare', category: 'care', description: 'Refreshments, visits and benevolence.' },
    ];
    const ministryRows = await db
        .insert(schema_1.ministries)
        .values(ministrySpecs.map((spec, i) => ({
        tenantId: hkmTenantId,
        name: spec.name,
        category: spec.category,
        description: spec.description,
        leaderMemberId: memberPool[i + 3]?.id ?? null,
    })))
        .returning({ id: schema_1.ministries.id, name: schema_1.ministries.name });
    const ministryMemberValues = [];
    for (const ministry of ministryRows) {
        const team = [...memberPool].sort(() => rand() - 0.5).slice(0, randInt(4, 7));
        for (const person of team) {
            ministryMemberValues.push({
                tenantId: hkmTenantId,
                ministryId: ministry.id,
                memberId: person.id,
                role: rand() < 0.15 ? 'assistant' : 'member',
                joinedAt: `202${randInt(2, 5)}-0${randInt(1, 9)}-1${randInt(0, 8)}`,
            });
        }
    }
    await db.insert(schema_1.ministryMembers).values(ministryMemberValues);
    await db.insert(schema_1.ministries).values([
        { tenantId: lwcTenantId, name: 'Worship Team', category: 'worship', description: 'Praise and worship.' },
        { tenantId: lwcTenantId, name: 'Welcome Team', category: 'service', description: 'Ushering and hospitality.' },
    ]);
    // ── Small groups ──────────────────────────────────────────────────────────
    const groupRows = await db
        .insert(schema_1.smallGroups)
        .values([
        { tenantId: hkmTenantId, name: 'Ruai Home Fellowship', leaderMemberId: memberPool[6]?.id, meetingDay: 2, meetingTime: '18:30', location: 'Ruai, Kangundo Road' },
        { tenantId: hkmTenantId, name: 'Young Professionals Fellowship', leaderMemberId: memberPool[7]?.id, meetingDay: 5, meetingTime: '18:00', location: 'CBD, Bihi Towers' },
        { tenantId: hkmTenantId, name: 'Women of Faith', leaderMemberId: memberPool[8]?.id, meetingDay: 3, meetingTime: '14:00', location: 'Main Hall' },
        { tenantId: hkmTenantId, name: 'New Believers Class', leaderMemberId: memberPool[9]?.id, meetingDay: 0, meetingTime: '09:00', location: 'Classroom A' },
    ])
        .returning({ id: schema_1.smallGroups.id });
    const groupMemberValues = [];
    for (const group of groupRows) {
        const members2 = [...memberPool].sort(() => rand() - 0.5).slice(0, randInt(5, 8));
        for (const person of members2) {
            groupMemberValues.push({ tenantId: hkmTenantId, groupId: group.id, memberId: person.id, joinedAt: `202${randInt(3, 6)}-0${randInt(1, 9)}-0${randInt(1, 9)}` });
        }
    }
    await db.insert(schema_1.groupMembers).values(groupMemberValues);
    // ── Events & registrations ────────────────────────────────────────────────
    const eventSpecs = [
        { title: 'Youth Alive Camp', category: 'youth', days: 12, durationH: 72, location: 'Lukenya Getaway', capacity: 120 },
        { title: 'Community Medical Outreach', category: 'outreach', days: 20, durationH: 6, location: 'Mukuru kwa Reuben', capacity: 300 },
        { title: 'Marriage Enrichment Seminar', category: 'family', days: 27, durationH: 4, location: 'Main Auditorium', capacity: 80 },
        { title: 'Night of Worship & Prayer', category: 'prayer', days: 34, durationH: 5, location: 'Main Auditorium', capacity: null },
        { title: 'New Believers Baptism Class', category: 'discipleship', days: 41, durationH: 2, location: 'Classroom A', capacity: 40 },
        { title: 'Leadership Retreat', category: 'leadership', days: 55, durationH: 24, location: 'Naivasha', capacity: 45 },
    ];
    const eventRows = await db
        .insert(schema_1.events)
        .values([
        ...eventSpecs.map((spec) => {
            const startsAt = futureDate(spec.days);
            return {
                tenantId: hkmTenantId,
                title: spec.title,
                description: `${spec.title} — organized by HKM Ministries. All are welcome.`,
                category: spec.category,
                startsAt,
                endsAt: new Date(startsAt.getTime() + spec.durationH * 3600_000),
                location: spec.location,
                status: 'published',
                isPublic: true,
                capacity: spec.capacity,
            };
        }),
        {
            tenantId: hkmTenantId,
            title: 'Thanksgiving Sunday',
            category: 'service',
            startsAt: pastDate(60),
            endsAt: new Date(pastDate(60).getTime() + 3 * 3600_000),
            location: 'Main Auditorium',
            status: 'completed',
            isPublic: true,
            capacity: null,
        },
    ])
        .returning({ id: schema_1.events.id, title: schema_1.events.title });
    const registrationValues = [];
    for (const event of eventRows.slice(0, 4)) {
        const attendees = [...memberPool].sort(() => rand() - 0.5).slice(0, randInt(6, 14));
        for (const person of attendees) {
            registrationValues.push({ tenantId: hkmTenantId, eventId: event.id, memberId: person.id });
        }
    }
    await db.insert(schema_1.eventRegistrations).values(registrationValues);
    const lwcEvents = await db
        .insert(schema_1.events)
        .values([
        { tenantId: lwcTenantId, title: 'Carols Night', category: 'service', startsAt: futureDate(8), location: 'Main Hall', status: 'published', isPublic: true },
        { tenantId: lwcTenantId, title: 'Men\u2019s Breakfast', category: 'family', startsAt: futureDate(16), location: 'Fellowship Hall', status: 'published', isPublic: false },
    ])
        .returning({ id: schema_1.events.id });
    const lwcAttendees = lwcMembers.filter((m) => m.status === 'member').slice(0, 5);
    await db.insert(schema_1.eventRegistrations).values(lwcAttendees.map((person) => ({ tenantId: lwcTenantId, eventId: lwcEvents[0].id, memberId: person.id })));
    // ── Volunteers, shifts, assignments ──────────────────────────────────────
    const volunteerRows = await db
        .insert(schema_1.volunteers)
        .values([...memberPool]
        .sort(() => rand() - 0.5)
        .slice(0, 12)
        .map((person, i) => ({
        tenantId: hkmTenantId,
        memberId: person.id,
        ministryId: ministryRows[i % ministryRows.length].id,
        status: rand() < 0.85 ? 'active' : 'paused',
        skills: [pick(['sound', 'music', 'teaching', 'ushering', 'first_aid', 'cooking', 'photography'])],
        joinedAt: `202${randInt(2, 5)}-0${randInt(1, 9)}-1${randInt(0, 8)}`,
    })))
        .returning({ id: schema_1.volunteers.id });
    const { volunteerShifts, volunteerAssignments } = await Promise.resolve().then(() => __importStar(require('../src/schema')));
    const shiftRows = await db
        .insert(volunteerShifts)
        .values([
        { tenantId: hkmTenantId, eventId: eventRows[0].id, name: 'Camp counselors', startsAt: futureDate(12), endsAt: new Date(futureDate(12).getTime() + 72 * 3600_000), capacity: 10 },
        { tenantId: hkmTenantId, eventId: eventRows[1].id, name: 'Medical team support', startsAt: futureDate(20), endsAt: new Date(futureDate(20).getTime() + 6 * 3600_000), capacity: 8 },
        { tenantId: hkmTenantId, eventId: eventRows[1].id, name: 'Crowd guidance', startsAt: futureDate(20), endsAt: new Date(futureDate(20).getTime() + 6 * 3600_000), capacity: 12 },
    ])
        .returning({ id: volunteerShifts.id });
    await db.insert(volunteerAssignments).values(volunteerRows.slice(0, 9).map((volunteer, i) => ({
        tenantId: hkmTenantId,
        shiftId: shiftRows[i % shiftRows.length].id,
        volunteerId: volunteer.id,
        status: rand() < 0.6 ? 'confirmed' : 'assigned',
    })));
    // ── Attendance (last 10 Sundays + 6 midweek services) ────────────────────
    const celebration = serviceRows.find((s) => s.tenantId === hkmTenantId && s.name === 'Sunday Celebration Service');
    const midweek = serviceRows.find((s) => s.tenantId === hkmTenantId && s.name === 'Midweek Prayer & Word');
    const sundays = lastWeekdays(0, 10);
    const wednesdays = lastWeekdays(3, 6);
    const sessionValues = [
        ...sundays.map((date) => ({ tenantId: hkmTenantId, serviceId: celebration.id, sessionDate: date, status: 'closed' })),
        ...wednesdays.map((date) => ({ tenantId: hkmTenantId, serviceId: midweek.id, sessionDate: date, status: 'closed' })),
    ];
    const sessionRows = await db
        .insert(schema_1.attendanceSessions)
        .values(sessionValues)
        .returning({ id: schema_1.attendanceSessions.id, serviceId: schema_1.attendanceSessions.serviceId, sessionDate: schema_1.attendanceSessions.sessionDate });
    const recordValues = [];
    const headcountValues = [];
    for (const session of sessionRows) {
        const isSunday = session.serviceId === celebration.id;
        const present = [...memberPool].sort(() => rand() - 0.5).slice(0, isSunday ? randInt(24, 38) : randInt(8, 16));
        for (const person of present) {
            recordValues.push({ tenantId: hkmTenantId, sessionId: session.id, memberId: person.id, checkinMethod: rand() < 0.7 ? 'manual' : 'self_checkin' });
        }
        const categories = isSunday
            ? [['men', randInt(28, 45)], ['women', randInt(35, 55)], ['children', randInt(12, 25)], ['visitors', randInt(1, 6)]]
            : [['men', randInt(5, 12)], ['women', randInt(8, 18)], ['children', randInt(0, 4)], ['visitors', randInt(0, 2)]];
        for (const [category, count] of categories) {
            headcountValues.push({ tenantId: hkmTenantId, sessionId: session.id, category, count });
        }
    }
    await db.insert(schema_1.attendanceRecords).values(recordValues);
    await db.insert(schema_1.attendanceHeadcounts).values(headcountValues);
    const lwcService = serviceRows.find((s) => s.tenantId === lwcTenantId);
    const lwcSessionRows = await db
        .insert(schema_1.attendanceSessions)
        .values(lastWeekdays(0, 4).map((date) => ({ tenantId: lwcTenantId, serviceId: lwcService.id, sessionDate: date, status: 'closed' })))
        .returning({ id: schema_1.attendanceSessions.id });
    const lwcPool = lwcMembers.filter((m) => m.status === 'member');
    await db.insert(schema_1.attendanceRecords).values(lwcSessionRows.flatMap((session) => lwcPool.slice(0, randInt(6, 10)).map((person) => ({ tenantId: lwcTenantId, sessionId: session.id, memberId: person.id }))));
    await db.insert(schema_1.attendanceHeadcounts).values(lwcSessionRows.flatMap((session) => [
        { tenantId: lwcTenantId, sessionId: session.id, category: 'men', count: randInt(10, 20) },
        { tenantId: lwcTenantId, sessionId: session.id, category: 'women', count: randInt(12, 24) },
        { tenantId: lwcTenantId, sessionId: session.id, category: 'children', count: randInt(3, 8) },
    ]));
    // ── Visitors & follow-ups ────────────────────────────────────────────────
    const VISITOR_NAMES = [
        ['Kevin', 'Ochieng'], ['Brenda', 'Chepkoech'], ['Alex', 'Mutua'], ['Diana', 'Mumo'],
        ['Victor', 'Kiptoo'], ['Naomi', 'Atieno'], ['Collins', 'Barasa'], ['Sharon', 'Nyambura'],
    ];
    const visitorMemberRows = await db
        .insert((await Promise.resolve().then(() => __importStar(require('../src/schema')))).members)
        .values(VISITOR_NAMES.map(([firstName, lastName], i) => ({
        tenantId: hkmTenantId,
        branchId: memberPool[0].branchId,
        membershipNumber: `HKM-V${String(i + 1).padStart(3, '0')}`,
        firstName,
        lastName,
        gender: ['Brenda', 'Diana', 'Naomi', 'Sharon'].includes(firstName) ? 'female' : 'male',
        phone: `+2547${randInt(10, 99)}${randInt(1000000, 9999999)}`,
        status: 'visitor',
        // Registered at their first visit (spread across recent weeks so
        // “new visitors” deltas have a realistic comparison base).
        createdAt: pastDate(randInt(3, 50)),
        joinedAt: pastDate(randInt(3, 50)).toISOString().slice(0, 10),
    })))
        .returning({ id: (await Promise.resolve().then(() => __importStar(require('../src/schema')))).members.id });
    const visitRows = await db
        .insert(schema_1.visitorRecords)
        .values(visitorMemberRows.map((visitor, i) => ({
        tenantId: hkmTenantId,
        memberId: visitor.id,
        visitDate: lastWeekdays(0, 3)[i % 3],
        serviceId: celebration.id,
        source: pick(['invitation', 'walk_in', 'online', 'event']),
        notes: rand() < 0.5 ? 'First time visitor — very friendly.' : null,
    })))
        .returning({ id: schema_1.visitorRecords.id, memberId: schema_1.visitorRecords.memberId });
    const followupRows = await db
        .insert(schema_1.visitorFollowups)
        .values(visitRows.map((visit, i) => ({
        tenantId: hkmTenantId,
        visitorMemberId: visit.memberId,
        assignedToMemberId: memberPool[i % 6].id,
        status: i < 4 ? 'pending' : i < 7 ? 'completed' : 'cancelled',
        dueAt: futureDate(randInt(1, 5)).toISOString().slice(0, 10),
        completedAt: i >= 4 && i < 7 ? new Date() : null,
        notes: 'Call, welcome and invite to next service.',
    })))
        .returning({ id: schema_1.visitorFollowups.id });
    await db.insert(schema_1.followupActivities).values(followupRows.slice(4, 7).map((followup) => ({
        tenantId: hkmTenantId,
        followupId: followup.id,
        activityType: 'phone_call',
        notes: 'Spoke with the visitor — appreciated the call and will attend again.',
    })));
}
