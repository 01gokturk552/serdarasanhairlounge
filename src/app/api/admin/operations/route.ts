import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { getPool } from "@/lib/db";

const campaignSchema = z.object({
  title: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).default(""),
  discountPercent: z.number().int().min(1).max(100).nullable(),
  startsAt: z.string().datetime({ offset: true }),
  endsAt: z.string().datetime({ offset: true }),
}).refine((value) => new Date(value.endsAt) > new Date(value.startsAt));

const leaveSchema = z.object({
  employeeId: z.string().uuid(),
  startsAt: z.string().datetime({ offset: true }),
  endsAt: z.string().datetime({ offset: true }),
  reason: z.string().trim().max(300).nullable(),
}).refine((value) => new Date(value.endsAt) > new Date(value.startsAt));

const expenseSchema = z.object({
  description: z.string().trim().min(2).max(200),
  category: z.string().trim().min(2).max(80),
  amountCents: z.number().int().min(1).max(100_000_000),
  spentAt: z.string().datetime({ offset: true }),
});

async function adminOnly() {
  const user = await getCurrentUser();
  return user?.role === "admin" ? user : null;
}

export async function GET(request: Request) {
  const user = await adminOnly();
  if (!user) return NextResponse.json({ error: "Yönetici erişimi gerekiyor." }, { status: 403 });

  const section = new URL(request.url).searchParams.get("section");
  const pool = getPool();
  try {
    if (section === "campaigns") {
      const result = await pool.query(
        `SELECT id, title, description, discount_percent, starts_at, ends_at, is_active
         FROM campaigns ORDER BY starts_at DESC LIMIT 200`,
      );
      return NextResponse.json({ campaigns: result.rows });
    }
    if (section === "reviews") {
      const result = await pool.query(
        `SELECT reviews.id, reviews.rating, reviews.comment, reviews.is_published, reviews.created_at,
                customers.first_name || ' ' || customers.last_name AS customer_name,
                employees.full_name AS employee_name, services.name AS service_name,
                appointments.booking_number
         FROM reviews
         JOIN customers ON customers.id = reviews.customer_id
         JOIN employees ON employees.id = reviews.employee_id
         JOIN appointments ON appointments.id = reviews.appointment_id
         JOIN services ON services.id = appointments.service_id
         ORDER BY reviews.created_at DESC LIMIT 200`,
      );
      return NextResponse.json({ reviews: result.rows });
    }
    if (section === "leaves") {
      const result = await pool.query(
        `SELECT employee_leaves.id, employee_leaves.employee_id, employee_leaves.starts_at,
                employee_leaves.ends_at, employee_leaves.reason, employees.full_name AS employee_name
         FROM employee_leaves JOIN employees ON employees.id = employee_leaves.employee_id
         ORDER BY employee_leaves.starts_at DESC LIMIT 300`,
      );
      const employees = await pool.query(
        "SELECT id, full_name FROM employees WHERE is_active = true ORDER BY full_name",
      );
      return NextResponse.json({ leaves: result.rows, employees: employees.rows });
    }
    if (section === "customers") {
      const query = new URL(request.url).searchParams.get("q")?.trim().slice(0, 100) ?? "";
      const result = await pool.query(
        `SELECT customers.id, customers.first_name, customers.last_name, customers.phone, customers.email,
                customers.private_notes, customers.created_at,
                count(appointments.id)::int AS appointment_count,
                max(appointments.starts_at) AS last_appointment
         FROM customers LEFT JOIN appointments ON appointments.customer_id = customers.id
         WHERE $1 = '' OR customers.phone ILIKE '%' || $1 || '%'
            OR customers.first_name ILIKE '%' || $1 || '%'
            OR customers.last_name ILIKE '%' || $1 || '%'
            OR coalesce(customers.email, '') ILIKE '%' || $1 || '%'
         GROUP BY customers.id ORDER BY last_appointment DESC NULLS LAST LIMIT 200`,
        [query],
      );
      return NextResponse.json({ customers: result.rows });
    }
    if (section === "expenses") {
      const result = await pool.query(
        `SELECT expenses.id, expenses.description, expenses.category, expenses.amount_cents,
                expenses.spent_at, users.email AS recorded_by
         FROM expenses LEFT JOIN users ON users.id = expenses.recorded_by
         ORDER BY expenses.spent_at DESC LIMIT 300`,
      );
      return NextResponse.json({ expenses: result.rows });
    }
    if (section === "notifications") {
      const result = await pool.query(
        `SELECT id, appointment_id, status, message, recipient_phone, notification_type,
                attempts, last_error, scheduled_at, sent_at
         FROM notifications
         ORDER BY created_at DESC LIMIT 300`,
      );
      return NextResponse.json({ notifications: result.rows });
    }
    if (section === "analytics") {
      const result = await pool.query(
        `WITH business AS (
           SELECT timezone FROM business_settings WHERE id = 1
         ),
         months AS (
           SELECT (date_trunc('month', now() AT TIME ZONE business.timezone) - month_offsets.months * interval '1 month')::date AS month,
                  business.timezone
           FROM business CROSS JOIN generate_series(0, 11) AS month_offsets(months)
         )
         SELECT months.month,
                count(appointments.id)::int AS appointment_count,
                count(appointments.id) FILTER (WHERE appointments.status = 'completed')::int AS completed_count,
                coalesce(sum(payments.amount_cents), 0)::int AS revenue_cents,
                coalesce(expense_totals.amount_cents, 0)::int AS expenses_cents
         FROM months
         LEFT JOIN appointments
           ON date_trunc('month', appointments.starts_at AT TIME ZONE months.timezone)::date = months.month
         LEFT JOIN payments ON payments.appointment_id = appointments.id
         LEFT JOIN LATERAL (
           SELECT sum(expenses.amount_cents)::int AS amount_cents
           FROM expenses
           WHERE date_trunc('month', expenses.spent_at AT TIME ZONE months.timezone)::date = months.month
         ) expense_totals ON true
         GROUP BY months.month, expense_totals.amount_cents
         ORDER BY months.month DESC`,
      );
      return NextResponse.json({ months: result.rows });
    }
    return NextResponse.json({ error: "Bilinmeyen yönetim bölümü." }, { status: 400 });
  } catch (error) {
    console.error("Could not load admin operations data.", error);
    return NextResponse.json({ error: "Yönetim verileri yüklenemedi." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const user = await adminOnly();
  if (!user) return NextResponse.json({ error: "Yönetici erişimi gerekiyor." }, { status: 403 });
  const body: unknown = await request.json().catch(() => null);
  if (typeof body !== "object" || body === null || !("type" in body)) {
    return NextResponse.json({ error: "İşlem bilgisi geçersiz." }, { status: 400 });
  }

  const pool = getPool();
  try {
    if (body.type === "campaign") {
      const parsed = campaignSchema.safeParse(body);
      if (!parsed.success) return NextResponse.json({ error: "Kampanya bilgilerini kontrol edin." }, { status: 400 });
      const value = parsed.data;
      const result = await pool.query(
        `INSERT INTO campaigns (title, description, discount_percent, starts_at, ends_at)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, title, description, discount_percent, starts_at, ends_at, is_active`,
        [value.title, value.description, value.discountPercent, value.startsAt, value.endsAt],
      );
      return NextResponse.json({ campaign: result.rows[0] }, { status: 201 });
    }
    if (body.type === "leave") {
      const parsed = leaveSchema.safeParse(body);
      if (!parsed.success) return NextResponse.json({ error: "İzin bilgilerini kontrol edin." }, { status: 400 });
      const value = parsed.data;
      const result = await pool.query(
        `INSERT INTO employee_leaves (employee_id, starts_at, ends_at, reason)
         SELECT id, $2, $3, $4 FROM employees WHERE id = $1 AND is_active = true
         RETURNING id, employee_id, starts_at, ends_at, reason`,
        [value.employeeId, value.startsAt, value.endsAt, value.reason],
      );
      if (!result.rowCount) return NextResponse.json({ error: "Aktif personel bulunamadı." }, { status: 404 });
      return NextResponse.json({ leave: result.rows[0] }, { status: 201 });
    }
    if (body.type === "expense") {
      const parsed = expenseSchema.safeParse(body);
      if (!parsed.success) return NextResponse.json({ error: "Gider bilgilerini kontrol edin." }, { status: 400 });
      const value = parsed.data;
      const result = await pool.query(
        `INSERT INTO expenses (description, category, amount_cents, spent_at, recorded_by)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, description, category, amount_cents, spent_at`,
        [value.description, value.category, value.amountCents, value.spentAt, user.id],
      );
      return NextResponse.json({ expense: result.rows[0] }, { status: 201 });
    }
    return NextResponse.json({ error: "Bu kayıt türü eklenemez." }, { status: 400 });
  } catch (error) {
    console.error("Could not create admin operation record.", error);
    if (typeof error === "object" && error !== null && "code" in error && error.code === "23P01") {
      return NextResponse.json({ error: "Bu personel için aynı saatte başka bir izin kaydı var." }, { status: 409 });
    }
    return NextResponse.json({ error: "Kayıt oluşturulamadı." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const user = await adminOnly();
  if (!user) return NextResponse.json({ error: "Yönetici erişimi gerekiyor." }, { status: 403 });
  const body: unknown = await request.json().catch(() => null);
  if (typeof body !== "object" || body === null || !("type" in body)) {
    return NextResponse.json({ error: "İşlem bilgisi geçersiz." }, { status: 400 });
  }
  const pool = getPool();
  try {
    if (body.type === "review") {
      const parsed = z.object({ id: z.string().uuid(), isPublished: z.boolean() }).safeParse(body);
      if (!parsed.success) return NextResponse.json({ error: "Yorum bilgisi geçersiz." }, { status: 400 });
      const result = await pool.query(
        "UPDATE reviews SET is_published = $2 WHERE id = $1 RETURNING id, is_published",
        [parsed.data.id, parsed.data.isPublished],
      );
      if (!result.rowCount) return NextResponse.json({ error: "Yorum bulunamadı." }, { status: 404 });
      return NextResponse.json({ review: result.rows[0] });
    }
    if (body.type === "campaign") {
      const parsed = z.object({ id: z.string().uuid(), isActive: z.boolean() }).safeParse(body);
      if (!parsed.success) return NextResponse.json({ error: "Kampanya bilgisi geçersiz." }, { status: 400 });
      const result = await pool.query(
        "UPDATE campaigns SET is_active = $2 WHERE id = $1 RETURNING id, is_active",
        [parsed.data.id, parsed.data.isActive],
      );
      if (!result.rowCount) return NextResponse.json({ error: "Kampanya bulunamadı." }, { status: 404 });
      return NextResponse.json({ campaign: result.rows[0] });
    }
    if (body.type === "customer") {
      const parsed = z.object({
        id: z.string().uuid(),
        email: z.string().trim().email().max(254).nullable(),
        privateNotes: z.string().trim().max(2000),
      }).safeParse(body);
      if (!parsed.success) return NextResponse.json({ error: "Müşteri bilgilerini kontrol edin." }, { status: 400 });
      const result = await pool.query(
        `UPDATE customers SET email = $2, private_notes = $3, updated_at = now()
         WHERE id = $1 RETURNING id, email, private_notes`,
        [parsed.data.id, parsed.data.email, parsed.data.privateNotes],
      );
      if (!result.rowCount) return NextResponse.json({ error: "Müşteri bulunamadı." }, { status: 404 });
      return NextResponse.json({ customer: result.rows[0] });
    }
    if (body.type === "notification") {
      const parsed = z.object({ id: z.string().uuid() }).safeParse(body);
      if (!parsed.success) return NextResponse.json({ error: "Bildirim kaydı geçersiz." }, { status: 400 });
      const notification = await pool.query(
        "SELECT notification_type, template_name FROM notifications WHERE id = $1 AND status = 'failed'",
        [parsed.data.id],
      );
      if (!notification.rowCount) return NextResponse.json({ error: "Başarısız bildirim bulunamadı." }, { status: 404 });
      const notificationType = notification.rows[0].notification_type ?? "booking_confirmation";
      const configuredTemplate = notificationType.startsWith("waitlist_offer:")
        ? process.env.WHATSAPP_WAITLIST_TEMPLATE_NAME
        : notificationType === "appointment_reminder"
          ? process.env.WHATSAPP_REMINDER_TEMPLATE_NAME
          : notificationType.startsWith("appointment_")
            ? process.env.WHATSAPP_UPDATE_TEMPLATE_NAME
            : process.env.WHATSAPP_CONFIRMATION_TEMPLATE_NAME;
      if (
        !process.env.WHATSAPP_ACCESS_TOKEN ||
        !process.env.WHATSAPP_PHONE_NUMBER_ID ||
        !process.env.WHATSAPP_API_VERSION ||
        !(notification.rows[0].template_name ?? configuredTemplate)
      ) {
        return NextResponse.json({ error: "WhatsApp Cloud API ayarları tamamlanmadan yeniden denenemez." }, { status: 503 });
      }
      const result = await pool.query(
        `UPDATE notifications SET status = 'queued', attempts = 0, last_error = NULL,
           scheduled_at = now(), updated_at = now()
         WHERE id = $1 AND status = 'failed' RETURNING id`,
        [parsed.data.id],
      );
      if (!result.rowCount) return NextResponse.json({ error: "Başarısız bildirim bulunamadı." }, { status: 404 });
      return NextResponse.json({ success: true });
    }
    return NextResponse.json({ error: "Bu kayıt güncellenemez." }, { status: 400 });
  } catch (error) {
    console.error("Could not update admin operation record.", error);
    return NextResponse.json({ error: "Kayıt güncellenemedi." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const user = await adminOnly();
  if (!user) return NextResponse.json({ error: "Yönetici erişimi gerekiyor." }, { status: 403 });
  const parsed = z.object({
    type: z.enum(["campaign", "leave", "expense", "review"]),
    id: z.string().uuid(),
  }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Silinecek kayıt bilgisi geçersiz." }, { status: 400 });
  const table = {
    campaign: "campaigns",
    leave: "employee_leaves",
    expense: "expenses",
    review: "reviews",
  }[parsed.data.type];

  try {
    const result = await getPool().query(`DELETE FROM ${table} WHERE id = $1 RETURNING id`, [parsed.data.id]);
    if (!result.rowCount) return NextResponse.json({ error: "Kayıt bulunamadı." }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Could not delete admin operation record.", error);
    return NextResponse.json({ error: "Kayıt silinemedi." }, { status: 500 });
  }
}
