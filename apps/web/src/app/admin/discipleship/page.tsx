import { redirect } from 'next/navigation';
import { BookOpen, GraduationCap } from 'lucide-react';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Card, CardHeader, PageHeader } from '@church-connect/ui';

export const metadata = { title: 'Discipleship' };

export default async function DiscipleshipPage() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin/discipleship');
  const api = await serverApi();

  const [plans, courses] = await Promise.all([
    api.discipleship.plans().catch(() => ({ items: [] })),
    api.discipleship.courses().catch(() => ({ items: [] })),
  ]);

  return (
    <div>
      <PageHeader title="Discipleship" description="Bible reading plans and structured courses." />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title={`Reading plans (${plans.items.length})`} description="Congregation-wide Bible journeys" />
          <ul className="divide-y divide-[var(--cc-border)]">
            {plans.items.map((plan) => (
              <li key={plan.id} className="flex items-center justify-between px-5 py-3.5">
                <div>
                  <p className="font-medium flex items-center gap-2">
                    <BookOpen size={15} className="text-brand" /> {plan.title}
                  </p>
                  <p className="text-xs text-[var(--cc-text-muted)] mt-0.5">
                    {plan.durationDays} days · {plan.participants} participating
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <CardHeader title={`Courses (${courses.items.length})`} description="Modules and lessons" />
          <ul className="divide-y divide-[var(--cc-border)]">
            {courses.items.map((course) => (
              <li key={course.id} className="flex items-center justify-between px-5 py-3.5">
                <div>
                  <p className="font-medium flex items-center gap-2">
                    <GraduationCap size={15} className="text-brand" /> {course.title}
                  </p>
                  <p className="text-xs text-[var(--cc-text-muted)] mt-0.5">
                    {course.lessonCount} lessons · {course.enrolledCount} enrolled
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
