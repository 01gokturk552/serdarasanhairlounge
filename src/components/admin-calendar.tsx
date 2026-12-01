"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ChevronLeft, ChevronRight, LoaderCircle } from "lucide-react";

type Employee = { id: string; full_name: string };
type Service = { id: string; name: string; duration_minutes: number; price_cents: number };
type CalendarAppointment = {
  id: string;
  booking_number: string;
  customer_name: string;
  starts_at: string;
  ends_at: string;
  status: string;
  employee_id: string;
  employee_name: string;
  service_name: string;
};

const START_HOUR = 8;
const END_HOUR = 22;
const SLOT_MINUTES = 15;
const SLOT_HEIGHT = 24;
const timezone = "Europe/Istanbul";

function todayInSalon() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function localParts(value: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(value));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "00";
  return { hour: Number(get("hour")), minute: Number(get("minute")) };
}

function zonedTimeToIso(date: string, hour: number, minute: number) {
  const target = Date.parse(`${date}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00Z`);
  let guess = target;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date(guess));
    const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
    const represented = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
    guess += target - represented;
  }
  return new Date(guess).toISOString();
}

function displayTime(value: string) {
  return new Intl.DateTimeFormat("tr-TR", {
    hour: "2-digit", minute: "2-digit", timeZone: timezone,
  }).format(new Date(value));
}

export default function AdminCalendar({ user }: { user: { name: string; role: "admin" | "staff" } }) {
  const [date, setDate] = useState(todayInSalon);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [appointments, setAppointments] = useState<CalendarAppointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [movingId, setMovingId] = useState("");
  const [notice, setNotice] = useState("");
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/admin/calendar?date=${date}`);
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Takvim yüklenemedi.");
      setAppointments(result.appointments);
      setEmployees(result.employees);
      setServices(result.services ?? []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Takvim yüklenemedi.");
    } finally {
      setLoading(false);
    }
  }, [date]);

  useEffect(() => {
    let active = true;
    fetch(`/api/admin/calendar?date=${date}`)
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error ?? "Takvim yüklenemedi.");
        if (active) {
          setAppointments(result.appointments);
          setEmployees(result.employees);
          setServices(result.services ?? []);
        }
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Takvim yüklenemedi.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [date]);

  async function move(appointmentId: string, employeeId: string, startsAt: string) {
    setMovingId(appointmentId);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin/calendar", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ appointmentId, employeeId, startsAt }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Randevu taşınamadı.");
      setNotice("Randevu yeni saatine taşındı.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Randevu taşınamadı.");
    } finally {
      setMovingId("");
    }
  }

  async function createAppointment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const time = String(formData.get("time"));
    if (!time) return;
    setCreating(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin/calendar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          employeeId: String(formData.get("employeeId")),
          serviceId: String(formData.get("serviceId")),
          startsAt: zonedTimeToIso(date, Number(time.slice(0, 2)), Number(time.slice(3, 5))),
          firstName: String(formData.get("firstName")),
          lastName: String(formData.get("lastName")),
          phone: String(formData.get("phone")),
          note: String(formData.get("note") ?? ""),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Randevu oluşturulamadı.");
      form.reset();
      setNotice("Yeni randevu takvime eklendi.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Randevu oluşturulamadı.");
    } finally {
      setCreating(false);
    }
  }

  function onDrop(event: React.DragEvent<HTMLDivElement>, employeeId: string, hour: number, minute: number) {
    event.preventDefault();
    const appointmentId = event.dataTransfer.getData("text/appointment-id");
    if (appointmentId) void move(appointmentId, employeeId, zonedTimeToIso(date, hour, minute));
  }

  const slots = Array.from({ length: (END_HOUR - START_HOUR) * 60 / SLOT_MINUTES }, (_, index) => ({
    hour: START_HOUR + Math.floor(index * SLOT_MINUTES / 60),
    minute: index * SLOT_MINUTES % 60,
  }));
  const dateLabel = new Intl.DateTimeFormat("tr-TR", {
    weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
  }).format(new Date(`${date}T12:00:00Z`));

  return (
    <main className="calendar-page">
      <header className="management-header">
        <Link className="back-button" href="/admin"><ArrowLeft size={15} /> Panele dön</Link>
        <p className="eyebrow dark-eyebrow">TAKVİM · {user.role === "admin" ? "YÖNETİCİ" : "PERSONEL"}</p>
        <h1>Randevu <em>takvimi.</em></h1>
        <p className="management-intro">Randevuyu tutup uygun personelin saat aralığına sürükleyin. Değişiklikler çalışma saatlerine göre doğrulanır.</p>
      </header>
      <div className="calendar-toolbar">
        <div className="calendar-date-control">
            <button type="button" className="back-button" aria-label="Önceki gün" onClick={() => { setLoading(true); setDate((current) => { const next = new Date(`${current}T12:00:00Z`); next.setUTCDate(next.getUTCDate() - 1); return next.toISOString().slice(0, 10); }); }}><ChevronLeft size={16} /></button>
            <label><span>TAKVİM TARİHİ</span><input type="date" value={date} onChange={(event) => { setLoading(true); setDate(event.target.value); }} /></label>
            <button type="button" className="back-button" aria-label="Sonraki gün" onClick={() => { setLoading(true); setDate((current) => { const next = new Date(`${current}T12:00:00Z`); next.setUTCDate(next.getUTCDate() + 1); return next.toISOString().slice(0, 10); }); }}><ChevronRight size={16} /></button>
        </div>
        <strong>{dateLabel}</strong>
      </div>
      {error && <p className="management-message message-error" role="alert">{error}</p>}
      {notice && <p className="management-message message-success" role="status">{notice}</p>}
      {loading && <p className="management-message"><LoaderCircle className="spin" size={15} /> Yükleniyor…</p>}
      {!loading && (
        <form className="calendar-create-form" onSubmit={createAppointment}>
          <label><span>PERSONEL</span><select name="employeeId" required defaultValue={employees[0]?.id ?? ""}>{employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.full_name}</option>)}</select></label>
          <label><span>HİZMET</span><select name="serviceId" required defaultValue={services[0]?.id ?? ""}>{services.map((service) => <option key={service.id} value={service.id}>{service.name} · {service.duration_minutes} dk</option>)}</select></label>
          <label><span>SAAT</span><input name="time" type="time" step="900" required defaultValue="09:00" /></label>
          <label><span>AD</span><input name="firstName" required minLength={2} maxLength={80} /></label>
          <label><span>SOYAD</span><input name="lastName" required minLength={2} maxLength={80} /></label>
          <label><span>TELEFON</span><input name="phone" type="tel" required minLength={10} maxLength={24} /></label>
          <label className="calendar-create-note"><span>NOT</span><input name="note" maxLength={500} /></label>
          <button className="back-button" type="submit" disabled={creating || !employees.length || !services.length}>{creating ? "Ekleniyor…" : "Randevu ekle"}</button>
        </form>
      )}
      {!loading && employees.length === 0 && <p className="management-message">Bu gün için aktif personel bulunamadı.</p>}
      {!loading && employees.length > 0 && (
        <div className="calendar-scroll">
          <div className="calendar-board" style={{ minWidth: `${110 + employees.length * 230}px` }}>
            <div className="calendar-time-column">
              <div className="calendar-column-header">SAAT</div>
              {slots.map(({ hour, minute }) => <div className="calendar-time-slot" key={`${hour}-${minute}`}>{minute === 0 ? `${String(hour).padStart(2, "0")}:00` : ""}</div>)}
            </div>
            {employees.map((employee) => {
              const items = appointments.filter((appointment) => appointment.employee_id === employee.id);
              return (
                <div className="calendar-employee-column" key={employee.id}>
                  <div className="calendar-column-header">{employee.full_name}</div>
                  <div className="calendar-day-track">
                    {slots.map(({ hour, minute }) => <div
                      className="calendar-drop-slot"
                      key={`${hour}-${minute}`}
                      onDragOver={(event) => event.preventDefault()}
                      onDrop={(event) => onDrop(event, employee.id, hour, minute)}
                    />)}
                    {items.map((appointment) => {
                      const starts = localParts(appointment.starts_at);
                      const ends = localParts(appointment.ends_at);
                      const top = ((starts.hour - START_HOUR) * 60 + starts.minute) / SLOT_MINUTES * SLOT_HEIGHT;
                      let duration = (ends.hour * 60 + ends.minute) - (starts.hour * 60 + starts.minute);
                      if (duration <= 0) duration += 24 * 60;
                      return <article
                        key={appointment.id}
                        className={`calendar-appointment status-${appointment.status}`}
                        style={{ top, height: Math.max(46, duration / SLOT_MINUTES * SLOT_HEIGHT - 2) }}
                        draggable={["pending", "confirmed"].includes(appointment.status) && new Date(appointment.starts_at) > new Date()}
                        onDragStart={(event) => event.dataTransfer.setData("text/appointment-id", appointment.id)}
                        title={`${appointment.customer_name} · ${appointment.service_name}`}
                      >
                        <strong>{displayTime(appointment.starts_at)}–{displayTime(appointment.ends_at)}</strong>
                        <span>{appointment.customer_name}</span>
                        <small>{appointment.service_name} · {appointment.booking_number}</small>
                      </article>;
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
      {!loading && <section className="calendar-appointment-list">
        <h2>{dateLabel} · {appointments.length} randevu</h2>
        {appointments.map((appointment) => <article key={appointment.id}>
          <div><strong>{displayTime(appointment.starts_at)} · {appointment.customer_name}</strong><small>{appointment.service_name} · {appointment.employee_name} · {appointment.booking_number}</small></div>
          <label><span>YENİ SAAT</span><input
            type="datetime-local"
            defaultValue={`${date}T${displayTime(appointment.starts_at)}`}
            onChange={(event) => {
              const [day, time] = event.target.value.split("T");
              if (!day || !time) return;
              event.currentTarget.dataset.iso = zonedTimeToIso(day, Number(time.slice(0, 2)), Number(time.slice(3, 5)));
            }}
          /></label>
          {user.role === "admin" && <select aria-label="Personel seç" defaultValue={appointment.employee_id} onChange={(event) => { const input = event.currentTarget.parentElement?.querySelector<HTMLInputElement>("input[type=datetime-local]"); if (input) input.dataset.employeeId = event.target.value; }}>
            {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.full_name}</option>)}
          </select>}
          <button className="back-button" type="button" disabled={movingId === appointment.id} onClick={(event) => {
            const row = event.currentTarget.parentElement;
            const input = row?.querySelector<HTMLInputElement>("input[type=datetime-local]");
            const parts = localParts(appointment.starts_at);
            const startsAt = input?.dataset.iso ?? zonedTimeToIso(date, parts.hour, parts.minute);
            const employeeId = input?.dataset.employeeId ?? appointment.employee_id;
            void move(appointment.id, employeeId, startsAt);
          }}>Taşı</button>
        </article>)}
      </section>}
    </main>
  );
}
