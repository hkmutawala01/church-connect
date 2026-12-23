/**
 * Phase 5 seed: pastoral care — prayer requests, confidential pastoral
 * cases with ENCRYPTED notes, visits, welfare, children's ministry and a
 * safeguarding incident. Runs as the owner role.
 */
import { encryptContent } from '@church-connect/auth';
import type { Db } from '../src/client';
import {
  authorizedPickups,
  childCheckins,
  childGuardians,
  childMediaConsents,
  children,
  classrooms,
  classroomAssignments,
  pastoralCaseNotes,
  pastoralCases,
  pastoralVisits,
  prayerRequests,
  safeguardingIncidents,
  welfareAssessments,
  welfareCases,
  welfareDisbursements,
} from '../src/schema';

export interface CareSeedInput {
  hkmTenantId: string;
  hkmMemberIds: string[];
  hkmPastorMemberIds: string[]; // senior pastor + branch pastor member rows
}

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20260505);
const randInt = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));
const pick = <T>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)];

function daysAgo(n: number): Date {
  const d = new Date();
  d.setDate(d.getDate() - n);
  d.setHours(10, 0, 0, 0);
  return d;
}

export async function seedCare(db: Db, input: CareSeedInput): Promise<void> {
  const { hkmTenantId, hkmMemberIds, hkmPastorMemberIds } = input;
  const encryptionKey = process.env.ENCRYPTION_KEY!;
  const members = hkmMemberIds;

  // ── Prayer requests ──────────────────────────────────────────────────────
  const prayerSpecs: { title: string; content: string; visibility: string; status: string; anonymous: boolean }[] = [
    { title: 'Healing for mum', content: 'My mother is admitted at Kenyatta Hospital — praying for complete healing.', visibility: 'public', status: 'open', anonymous: false },
    { title: 'Job search', content: 'Seeking God\u2019s favour as I interview for a new role this week.', visibility: 'members', status: 'open', anonymous: true },
    { title: 'Thanksgiving for baby', content: 'We welcomed our first child — grateful to God!', visibility: 'public', status: 'answered', anonymous: false },
    { title: 'Family restoration', content: 'Praying for reconciliation in my brother\u2019s marriage.', visibility: 'pastoral_team', status: 'open', anonymous: false },
    { title: 'Exams', content: 'KCSE results coming out — praying for my son.', visibility: 'public', status: 'answered', anonymous: false },
    { title: 'Business turnaround', content: 'My shop has been slow for months; trusting God for provision.', visibility: 'members', status: 'open', anonymous: true },
    { title: 'Travel mercies', content: 'Safe travel for the missions team next month.', visibility: 'public', status: 'open', anonymous: false },
    { title: 'Strength in grief', content: 'Family lost our grandmother last week.', visibility: 'pastoral_team', status: 'open', anonymous: false },
    { title: 'School fees', content: 'Trusting God for school fees for term two.', visibility: 'members', status: 'answered', anonymous: true },
    { title: 'Spiritual growth', content: 'Pray for a deeper walk with God this year.', visibility: 'public', status: 'open', anonymous: false },
    { title: 'Healing for back pain', content: 'Persistent back pain for two years — prayer for healing.', visibility: 'members', status: 'open', anonymous: false },
    { title: 'Thanksgiving — new home', content: 'God provided our first home!', visibility: 'public', status: 'answered', anonymous: false },
    { title: 'Guidance for wedding', content: 'Premarital counselling going well; pray for the wedding plans.', visibility: 'pastoral_team', status: 'open', anonymous: false },
    { title: 'Courage to forgive', content: 'Struggling to forgive a close friend.', visibility: 'members', status: 'closed', anonymous: true },
    { title: 'Nation & leaders', content: 'Praying for peace and wise leadership in the country.', visibility: 'public', status: 'open', anonymous: false },
  ];
  await db.insert(prayerRequests).values(
    prayerSpecs.map((spec, i) => ({
      tenantId: hkmTenantId,
      submittedByMemberId: spec.anonymous ? null : members[i % members.length],
      title: spec.title,
      content: spec.content,
      visibility: spec.visibility,
      isAnonymous: spec.anonymous,
      assignedToMemberId: spec.visibility === 'pastoral_team' ? hkmPastorMemberIds[0] : null,
      status: spec.status,
      prayedForCount: randInt(0, 30),
      createdAt: daysAgo(randInt(1, 45)),
    })),
  );

  // ── Pastoral cases (confidential, encrypted notes) ───────────────────────
  const caseSpecs = [
    { title: 'Marriage counselling', category: 'counselling', status: 'in_progress', memberIdx: 0, summary: 'Ongoing marriage strengthening sessions.' },
    { title: 'Hospital visitation — Peter', category: 'illness', status: 'open', memberIdx: 1, summary: 'Follow-up after discharge.' },
    { title: 'Bereavement support — Wanjala family', category: 'bereavement', status: 'closed', memberIdx: 2, summary: 'Completed grief support.' },
    { title: 'Discipleship for new believers', category: 'discipleship', status: 'in_progress', memberIdx: 3, summary: 'Foundations class follow-up.' },
    { title: 'Restoration journey', category: 'restoration', status: 'open', memberIdx: 4, summary: 'Confidential restoration walk.' },
    { title: 'Pre-marital counselling', category: 'counselling', status: 'in_progress', memberIdx: 5, summary: 'Six-session programme.' },
  ];
  const caseRows = await db
    .insert(pastoralCases)
    .values(
      caseSpecs.map((spec, i) => ({
        tenantId: hkmTenantId,
        memberMemberId: members[spec.memberIdx] ?? members[i],
        assignedPastorMemberId: hkmPastorMemberIds[i % hkmPastorMemberIds.length],
        title: spec.title,
        category: spec.category,
        status: spec.status,
        summary: spec.summary,
        openedAt: daysAgo(randInt(10, 120)),
        closedAt: spec.status === 'closed' ? daysAgo(randInt(1, 9)) : null,
      })),
    )
    .returning({ id: pastoralCases.id, title: pastoralCases.title });

  // Confidential notes — encrypted before touching the database.
  const noteTemplates: Record<string, string[]> = {
    'Marriage counselling': [
      'Session 3: Couple communicating more openly. Homework: weekly date. Next session in two weeks.',
      'Session 4: Discussed finances openly for the first time — real breakthrough. Continue prayer.',
    ],
    'Hospital visitation — Peter': [
      'Visited at KNN Hospital. In good spirits; prayed together. Family present and supportive.',
    ],
    'Bereavement support — Wanjala family': [
      'Initial visit with the family. Arranged church transport for the funeral.',
      'Funeral went well. Family grateful. Will check in after one month.',
    ],
    'Discipleship for new believers': [
      'Week 4 of foundations: assurance of salvation covered. Very engaged.',
    ],
    'Restoration journey': [
      'Confidential session. Restoration plan agreed with accountability partner. Review monthly.',
    ],
    'Pre-marital counselling': [
      'Session 2 of 6: conflict resolution. Both families meet next month.',
    ],
  };
  const noteValues = caseRows.flatMap((row) =>
    (noteTemplates[row.title] ?? []).map((content) => ({
      tenantId: hkmTenantId,
      caseId: row.id,
      authorMemberId: hkmPastorMemberIds[0],
      encryptedContent: encryptContent(content, encryptionKey),
      createdAt: daysAgo(randInt(1, 30)),
    })),
  );
  await db.insert(pastoralCaseNotes).values(noteValues);

  await db.insert(pastoralVisits).values([
    { tenantId: hkmTenantId, caseId: caseRows[1].id, memberId: members[1], visitType: 'hospital', scheduledAt: daysAgo(6), completedAt: daysAgo(6), notes: 'Discharge follow-up visit.' },
    { tenantId: hkmTenantId, caseId: caseRows[0].id, memberId: members[0], visitType: 'office', scheduledAt: new Date(Date.now() + 3 * 86400000), notes: 'Session 5 booked.' },
    { tenantId: hkmTenantId, caseId: caseRows[2].id, memberId: members[2], visitType: 'home_visit', scheduledAt: daysAgo(12), completedAt: daysAgo(12), notes: 'Family visit after funeral.' },
    { tenantId: hkmTenantId, caseId: null, memberId: members[6], visitType: 'phone_call', scheduledAt: new Date(Date.now() + 86400000), notes: 'Check-in call.' },
  ]);

  // ── Welfare ──────────────────────────────────────────────────────────────
  const welfareSpecs = [
    { memberIdx: 7, caseType: 'food', status: 'assisted', amount: '6000.00', level: 'high', description: 'Family lost income; food support for a month.' },
    { memberIdx: 8, caseType: 'medical', status: 'open', amount: '18000.00', level: 'high', description: 'Hospital bill support after surgery.' },
    { memberIdx: 9, caseType: 'education', status: 'assisted', amount: '12000.00', level: 'medium', description: 'Secondary school fees shortfall.' },
    { memberIdx: 10, caseType: 'housing', status: 'open', amount: '25000.00', level: 'high', description: 'Rent arrears after job loss.' },
    { memberIdx: 11, caseType: 'financial', status: 'closed', amount: '5000.00', level: 'low', description: 'Small business top-up.' },
  ];
  const welfareRows = await db
    .insert(welfareCases)
    .values(
      welfareSpecs.map((spec) => ({
        tenantId: hkmTenantId,
        memberId: members[spec.memberIdx],
        caseType: spec.caseType,
        status: spec.status,
        description: spec.description,
        requestedAmount: spec.amount,
        openedAt: daysAgo(randInt(5, 90)),
        closedAt: spec.status === 'closed' ? daysAgo(randInt(1, 4)) : null,
      })),
    )
    .returning({ id: welfareCases.id, status: welfareCases.status, amount: welfareCases.requestedAmount });

  await db.insert(welfareAssessments).values(
    welfareRows.map((row, i) => ({
      tenantId: hkmTenantId,
      caseId: row.id,
      assessorMemberId: hkmPastorMemberIds[0],
      needsLevel: welfareSpecs[i].level,
      notes: 'Assessed jointly with the welfare team.',
      assessedAt: daysAgo(randInt(2, 20)),
    })),
  );

  const disbursable = welfareRows.filter((r) => r.status !== 'open');
  if (disbursable.length > 0) {
    await db.insert(welfareDisbursements).values(
      disbursable.map((row) => ({
        tenantId: hkmTenantId,
        caseId: row.id,
        amount: row.amount ?? '5000.00',
        method: pick(['cash', 'mobile_money', 'bank']),
        approvedByMemberId: hkmPastorMemberIds[0],
        approvedAt: daysAgo(randInt(1, 15)),
        notes: 'Approved per welfare policy.',
      })),
    );
  }

  // ── Children's ministry ──────────────────────────────────────────────────
  const childNames: [string, string][] = [
    ['Nathan', 'Mwangi'], ['Abby', 'Wanjiru'], ['Joy', 'Achieng'], ['Eli', 'Kamau'],
    ['Zawadi', 'Njeri'], ['Ryan', 'Otieno'], ['Gift', 'Chebet'], ['Dylan', 'Kimani'],
    ['Pendo', 'Nduta'], ['Josiah', 'Kariuki'],
  ];
  const childRows = await db
    .insert(children)
    .values(
      childNames.map(([firstName, lastName], i) => ({
        tenantId: hkmTenantId,
        firstName,
        lastName,
        dateOfBirth: `201${randInt(5, 9)}-0${randInt(1, 9)}-1${randInt(0, 8)}`,
        notes: i === 3 ? 'Mild asthma — inhaler kept in classroom.' : null,
      })),
    )
    .returning({ id: children.id, firstName: children.firstName });

  const classroomRows = await db
    .insert(classrooms)
    .values([
      { tenantId: hkmTenantId, name: 'Little Lights (2–4 yrs)', ageRange: '2-4', capacity: 20 },
      { tenantId: hkmTenantId, name: 'Bible Explorers (5–8 yrs)', ageRange: '5-8', capacity: 30 },
      { tenantId: hkmTenantId, name: 'Kingdom Preteens (9–12 yrs)', ageRange: '9-12', capacity: 25 },
    ])
    .returning({ id: classrooms.id });

  await db.insert(childGuardians).values(
    childRows.map((child, i) => ({
      tenantId: hkmTenantId,
      childId: child.id,
      guardianMemberId: members[(i * 3) % members.length],
      relationship: pick(['parent', 'parent', 'guardian']),
    })),
  );

  await db.insert(authorizedPickups).values(
    childRows.slice(0, 5).map((child, i) => ({
      tenantId: hkmTenantId,
      childId: child.id,
      pickupMemberId: i % 2 === 0 ? members[(i * 5) % members.length] : null,
      fullName: i % 2 === 0 ? null : `Aunt ${child.firstName}'s family`,
      phone: i % 2 === 0 ? null : `+2547${randInt(10, 99)}${randInt(1000000, 9999999)}`,
      verificationStatus: i < 3 ? 'verified' : 'pending',
      verifiedAt: i < 3 ? daysAgo(20) : null,
    })),
  );

  await db.insert(classroomAssignments).values(
    childRows.map((child, i) => ({
      tenantId: hkmTenantId,
      childId: child.id,
      classroomId: classroomRows[i % 3].id,
    })),
  );

  // Check-ins for the last two Sundays.
  const lastSundays: string[] = [];
  const cursor = new Date();
  while (lastSundays.length < 2) {
    if (cursor.getDay() === 0) lastSundays.push(cursor.toISOString().slice(0, 10));
    cursor.setDate(cursor.getDate() - 1);
  }
  await db.insert(childCheckins).values(
    lastSundays.flatMap((date, di) =>
      childRows
        .filter(() => rand() < 0.8)
        .map((child, i) => ({
          tenantId: hkmTenantId,
          childId: child.id,
          classroomId: classroomRows[i % 3].id,
          checkinDate: date,
          checkedInAt: new Date(`${date}T09:15:00Z`),
          checkedOutAt: di === 0 ? new Date(`${date}T12:00:00Z`) : null,
          releasedTo: di === 0 ? 'Parent' : null,
        })),
    ),
  );

  // One safeguarding incident — encrypted description, separate permission.
  await db.insert(safeguardingIncidents).values({
    tenantId: hkmTenantId,
    childId: childRows[6].id,
    reportedByMemberId: hkmPastorMemberIds[0],
    severity: 'medium',
    status: 'investigating',
    encryptedDescription: encryptContent(
      'Child became distressed during class after another child took their belongings. Teacher intervened immediately; both sets of guardians informed. Monitoring situation.',
      encryptionKey,
    ),
    occurredAt: daysAgo(9),
  });

  await db.insert(childMediaConsents).values(
    childRows.map((child, i) => ({
      tenantId: hkmTenantId,
      childId: child.id,
      guardianMemberId: members[(i * 3) % members.length],
      consentStatus: i < 6 ? 'granted' : i < 8 ? 'denied' : 'pending',
      grantedAt: i < 6 ? daysAgo(30) : null,
    })),
  );
}
