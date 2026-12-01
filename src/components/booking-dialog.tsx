"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Clock3, LoaderCircle, X } from "lucide-react";

export type BookingService = {
  id: string;
  name: string;
  description: string;
  price_cents: number;
  duration_minutes: number;
};

export type BookingEmployee = {
  id: string;
  full_name: string;
  specialties: string[];
  photo_url?: string | null;
};

type Slot = { employeeId: string; employeeName: string; startsAt: string };
type Props = {
  services: BookingService[];
  employees: BookingEmployee[];
  text?: string;
  compact?: boolean;
  selectedServiceId?: string;
  selectedEmployeeId?: string;
};

function localDateValue(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatMoney(priceCents: number) {
  return new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 }).format(priceCents / 100);
}

function formatSlot(date: string) {
  return new Intl.DateTimeFormat("tr-TR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Istanbul",
  }).format(new Date(date));
}

export default function BookingDialog({
  services,
  employees,
  text = "Randevu al",
  compact = false,
  selectedServiceId,
  selectedEmployeeId,
}: Props) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(1);
  const [serviceId, setServiceId] = useState(selectedServiceId ?? "");
  const [employeeId, setEmployeeId] = useState(selectedEmployeeId ?? "");
  const [dateBounds, setDateBounds] = useState({ min: "", max: "" });
  const [date, setDate] = useState("");
  const [slots, setSlots] = useState<Slot[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<Slot | null>(null);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  const [privacyConsent, setPrivacyConsent] = useState(false);
  const [whatsappConsent, setWhatsappConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [bookingNumber, setBookingNumber] = useState("");

  const service = useMemo(() => services.find((item) => item.id === serviceId), [serviceId, services]);

  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", closeOnEscape);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", closeOnEscape);
      document.body.style.overflow = "";
    };
  }, [open]);

  useEffect(() => {
    if (!open || !serviceId || !date || step !== 2) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ serviceId, date });
    if (employeeId) params.set("employeeId", employeeId);
    fetch(`/api/availability?${params}`, { signal: controller.signal })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "Müsait saatler yüklenemedi.");
        setSlots(data.slots);
      })
      .catch((cause: unknown) => {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setSlots([]);
        setError(cause instanceof Error ? cause.message : "Müsait saatler yüklenemedi.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingSlots(false);
      });
    return () => controller.abort();
  }, [date, employeeId, open, serviceId, step]);

  function startBooking() {
    const todayParts = new Intl.DateTimeFormat("en-US", {
      timeZone: "Europe/Istanbul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const datePart = (type: Intl.DateTimeFormatPartTypes) => todayParts.find((part) => part.type === type)?.value ?? "";
    const today = `${datePart("year")}-${datePart("month")}-${datePart("day")}`;
    const max = new Date(`${today}T00:00:00.000Z`);
    max.setUTCDate(max.getUTCDate() + 60);
    setDateBounds({ min: today, max: max.toISOString().slice(0, 10) });
    setStep(1);
    setServiceId(selectedServiceId ?? "");
    setEmployeeId(selectedEmployeeId ?? "");
    setDate("");
    setLoadingSlots(false);
    setSlots([]);
    setSelectedSlot(null);
    setFirstName("");
    setLastName("");
    setPhone("");
    setNote("");
    setPrivacyConsent(false);
    setError("");
    setBookingNumber("");
    setWhatsappConsent(false);
    setOpen(true);
  }

  async function submitAppointment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedSlot || !service) return;
    setSubmitting(true);
    setError("");
    try {
      const response = await fetch("/api/appointments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          serviceId: service.id,
          employeeId: selectedSlot.employeeId,
          startsAt: selectedSlot.startsAt,
          firstName,
          lastName,
          phone,
          note,
          privacyConsent,
          whatsappConsent,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Randevu oluşturulamadı.");
      setBookingNumber(data.appointment.bookingNumber);
      setStep(4);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Randevu oluşturulamadı. Lütfen tekrar deneyin.");
    } finally {
      setSubmitting(false);
    }
  }

  const buttonClass = compact ? "button button-small" : selectedServiceId || selectedEmployeeId ? "text-link service-book" : "button";

  return (
    <>
      <button className={buttonClass} type="button" onClick={startBooking}>
        {text}{compact ? <ArrowRight size={15} /> : null}
      </button>
      {open && (
        <div className="booking-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setOpen(false);
        }}>
          <section className="booking-modal" role="dialog" aria-modal="true" aria-labelledby="booking-title">
            <div className="booking-modal-head">
              <a className="brand booking-brand" href="#top" onClick={() => setOpen(false)}>
                <span className="brand-mark brand-logo-image" style={{ backgroundImage: 'url("/hair-lounge-logo.jpg")', backgroundSize: "cover", backgroundPosition: "center", border: 0 }} />
                <span className="brand-copy"><strong>RANDEVU</strong><small>SAÇINA İYİ BAK</small></span>
              </a>
              <button className="icon-button" type="button" aria-label="Randevu penceresini kapat" autoFocus onClick={() => setOpen(false)}><X size={20} /></button>
            </div>

            {step < 4 && (
              <div className="booking-progress" aria-label={`Randevu adımı ${step}, toplam 3`}>
                {[1, 2, 3].map((number) => (
                  <span key={number} className={step >= number ? "progress-active" : ""}>{String(number).padStart(2, "0")}</span>
                ))}
                <i style={{ width: `${((step - 1) / 2) * 100}%` }} />
              </div>
            )}

            {step === 1 && (
              <div className="booking-step">
                <p className="eyebrow dark-eyebrow">01 — HİZMETİNİ SEÇ</p>
                <h2 id="booking-title">Sana ne <em>lazım?</em></h2>
                <p className="step-help">İhtiyacına uygun hizmeti belirle.</p>
                {services.length ? (
                  <div className="booking-options">
                    {services.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        aria-pressed={serviceId === item.id}
                        className={`booking-option ${serviceId === item.id ? "option-selected" : ""}`}
                        onClick={() => setServiceId(item.id)}
                      >
                        <span className="option-check">{serviceId === item.id ? <Check size={14} /> : null}</span>
                        <span className="option-main"><strong>{item.name}</strong><small>{item.duration_minutes} dk <span>·</span> {item.description}</small></span>
                        <strong>{formatMoney(item.price_cents)}</strong>
                      </button>
                    ))}
                    <button className="button booking-next" type="button" disabled={!serviceId} onClick={() => {
                      setLoadingSlots(true);
                      setStep(2);
                      setDate(dateBounds.min || localDateValue(new Date()));
                    }}>Devam et <ArrowRight size={15} /></button>
                  </div>
                ) : (
                  <div className="booking-empty">
                    <p>Randevu alabilmek için salonun hizmet ve fiyat listesini sisteme eklemesi gerekiyor.</p>
                    <a href="#iletisim" onClick={() => setOpen(false)}>İletişim bilgilerine git <ArrowRight size={15} /></a>
                  </div>
                )}
              </div>
            )}

            {step === 2 && (
              <div className="booking-step">
                <p className="eyebrow dark-eyebrow">02 — UYGUN ZAMANI BUL</p>
                <h2 id="booking-title">Takvimini <em>seç.</em></h2>
                <div className="booking-fields booking-fields-row">
                  <label>
                    <span>BERBER</span>
                    <select value={employeeId} onChange={(event) => {
                      setEmployeeId(event.target.value);
                      setLoadingSlots(true);
                      setSelectedSlot(null);
                      setError("");
                    }}>
                      <option value="">Fark etmez — ilk uygun usta</option>
                      {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.full_name}</option>)}
                    </select>
                  </label>
                  <label>
                    <span>TARİH</span>
                    <input type="date" min={dateBounds.min} max={dateBounds.max} value={date} onChange={(event) => {
                      setDate(event.target.value);
                      setLoadingSlots(Boolean(event.target.value));
                      setSelectedSlot(null);
                      setError("");
                    }} required />
                  </label>
                </div>
                <div className="slot-heading"><span>MÜSAİT SAATLER</span><span>{date ? new Date(`${date}T12:00:00`).toLocaleDateString("tr-TR", { day: "numeric", month: "long" }) : ""}</span></div>
                {loadingSlots ? (
                  <div className="slots-message"><LoaderCircle className="spin" size={18} /> Müsaitlik kontrol ediliyor…</div>
                ) : error ? (
                  <div className="form-error" role="alert">{error}</div>
                ) : slots.length ? (
                  <div className="slot-grid">
                    {slots.map((slot) => (
                      <button
                        type="button"
                        key={`${slot.employeeId}-${slot.startsAt}`}
                        aria-pressed={selectedSlot?.startsAt === slot.startsAt && selectedSlot.employeeId === slot.employeeId}
                        className={`slot-button ${selectedSlot?.startsAt === slot.startsAt && selectedSlot.employeeId === slot.employeeId ? "slot-selected" : ""}`}
                        onClick={() => { setSelectedSlot(slot); setError(""); }}
                      >
                        {new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" }).format(new Date(slot.startsAt))}
                        {employeeId ? null : <small>{slot.employeeName}</small>}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="slots-message">{date ? "Bu tarihte uygun saat bulunamadı. Başka bir gün deneyebilirsin." : "Önce randevu tarihini seç."}</div>
                )}
                <div className="booking-footer-actions">
                  <button className="back-button" type="button" onClick={() => setStep(1)}><ArrowLeft size={15} /> Geri</button>
                  <button className="button" type="button" disabled={!selectedSlot} onClick={() => setStep(3)}>Devam et <ArrowRight size={15} /></button>
                </div>
              </div>
            )}

            {step === 3 && service && selectedSlot && (
              <form className="booking-step" onSubmit={submitAppointment}>
                <p className="eyebrow dark-eyebrow">03 — BİLGİLERİNİ GİR</p>
                <h2 id="booking-title">Son bir <em>adım.</em></h2>
                <div className="booking-summary">
                  <div><span>HİZMET</span><strong>{service.name}</strong></div>
                  <div><span>USTA</span><strong>{selectedSlot.employeeName}</strong></div>
                  <div><span>TARİH & SAAT</span><strong>{formatSlot(selectedSlot.startsAt)}</strong></div>
                  <div><span>SÜRE · ÜCRET</span><strong>{service.duration_minutes} dk · {formatMoney(service.price_cents)}</strong></div>
                </div>
                <div className="booking-fields booking-fields-row">
                  <label><span>AD</span><input autoComplete="given-name" required minLength={2} maxLength={80} value={firstName} onChange={(event) => setFirstName(event.target.value)} placeholder="Adın" /></label>
                  <label><span>SOYAD</span><input autoComplete="family-name" required minLength={2} maxLength={80} value={lastName} onChange={(event) => setLastName(event.target.value)} placeholder="Soyadın" /></label>
                  <label className="field-full"><span>TELEFON</span><input autoComplete="tel" inputMode="tel" required minLength={10} maxLength={24} value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+90 5xx xxx xx xx" /></label>
                  <label className="field-full"><span>NOT <small>(İSTEĞE BAĞLI)</small></span><textarea rows={2} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Berberin bilmesini istediğin bir şey var mı?" /></label>
                </div>
                <label className="consent-label">
                  <input type="checkbox" checked={privacyConsent} onChange={(event) => setPrivacyConsent(event.target.checked)} required />
                  <span><a href="/kvkk" target="_blank" rel="noreferrer">KVKK Aydınlatma Metni</a>ni okudum; randevu oluşturmak için bilgilerimin işlenmesini kabul ediyorum.</span>
                </label>
                <label className="consent-label">
                  <input type="checkbox" checked={whatsappConsent} onChange={(event) => setWhatsappConsent(event.target.checked)} />
                  <span>Randevu onayı ve hatırlatmasının WhatsApp üzerinden gönderilmesini istiyorum. (İsteğe bağlı)</span>
                </label>
                {error && <p className="form-error" role="alert">{error}</p>}
                <div className="booking-footer-actions">
                  <button className="back-button" type="button" onClick={() => setStep(2)}><ArrowLeft size={15} /> Geri</button>
                  <button className="button" type="submit" disabled={!privacyConsent || submitting}>
                    {submitting ? <><LoaderCircle className="spin" size={16} /> Kaydediliyor</> : <>Randevuyu onayla <ArrowRight size={15} /></>}
                  </button>
                </div>
              </form>
            )}

            {step === 4 && (
              <div className="booking-success">
                <span className="success-icon"><Check size={28} /></span>
                <p className="eyebrow dark-eyebrow">RANDEVU TALEBİN ALINDI</p>
                <h2 id="booking-title">Görüşmek <em>üzere.</em></h2>
                <p>Randevu talebin salonun onayını bekliyor. Referans numaranı sakla.</p>
                <div className="booking-reference"><span>RANDEVU NUMARAN</span><strong>{bookingNumber}</strong></div>
                {selectedSlot && <p className="success-date"><Clock3 size={15} /> {formatSlot(selectedSlot.startsAt)}</p>}
                <button className="button" type="button" onClick={() => setOpen(false)}>Tamam <Check size={15} /></button>
              </div>
            )}
          </section>
        </div>
      )}
    </>
  );
}
