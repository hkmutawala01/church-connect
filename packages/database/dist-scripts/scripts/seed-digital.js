"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.seedDigital = seedDigital;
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
const rand = mulberry32(20260606);
const randInt = (min, max) => min + Math.floor(rand() * (max - min + 1));
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const daysAgo = (n) => {
    const d = new Date();
    d.setDate(d.getDate() - n);
    d.setHours(10, 0, 0, 0);
    return d;
};
const SERMON_SPECS = [
    { title: 'The God Who Sees You', scripture: 'Genesis 16:1-13', description: 'Hagar met the God who sees in the wilderness — so can we.', daysAgo: 6, published: true },
    { title: 'Faith That Moves Mountains', scripture: 'Mark 11:22-24', description: 'What mountain-moving faith looks like in ordinary life.', daysAgo: 13, published: true },
    { title: 'The Cost of Following Jesus', scripture: 'Luke 9:57-62', description: 'Counting the cost and finding it worth everything.', daysAgo: 20, published: true },
    { title: 'Anchored in the Storm', scripture: 'Hebrews 6:13-20', description: 'Hope as an anchor for the soul.', daysAgo: 27, published: true },
    { title: 'The Prodigal Father', scripture: 'Luke 15:11-32', description: 'The story is not about the son — it is about the Father.', daysAgo: 34, published: true },
    { title: 'Living Stones', scripture: '1 Peter 2:4-10', description: 'The church as a living house of God.', daysAgo: 41, published: true },
    { title: 'Next Sunday: The Spirit-Empowered Church', scripture: 'Acts 2:1-4', description: 'Prepared for next Sunday.', daysAgo: 0, published: false },
];
async function seedDigital(db, input) {
    const { hkmTenantId, hkmMemberIds, hkmSpeakerMemberId } = input;
    // ── Sermon series & sermons ──────────────────────────────────────────────
    const seriesRows = await db
        .insert(schema_1.sermonSeries)
        .values([
        { tenantId: hkmTenantId, title: 'Foundations of Faith', description: 'Core truths for a strong walk with God.' },
        { tenantId: hkmTenantId, title: 'The Church God Builds', description: 'A journey through the book of Acts.' },
    ])
        .returning({ id: schema_1.sermonSeries.id, title: schema_1.sermonSeries.title });
    await db.insert(schema_1.sermons).values(SERMON_SPECS.map((spec, i) => ({
        tenantId: hkmTenantId,
        seriesId: seriesRows[i % 2].id,
        title: spec.title,
        description: spec.description,
        speakerMemberId: hkmSpeakerMemberId,
        scriptureRef: spec.scripture,
        preachedAt: daysAgo(spec.daysAgo),
        status: spec.published ? 'published' : 'draft',
        publishedAt: spec.published ? daysAgo(spec.daysAgo) : null,
        durationSeconds: randInt(28, 45) * 60,
    })));
    // ── Reading plans ────────────────────────────────────────────────────────
    const planRows = await db
        .insert(schema_1.bibleReadingPlans)
        .values([
        { tenantId: hkmTenantId, title: '30 Days with Jesus', description: 'A month in the Gospels.', source: 'Church Connect', durationDays: 30 },
        { tenantId: hkmTenantId, title: 'Psalms of Comfort', description: 'Two weeks in the Psalms.', source: 'Church Connect', durationDays: 14 },
        { tenantId: hkmTenantId, title: 'Foundations: New Believers', description: 'First steps in the Word.', source: 'Church Connect', durationDays: 21 },
    ])
        .returning({ id: schema_1.bibleReadingPlans.id });
    // A few members have progress on plan 1.
    const progressing = hkmMemberIds.slice(0, 6);
    await db.insert(schema_1.memberReadingProgress).values(progressing.flatMap((memberId, i) => Array.from({ length: randInt(3, 12) }, (_, day) => ({
        tenantId: hkmTenantId,
        memberId,
        planId: planRows[0].id,
        dayNumber: day + 1,
        completedAt: daysAgo(randInt(1, 20) - day / 10),
    }))));
    // ── Courses ──────────────────────────────────────────────────────────────
    const courseRows = await db
        .insert(schema_1.courses)
        .values([
        { tenantId: hkmTenantId, title: 'New Believers Class', description: 'Foundations of the Christian life.', status: 'published' },
        { tenantId: hkmTenantId, title: 'Servant Leadership', description: 'Leading like Jesus.', status: 'published' },
    ])
        .returning({ id: schema_1.courses.id, title: schema_1.courses.title });
    for (const course of courseRows) {
        const moduleRows = await db
            .insert(schema_1.courseModules)
            .values([1, 2].map((n) => ({
            tenantId: hkmTenantId,
            courseId: course.id,
            title: `Module ${n}: ${course.title === 'New Believers Class' ? ['Knowing God', 'Growing in God'][n - 1] : ['The Leader\u2019s Heart', 'Serving Others'][n - 1]}`,
            position: n,
        })))
            .returning({ id: schema_1.courseModules.id });
        for (const [mi, module] of moduleRows.entries()) {
            await db.insert(schema_1.lessons).values([1, 2].map((n) => ({
                tenantId: hkmTenantId,
                moduleId: module.id,
                title: `Lesson ${mi * 2 + n}`,
                content: 'Read, reflect and respond — lesson content with discussion questions.',
                position: mi * 2 + n,
            })));
        }
    }
    // Enrollments with some lesson completions.
    const enrolled = hkmMemberIds.slice(0, 8);
    for (const [i, memberId] of enrolled.entries()) {
        const [enrollment] = await db
            .insert(schema_1.enrollments)
            .values({ tenantId: hkmTenantId, courseId: courseRows[i % 2].id, memberId })
            .onConflictDoNothing()
            .returning({ id: schema_1.enrollments.id });
        if (enrollment && i < 4) {
            const lessonRows = await db
                .select({ id: schema_1.lessons.id })
                .from(schema_1.lessons)
                .limit(randInt(1, 3));
            for (const lesson of lessonRows) {
                await db
                    .insert(schema_1.lessonProgress)
                    .values({ tenantId: hkmTenantId, enrollmentId: enrollment.id, lessonId: lesson.id })
                    .onConflictDoNothing();
            }
        }
    }
    // ── Announcements ────────────────────────────────────────────────────────
    await db.insert(schema_1.announcements).values([
        { tenantId: hkmTenantId, title: 'Youth Camp registration is open!', body: 'Register at the info desk after service — slots are limited to 120.', audience: 'all', publishedAt: daysAgo(2) },
        { tenantId: hkmTenantId, title: 'Midweek service time change', body: 'This Wednesday we start at 17:30 instead of 18:00 for a special prayer focus.', audience: 'all', publishedAt: daysAgo(5) },
        { tenantId: hkmTenantId, title: 'Leaders retreat — save the date', body: 'All ministry leaders: retreat is next month at Naivasha. Details on the board.', audience: 'leaders', publishedAt: daysAgo(7) },
    ]);
    // ── A dispatched campaign (job pipeline already executed) ───────────────
    const [campaign] = await db
        .insert(schema_1.messageCampaigns)
        .values({
        tenantId: hkmTenantId,
        channel: 'in_app',
        title: 'Thanksgiving Sunday next week',
        body: 'Come ready to give thanks and share testimonies — God has been faithful!',
        status: 'sent',
        recipientCount: hkmMemberIds.length,
        sentCount: hkmMemberIds.length,
        sentAt: daysAgo(1),
    })
        .returning({ id: schema_1.messageCampaigns.id });
    await db.insert(schema_1.messageRecipients).values(hkmMemberIds.map((memberId) => ({
        tenantId: hkmTenantId,
        campaignId: campaign.id,
        memberId,
        deliveryStatus: 'sent',
        sentAt: daysAgo(1),
    })));
    await db.insert(schema_1.notifications).values(hkmMemberIds.slice(0, 5).map((memberId) => ({
        tenantId: hkmTenantId,
        memberId,
        type: 'announcement',
        title: 'Thanksgiving Sunday next week',
        body: 'Come ready to give thanks and share testimonies.',
    })));
    // ── Worship planning ─────────────────────────────────────────────────────
    const songRows = await db
        .insert(schema_1.worshipSongs)
        .values([
        { tenantId: hkmTenantId, title: 'How Great Thou Art', author: 'Stuart K. Hine', theme: 'Adoration', usualKey: 'G' },
        { tenantId: hkmTenantId, title: '10,000 Reasons (Bless the Lord)', author: 'Jonas Myrin, Matt Redman', theme: 'Thanksgiving', usualKey: 'D' },
        { tenantId: hkmTenantId, title: 'Amazing Grace', author: 'John Newton', theme: 'Salvation', usualKey: 'G' },
        { tenantId: hkmTenantId, title: 'Great Is Thy Faithfulness', author: 'Thomas Chisholm', theme: 'Faithfulness', usualKey: 'Bb' },
        { tenantId: hkmTenantId, title: 'Bwana Yesu Asifiwe', author: 'Swahili hymn', theme: 'Praise', usualKey: 'C' },
        { tenantId: hkmTenantId, title: 'Nimewasili (I Have Arrived)', author: 'Tanzanian chorus', theme: 'Dedication', usualKey: 'E' },
        { tenantId: hkmTenantId, title: 'In Christ Alone', author: 'Keith Getty, Stuart Townend', theme: 'Cross', usualKey: 'D' },
        { tenantId: hkmTenantId, title: 'What a Friend We Have in Jesus', author: 'Joseph Scriven', theme: 'Comfort', usualKey: 'F' },
    ])
        .returning({ id: schema_1.worshipSongs.id, title: schema_1.worshipSongs.title });
    const upcomingSunday = (() => {
        const d = new Date();
        d.setDate(d.getDate() + ((7 - d.getDay()) % 7 || 7));
        return d.toISOString().slice(0, 10);
    })();
    const lastSunday = (() => {
        const d = new Date();
        d.setDate(d.getDate() - d.getDay());
        return d.toISOString().slice(0, 10);
    })();
    const worshipPlanRows = await db
        .insert(schema_1.worshipPlans)
        .values([
        { tenantId: hkmTenantId, title: 'Sunday Celebration — Thanksgiving Service', planDate: upcomingSunday, status: 'ready', notes: 'Focus: gratitude. Choir ministers during offering.' },
        { tenantId: hkmTenantId, title: 'Sunday Celebration Service', planDate: lastSunday, status: 'completed', notes: 'Good flow; keep the Swahili set next week.' },
    ])
        .returning({ id: schema_1.worshipPlans.id, status: schema_1.worshipPlans.status });
    const byTitle = (t) => songRows.find((s) => s.title === t).id;
    const upcoming = worshipPlanRows.find((p) => p.status === 'ready');
    const completed = worshipPlanRows.find((p) => p.status === 'completed');
    await db.insert(schema_1.worshipPlanSongs).values([
        { tenantId: hkmTenantId, planId: upcoming.id, songId: byTitle('Bwana Yesu Asifiwe'), position: 1, songKey: 'C' },
        { tenantId: hkmTenantId, planId: upcoming.id, songId: byTitle('10,000 Reasons (Bless the Lord)'), position: 2, songKey: 'D' },
        { tenantId: hkmTenantId, planId: upcoming.id, songId: byTitle('How Great Thou Art'), position: 3, songKey: 'G' },
        { tenantId: hkmTenantId, planId: completed.id, songId: byTitle('Amazing Grace'), position: 1, songKey: 'G' },
        { tenantId: hkmTenantId, planId: completed.id, songId: byTitle('In Christ Alone'), position: 2, songKey: 'D' },
    ]);
    if (hkmMemberIds.length >= 3) {
        await db.insert(schema_1.worshipPlanTeam).values([
            { tenantId: hkmTenantId, planId: upcoming.id, memberId: hkmMemberIds[0], role: 'worship_leader' },
            { tenantId: hkmTenantId, planId: upcoming.id, memberId: hkmMemberIds[1], role: 'keyboard' },
            { tenantId: hkmTenantId, planId: upcoming.id, memberId: hkmMemberIds[2], role: 'vocalist' },
            { tenantId: hkmTenantId, planId: completed.id, memberId: hkmMemberIds[0], role: 'worship_leader' },
            { tenantId: hkmTenantId, planId: completed.id, memberId: hkmMemberIds[2], role: 'media' },
        ]);
    }
}
