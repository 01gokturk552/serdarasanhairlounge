"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowUpRight, CalendarDays, Check, Clock3, CreditCard, LogOut, Scissors, TrendingUp } from "lucide-react";

export type DashboardStats = {
  appointments_today: number;
  pending: number;
  confirmed_today: number;
  completed_today: number;
  revenue_today: number;
  revenue_month: number;
};

export type AdminAppointment = {
  id: string;
  booking_number: string;
  customer_name: string;
  starts_at: string;
  status: string;
  service_price_cents: number;
  employee_name: string;
  service_name: string;
  paid_amount_cents: number | null;
  payment_method: string | null;
};

type Props = {
  user: { name: string; role: "admin" | "staff" };
  stats: DashboardStats;
  appointments: AdminAppointment[];
  todayLabel: string;
};

const statusNames: Record<string, string> = {
  pending: "Bekliyor",
  confirmed: "Onaylandı",
  completed: "Tamamlandı",
  cancelled: "İptal edildi",
  rejected: "Reddedildi",
  no_show: "Gelmedi",
};

const paymentNames: Record<string, string> = {
  cash: "Nakit",
  card: "Kart",
  bank_transfer: "Havale / EFT",
};

function money(value: number) {
  return new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 }).format(value / 100);
}

function appointmentDate(value: string) {
  return new Intl.DateTimeFormat("tr-TR", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Istanbul",
  }).format(new Date(value));
}

export default function AdminDashboard({ user, stats, appointments: initialAppointments, todayLabel }: Props) {
  const router = useRouter();
  const [appointments, setAppointments] = useState(initialAppointments);
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [workingId, setWorkingId] = useState("");
  const [error, setError] = useState("");

  async function updateStatus(appointmentId: string, status: string) {
    setWorkingId(appointmentId);
    setError("");
    try {
      const response = await fetch("/api/admin/appointments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ appointmentId, status }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Randevu güncellenemedi.");
      setAppointments((current) => current.map((item) => item.id === appointmentId ? { ...item, status: data.appointment.status } : item));
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Randevu güncellenemedi.");
    } finally {
      setWorkingId("");
    }
  }

  async function recordPayment(appointmentId: string) {
    setWorkingId(appointmentId);
    setError("");
    try {
      const response = await fetch("/api/admin/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ appointmentId, method: paymentMethod }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Ödeme kaydedilemedi.");
      setAppointments((current) => current.map((item) => item.id === appointmentId
        ? { ...item, paid_amount_cents: data.payment.amount_cents, payment_method: data.payment.method }
        : item));
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Ödeme kaydedilemedi.");
    } finally {
      setWorkingId("");
    }
  }

  async function logout() {
    setError("");
    try {
      const response = await fetch("/api/admin/session", { method: "DELETE" });
      if (!response.ok) throw new Error("Oturum kapatılamadı.");
      router.replace("/salon-kontrol");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Oturum kapatılamadı.");
    }
  }

  return (
    <main className="admin-shell">
      <aside className="admin-sidebar">
        <Link className="brand admin-brand" href="/">
          <span className="brand-mark brand-logo-image" style={{ backgroundImage: 'url("/hair-lounge-logo.jpg")', backgroundSize: "cover", backgroundPosition: "center", border: 0 }} />
          <span className="brand-copy"><strong>SERDAR ASAN</strong><small>HAIR LOUNGE</small></span>
        </Link>
        <div className="sidebar-label">ÇALIŞMA ALANI</div>
        <a className="admin-nav active" href="#genel"><TrendingUp size={16} /> Genel bakış</a>
        <a className="admin-nav" href="#randevular"><CalendarDays size={16} /> Randevular</a>
        <Link className="admin-nav" href="/admin/calendar"><CalendarDays size={16} /> Takvim</Link>
        {user.role === "admin" && <Link className="admin-nav" href="/admin/manage"><Scissors size={16} /> İşletme yönetimi</Link>}
        {user.role === "admin" && <Link className="admin-nav" href="/admin/operations"><TrendingUp size={16} /> Operasyon merkezi</Link>}
        <div className="sidebar-note">
          <span className="online-dot" />
          <div><strong>Oturum açık</strong><small>{user.role === "admin" ? "Yönetici" : "Personel"} erişimi</small></div>
        </div>
        <button className="admin-logout" type="button" onClick={logout}><LogOut size={15} /> Güvenli çıkış</button>
      </aside>

      <section className="admin-main">
        <header className="admin-topbar">
          <div><span className="admin-breadcrumb">PANEL / GENEL BAKIŞ</span><h1>Merhaba, {user.name}</h1></div>
          <div className="admin-topbar-actions">
            <Link className="site-preview-link" href="/admin/calendar">Takvim</Link>
            {user.role === "admin" && <Link className="site-preview-link" href="/admin/operations">Operasyon merkezi</Link>}
            {user.role === "admin" && <Link className="site-preview-link" href="/admin/manage">İşletme yönetimi</Link>}
            <Link className="site-preview-link" href="/">Siteyi görüntüle <ArrowUpRight size={14} /></Link>
          </div>
        </header>

        <div className="admin-content" id="genel">
          <div className="admin-section-heading">
            <div><p className="eyebrow dark-eyebrow">SALON PERFORMANSI</p><h2>Bugünün <em>özeti.</em></h2></div>
            <span className="today-label"><Clock3 size={14} /> {todayLabel}</span>
          </div>
          <div className="stats-grid">
            <article className="stat-card"><span>BUGÜNKÜ RANDEVU</span><strong>{stats.appointments_today}</strong><small>Takvimdeki toplam</small><CalendarDays size={17} /></article>
            <article className="stat-card"><span>ONAY BEKLİYOR</span><strong>{stats.pending}</strong><small>İşlem bekleyen</small><Clock3 size={17} /></article>
            <article className="stat-card"><span>BUGÜN TAMAMLANAN</span><strong>{stats.completed_today}</strong><small>Hizmet tamamlandı</small><Check size={17} /></article>
            <article className="stat-card"><span>BUGÜNKÜ TAHSİLAT</span><strong>{money(stats.revenue_today)}</strong><small>Kaydedilen ödemeler</small><CreditCard size={17} /></article>
            <article className="stat-card stat-card-wide"><span>BU AY TAHSİLAT</span><strong>{money(stats.revenue_month)}</strong><small>Sisteme kaydedilmiş ödemeler</small><TrendingUp size={17} /></article>
          </div>

          <section className="admin-appointments" id="randevular">
            <div className="admin-section-heading appointment-heading">
              <div><p className="eyebrow dark-eyebrow">TAKVİM</p><h2>Randevular <em>&nbsp;</em></h2></div>
              <span className="appointment-count">{appointments.length} kayıt gösteriliyor</span>
            </div>
            {error && <p className="form-error" role="alert">{error}</p>}
            {appointments.length ? (
              <div className="appointments-table-wrap">
                <table className="appointments-table">
                  <thead><tr><th>RANDEVU</th><th>MİSAFİR / HİZMET</th><th>BERBER</th><th>DURUM</th><th>ÜCRET</th><th>İŞLEM</th></tr></thead>
                  <tbody>
                    {appointments.map((appointment) => (
                      <tr key={appointment.id}>
                        <td><strong>{appointmentDate(appointment.starts_at)}</strong><small>{appointment.booking_number}</small></td>
                        <td><strong>{appointment.customer_name}</strong><small>{appointment.service_name}</small></td>
                        <td>{appointment.employee_name}</td>
                        <td><span className={`status-pill status-${appointment.status}`}>{statusNames[appointment.status] ?? appointment.status}</span></td>
                        <td>
                          {appointment.paid_amount_cents !== null
                            ? <><strong>{money(appointment.paid_amount_cents)}</strong><small>{paymentNames[appointment.payment_method ?? ""]}</small></>
                            : money(appointment.service_price_cents)}
                        </td>
                        <td>
                          <div className="appointment-actions">
                            {appointment.status === "pending" && <>
                              <button type="button" disabled={workingId === appointment.id} onClick={() => updateStatus(appointment.id, "confirmed")}>Onayla</button>
                              <button type="button" disabled={workingId === appointment.id} onClick={() => updateStatus(appointment.id, "rejected")}>Reddet</button>
                            </>}
                            {appointment.status === "confirmed" && <>
                              <button type="button" disabled={workingId === appointment.id} onClick={() => updateStatus(appointment.id, "completed")}>Tamamlandı</button>
                              <button type="button" disabled={workingId === appointment.id} onClick={() => updateStatus(appointment.id, "no_show")}>Gelmedi</button>
                              <button type="button" disabled={workingId === appointment.id} onClick={() => updateStatus(appointment.id, "cancelled")}>İptal</button>
                            </>}
                            {appointment.status === "completed" && appointment.paid_amount_cents === null && <>
                              <select aria-label="Ödeme yöntemi" value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)}>
                                <option value="cash">Nakit</option><option value="card">Kart</option><option value="bank_transfer">Havale</option>
                              </select>
                              <button type="button" disabled={workingId === appointment.id} onClick={() => recordPayment(appointment.id)}>Tahsil et</button>
                            </>}
                            {["cancelled", "rejected", "no_show", "completed"].includes(appointment.status) && (
                              <span className="no-action">{workingId === appointment.id ? "Kaydediliyor…" : "—"}</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <div className="empty-data"><p>Henüz randevu kaydı yok.</p></div>}
          </section>
          <p className="admin-footer-note">Finans toplamları yalnızca tamamlanmış randevular için panele kaydedilen tahsilatları içerir.</p>
        </div>
      </section>
    </main>
  );
}
