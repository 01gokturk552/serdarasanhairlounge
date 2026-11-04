"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CalendarDays, Check, LoaderCircle, LogOut, MessageCircle, Star } from "lucide-react";

export type PortalService = { id: string; name: string };
type Appointment = {
  id: string;
  booking_number: string;
  starts_at: string;
  ends_at: string;
  status: string;
  service_id: string;
  employee_id: string;
  service_name: string;
  employee_name: string;
  service_price_cents: number;
  review_id: string | null;
};
type Slot = { employeeId: string; employeeName: string; startsAt: string };

const statusNames: Record<string, string> = {
  pending: "Onay bekliyor",
  confirmed: "Onaylandı",
  completed: "Tamamlandı",
  cancelled: "İptal edildi",
  rejected: "Reddedildi",
  no_show: "Gelmedi",
};

function getDateBounds() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  const min = `${value("year")}-${value("month")}-${value("day")}`;
  const max = new Date(`${min}T00:00:00.000Z`);
  max.setUTCDate(max.getUTCDate() + 60);
  return { min, max: max.toISOString().slice(0, 10) };
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("tr-TR", {
    weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit",
    timeZone: "Europe/Istanbul",
  }).format(new Date(value));
}

export default function CustomerPortal({ services }: { services: PortalService[] }) {
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [authenticated, setAuthenticated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [rescheduleId, setRescheduleId] = useState("");
  const [date, setDate] = useState("");
  const [slots, setSlots] = useState<Slot[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<Slot | null>(null);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const dateBounds = getDateBounds();
  const slotsRequest = useRef<AbortController | null>(null);

  useEffect(() => () => slotsRequest.current?.abort(), []);

  async function loadAppointments() {
    const response = await fetch("/api/customer/appointments");
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? "Randevular yüklenemedi.");
    setAppointments(result.appointments);
  }

  useEffect(() => {
    fetch("/api/customer/session")
      .then(async (response) => {
        const result = await response.json();
        if (result.authenticated) {
          setAuthenticated(true);
          await loadAppointments();
        }
      })
      .catch(() => setError("Oturum bilgisi kontrol edilemedi."))
      .finally(() => setLoading(false));
  }, []);

  async function sendCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setWorking("code");
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/customer/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "request-code", phone }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Kod gönderilemedi.");
      setCodeSent(true);
      setNotice("WhatsApp doğrulama kodu gönderildi. Kod 10 dakika geçerlidir.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Kod gönderilemedi.");
    } finally {
      setWorking("");
    }
  }

  async function verifyCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setWorking("code");
    setError("");
    try {
      const response = await fetch("/api/customer/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "verify-code", phone, code }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Doğrulama başarısız.");
      await loadAppointments();
      setAuthenticated(true);
      setNotice("Telefon doğrulandı.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Doğrulama başarısız.");
    } finally {
      setWorking("");
      setLoading(false);
    }
  }

  async function logout() {
    await fetch("/api/customer/session", { method: "DELETE" });
    setAppointments([]);
    setAuthenticated(false);
    setCodeSent(false);
    setCode("");
    setNotice("");
  }

  async function cancel(appointment: Appointment) {
    if (!window.confirm(`${formatDate(appointment.starts_at)} tarihli randevunuz iptal edilsin mi?`)) return;
    setWorking(appointment.id);
    setError("");
    try {
      const response = await fetch("/api/customer/appointments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel", appointmentId: appointment.id }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Randevu iptal edilemedi.");
      await loadAppointments();
      setNotice("Randevunuz iptal edildi.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Randevu iptal edilemedi.");
    } finally {
      setWorking("");
    }
  }

  async function loadSlots(appointment: Appointment) {
    if (!date) {
      setError("Yeni bir tarih seçin, ardından müsait saatleri görüntüleyin.");
      return;
    }
    slotsRequest.current?.abort();
    const request = new AbortController();
    slotsRequest.current = request;
    setLoadingSlots(true);
    setError("");
    setNotice("");
    setSlots([]);
    setSelectedSlot(null);
    try {
      const response = await fetch(`/api/availability?${new URLSearchParams({ serviceId: appointment.service_id, date })}`, {
        signal: request.signal,
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Uygun saatler yüklenemedi.");
      setSlots(result.slots);
      if (!result.slots.length) setNotice("Bu tarihte uygun saat bulunamadı. Başka bir gün deneyin.");
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      setError(cause instanceof Error ? cause.message : "Uygun saatler yüklenemedi.");
    } finally {
      if (slotsRequest.current === request) {
        slotsRequest.current = null;
        setLoadingSlots(false);
      }
    }
  }

  function openReschedule(appointment: Appointment) {
    slotsRequest.current?.abort();
    slotsRequest.current = null;
    setRescheduleId(appointment.id);
    setDate("");
    setSlots([]);
    setSelectedSlot(null);
    setLoadingSlots(false);
    setError("");
    setNotice("");
  }

  async function reschedule(appointment: Appointment) {
    if (!selectedSlot) return;
    setWorking(appointment.id);
    setError("");
    try {
      const response = await fetch("/api/customer/appointments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reschedule",
          appointmentId: appointment.id,
          employeeId: selectedSlot.employeeId,
          startsAt: selectedSlot.startsAt,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Randevu değiştirilemedi.");
      await loadAppointments();
      setRescheduleId("");
      setNotice("Randevunuz yeni saate alındı.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Randevu değiştirilemedi.");
    } finally {
      setWorking("");
    }
  }

  async function submitReview(event: FormEvent<HTMLFormElement>, appointmentId: string) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    setWorking(appointmentId);
    setError("");
    try {
      const response = await fetch("/api/customer/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          appointmentId,
          rating: Number(formData.get("rating")),
          comment: String(formData.get("comment") ?? ""),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Yorum gönderilemedi.");
      await loadAppointments();
      setNotice("Yorumunuz moderasyon için gönderildi.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Yorum gönderilemedi.");
    } finally {
      setWorking("");
    }
  }

  async function joinWaitlist(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    setWorking("waitlist");
    setError("");
    try {
      const response = await fetch("/api/customer/waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          serviceId: String(formData.get("serviceId")),
          employeeId: String(formData.get("employeeId") || "") || null,
          preferredStart: new Date(String(formData.get("preferredStart"))).toISOString(),
          preferredEnd: new Date(String(formData.get("preferredEnd"))).toISOString(),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Bekleme listesine eklenemedi.");
      setNotice("Uygunluk oluşursa sizinle WhatsApp üzerinden iletişime geçeceğiz.");
      form.reset();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Bekleme listesine eklenemedi.");
    } finally {
      setWorking("");
    }
  }

  return (
    <main className="customer-portal">
      <header className="customer-portal-header">
        <Link className="back-button" href="/"><ArrowLeft size={15} /> Ana sayfa</Link>
        <p className="eyebrow dark-eyebrow">MİSAFİR HESABI</p>
        <h1>Randevuların <em>kontrolünde.</em></h1>
        <p className="management-intro">Randevularınızı görmek ve yönetmek için kayıtlı telefon numaranızı WhatsApp ile doğrulayın.</p>
      </header>
      {error && <p className="management-message message-error" role="alert">{error}</p>}
      {notice && <p className="management-message message-success" role="status"><Check size={15} /> {notice}</p>}
      {loading ? <p className="management-message"><LoaderCircle className="spin" size={15} /> Yükleniyor…</p> : null}
      {!loading && !authenticated && (
        <section className="customer-portal-card">
          <h2>{codeSent ? "Telefonunu doğrula" : "Randevularına giriş yap"}</h2>
          {!codeSent ? (
            <form className="portal-login-form" onSubmit={(event) => void sendCode(event)}>
              <label><span>TELEFON NUMARASI</span><input type="tel" required minLength={10} maxLength={32} value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+90 5XX XXX XX XX" /></label>
              <button className="button" disabled={working === "code"}><MessageCircle size={15} /> WhatsApp ile kod gönder</button>
            </form>
          ) : (
            <form className="portal-login-form" onSubmit={(event) => void verifyCode(event)}>
              <p>{phone} numarasına gelen 6 haneli kodu girin.</p>
              <label><span>DOĞRULAMA KODU</span><input inputMode="numeric" autoComplete="one-time-code" required pattern="[0-9]{6}" maxLength={6} value={code} onChange={(event) => setCode(event.target.value)} /></label>
              <button className="button" disabled={working === "code"}><Check size={15} /> Doğrula ve devam et</button>
              <button className="back-button" type="button" onClick={() => setCodeSent(false)}>Telefon numarasını değiştir</button>
            </form>
          )}
        </section>
      )}
      {!loading && authenticated && (
        <>
          <div className="customer-portal-toolbar"><h2>Randevularım <span>{appointments.length}</span></h2><button className="back-button" type="button" onClick={() => void logout()}><LogOut size={14} /> Çıkış yap</button></div>
          {!appointments.length && <p className="management-message">Bu telefon numarasıyla henüz randevu oluşturulmamış.</p>}
          <div className="customer-appointments">
            {appointments.map((appointment) => {
              const upcoming = ["pending", "confirmed"].includes(appointment.status) && new Date(appointment.starts_at) > new Date();
              return (
                <article className="customer-appointment-card" key={appointment.id}>
                  <div className="customer-appointment-heading">
                    <div><p className="eyebrow dark-eyebrow">{appointment.booking_number}</p><h3>{appointment.service_name}</h3><p>{appointment.employee_name} · {formatDate(appointment.starts_at)}</p></div>
                    <span className={`status-pill status-${appointment.status}`}>{statusNames[appointment.status] ?? appointment.status}</span>
                  </div>
                  {upcoming && <div className="customer-appointment-actions">
                    <button className="back-button" type="button" disabled={working === appointment.id} onClick={() => void cancel(appointment)}>Randevuyu iptal et</button>
                    <button className="back-button" type="button" onClick={() => openReschedule(appointment)}>Saati değiştir</button>
                  </div>}
                  {rescheduleId === appointment.id && (
                    <div className="portal-reschedule">
                      <label><span>YENİ TARİH</span><input type="date" min={dateBounds.min} max={dateBounds.max} value={date} onChange={(event) => {
                        slotsRequest.current?.abort();
                        slotsRequest.current = null;
                        setDate(event.target.value);
                        setSlots([]);
                        setSelectedSlot(null);
                        setLoadingSlots(false);
                        setError("");
                        setNotice("");
                      }} /></label>
                      <button className="back-button" type="button" disabled={loadingSlots} onClick={() => void loadSlots(appointment)}>
                        {loadingSlots ? <LoaderCircle className="spin" size={14} /> : <CalendarDays size={14} />}
                        {loadingSlots ? "Saatler yükleniyor…" : "Saatleri göster"}
                      </button>
                      <div className="portal-slot-list">
                        {slots.map((slot) => <button key={`${slot.employeeId}-${slot.startsAt}`} className={selectedSlot?.employeeId === slot.employeeId && selectedSlot.startsAt === slot.startsAt ? "selected" : ""} type="button" onClick={() => setSelectedSlot(slot)}>{formatDate(slot.startsAt)} · {slot.employeeName}</button>)}
                      </div>
                      {selectedSlot && <button className="button" type="button" disabled={working === appointment.id} onClick={() => void reschedule(appointment)}>Yeni saati onayla</button>}
                    </div>
                  )}
                  {appointment.status === "completed" && !appointment.review_id && (
                    <form className="portal-review-form" onSubmit={(event) => void submitReview(event, appointment.id)}>
                      <label><span>PUANINIZ</span><select name="rating" defaultValue="5"><option value="5">5 — Harika</option><option value="4">4 — Çok iyi</option><option value="3">3 — İyi</option><option value="2">2 — Geliştirilebilir</option><option value="1">1 — Memnun kalmadım</option></select></label>
                      <label><span>YORUM</span><textarea name="comment" maxLength={1000} rows={2} placeholder="Deneyiminizi paylaşın (isteğe bağlı)" /></label>
                      <button className="back-button" disabled={working === appointment.id}><Star size={14} /> Yorum gönder</button>
                    </form>
                  )}
                  {appointment.review_id && <p className="customer-review-note">Yorumunuz için teşekkürler.</p>}
                </article>
              );
            })}
          </div>
          <section className="customer-portal-card waitlist-card">
            <h2>Müsait yer bekle</h2>
            <p>İstediğiniz saat doluysa, uygunluk oluştuğunda haber vermemiz için bekleme listesine katılın.</p>
            <form className="waitlist-form" onSubmit={(event) => void joinWaitlist(event)}>
              <label><span>HİZMET</span><select name="serviceId" required defaultValue=""><option value="" disabled>Hizmet seçin</option>{services.map((service) => <option key={service.id} value={service.id}>{service.name}</option>)}</select></label>
              <label><span>İSTEDİĞİNİZ EN ERKEN ZAMAN</span><input name="preferredStart" type="datetime-local" required /></label>
              <label><span>İSTEDİĞİNİZ EN GEÇ ZAMAN</span><input name="preferredEnd" type="datetime-local" required /></label>
              <button className="button" disabled={working === "waitlist"}>Bekleme listesine katıl</button>
            </form>
          </section>
        </>
      )}
    </main>
  );
}
