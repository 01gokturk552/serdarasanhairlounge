"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Check, LoaderCircle, Plus, Save, UserPlus } from "lucide-react";

export type ManagedService = {
  id: string;
  name: string;
  description: string;
  price_cents: number;
  duration_minutes: number;
  image_url: string | null;
  is_active: boolean;
};

export type ManagedEmployee = {
  id: string;
  full_name: string;
  specialties: string[];
  photo_url: string | null;
  is_active: boolean;
  phone: string | null;
  email: string | null;
};

export type ManagedHours = {
  weekday: number;
  is_closed: boolean;
  open_time: string | null;
  close_time: string | null;
  break_start: string | null;
  break_end: string | null;
};

export type ManagedBusiness = {
  name: string;
  logo_url: string | null;
  phone: string | null;
  address: string | null;
  maps_url: string | null;
  instagram_url: string | null;
  whatsapp_phone: string | null;
  cancellation_policy: string;
};

type Props = {
  services: ManagedService[];
  employees: ManagedEmployee[];
  hours: ManagedHours[];
  business: ManagedBusiness;
};

const days = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];

function priceText(cents: number) {
  return new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 }).format(cents / 100);
}

export default function ManagementConsole({ services: initialServices, employees: initialEmployees, hours: initialHours, business }: Props) {
  const router = useRouter();
  const [tab, setTab] = useState<"services" | "team" | "hours" | "business">("business");
  const [services, setServices] = useState(initialServices);
  const [employees, setEmployees] = useState(initialEmployees);
  const [hours, setHours] = useState(initialHours);
  const [editingService, setEditingService] = useState<ManagedService | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function sendJson(url: string, method: string, body: unknown) {
    const response = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error ?? "İşlem tamamlanamadı.");
    return data;
  }

  async function saveService(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const body = {
        name: String(formData.get("name")),
        description: String(formData.get("description")),
        priceCents: Math.round(Number(formData.get("price")) * 100),
        durationMinutes: Number(formData.get("duration")),
        imageUrl: String(formData.get("imageUrl") ?? "").trim() || null,
      };
      if (editingService) {
        const data = await sendJson("/api/admin/services", "PUT", { ...body, serviceId: editingService.id, isActive: editingService.is_active });
        setServices((current) => current.map((item) => item.id === editingService.id ? data.service : item));
        setEditingService(null);
      } else {
        const data = await sendJson("/api/admin/services", "POST", body);
        setServices((current) => [...current, data.service].sort((a, b) => a.name.localeCompare(b.name, "tr")));
        form.reset();
      }
      setNotice("Hizmet kaydedildi.");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Hizmet kaydedilemedi.");
    } finally {
      setSaving(false);
    }
  }

  async function toggleService(service: ManagedService) {
    setSaving(true);
    setError("");
    try {
      if (service.is_active) {
        await sendJson("/api/admin/services", "DELETE", { serviceId: service.id });
        setServices((current) => current.map((item) => item.id === service.id ? { ...item, is_active: false } : item));
      } else {
        const data = await sendJson("/api/admin/services", "PUT", {
          serviceId: service.id,
          name: service.name,
          description: service.description,
          priceCents: service.price_cents,
          durationMinutes: service.duration_minutes,
          imageUrl: service.image_url,
          isActive: true,
        });
        setServices((current) => current.map((item) => item.id === service.id ? data.service : item));
      }
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Hizmet durumu değiştirilemedi.");
    } finally {
      setSaving(false);
    }
  }

  async function addEmployee(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const weekdays = formData.getAll("weekdays").map(Number);
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const data = await sendJson("/api/admin/team", "POST", {
        fullName: String(formData.get("fullName")),
        phone: String(formData.get("phone")),
        specialties: String(formData.get("specialties")).split(",").map((item) => item.trim()).filter(Boolean),
        photoUrl: String(formData.get("photoUrl") ?? "").trim() || null,
        email: String(formData.get("email")),
        password: String(formData.get("password")),
        schedules: weekdays.map((weekday) => ({
          weekday,
          startTime: String(formData.get("startTime")),
          endTime: String(formData.get("endTime")),
          breakStart: String(formData.get("breakStart") ?? "").trim() || null,
          breakEnd: String(formData.get("breakEnd") ?? "").trim() || null,
        })),
      });
      setEmployees((current) => [...current, {
        ...data.employee,
        specialties: String(formData.get("specialties")).split(",").map((item) => item.trim()).filter(Boolean),
        photo_url: String(formData.get("photoUrl") ?? "").trim() || null,
        is_active: true,
        phone: data.employee.phone,
        email: String(formData.get("email")),
      }].sort((a, b) => a.full_name.localeCompare(b.full_name, "tr")));
      form.reset();
      setNotice("Personel ve giriş hesabı oluşturuldu.");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Personel eklenemedi.");
    } finally {
      setSaving(false);
    }
  }

  async function toggleEmployee(employee: ManagedEmployee) {
    setSaving(true);
    setError("");
    try {
      await sendJson("/api/admin/team", "PATCH", { employeeId: employee.id, isActive: !employee.is_active });
      setEmployees((current) => current.map((item) => item.id === employee.id ? { ...item, is_active: !item.is_active } : item));
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Personel durumu değiştirilemedi.");
    } finally {
      setSaving(false);
    }
  }

  async function saveEmployeePhone(event: FormEvent<HTMLFormElement>, employee: ManagedEmployee) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const data = await sendJson("/api/admin/team", "PATCH", {
        employeeId: employee.id,
        phone: String(formData.get("phone") ?? ""),
      });
      setEmployees((current) => current.map((item) => item.id === employee.id
        ? { ...item, phone: data.employee.phone }
        : item));
      setNotice(`${employee.full_name} WhatsApp numarası kaydedildi.`);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "WhatsApp numarası kaydedilemedi.");
    } finally {
      setSaving(false);
    }
  }

  function updateHours(weekday: number, patch: Partial<ManagedHours>) {
    setHours((current) => current.map((day) => day.weekday === weekday ? { ...day, ...patch } : day));
  }

  async function saveHours(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await sendJson("/api/admin/business-hours", "PUT", {
        hours: hours.map((day) => ({
          weekday: day.weekday,
          isClosed: day.is_closed,
          openTime: day.open_time,
          closeTime: day.close_time,
          breakStart: day.break_start,
          breakEnd: day.break_end,
        })),
      });
      setNotice("Haftalık çalışma saatleri kaydedildi.");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Çalışma saatleri kaydedilemedi.");
    } finally {
      setSaving(false);
    }
  }

  async function saveBusiness(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await sendJson("/api/admin/business-settings", "PUT", {
        name: String(formData.get("name")),
        logoUrl: String(formData.get("logoUrl") ?? "").trim() || null,
        phone: String(formData.get("phone") ?? "").trim() || null,
        address: String(formData.get("address") ?? "").trim() || null,
        mapsUrl: String(formData.get("mapsUrl") ?? "").trim() || null,
        instagramUrl: String(formData.get("instagramUrl") ?? "").trim() || null,
        whatsappPhone: String(formData.get("whatsappPhone") ?? "").trim() || null,
        cancellationPolicy: String(formData.get("cancellationPolicy") ?? ""),
      });
      setNotice("İşletme bilgileri kaydedildi.");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "İşletme bilgileri kaydedilemedi.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="management-page">
      <header className="management-header">
        <Link className="back-button" href="/admin"><ArrowLeft size={15} /> Panele dön</Link>
        <p className="eyebrow dark-eyebrow">SALON AYARLARI</p>
        <h1>İşletmeni <em>yönet.</em></h1>
        <p className="management-intro">Buradaki değişiklikler randevu ekranına ve web sitesine yansır.</p>
      </header>
      <div className="management-tabs" role="tablist" aria-label="Yönetim modülleri">
        <button type="button" className={tab === "business" ? "selected" : ""} onClick={() => setTab("business")}>İşletme bilgileri</button>
        <button type="button" className={tab === "services" ? "selected" : ""} onClick={() => setTab("services")}>Hizmetler</button>
        <button type="button" className={tab === "team" ? "selected" : ""} onClick={() => setTab("team")}>Personel</button>
        <button type="button" className={tab === "hours" ? "selected" : ""} onClick={() => setTab("hours")}>Çalışma saatleri</button>
      </div>
      {error && <p className="management-message message-error" role="alert">{error}</p>}
      {notice && <p className="management-message message-success" role="status"><Check size={15} /> {notice}</p>}

      {tab === "business" && (
        <form className="business-settings-form" onSubmit={saveBusiness}>
          <div className="hours-management-intro">
            <h2>İşletme profili</h2>
            <p>Bu bilgiler web sitesindeki iletişim alanında ve marka görünümünde kullanılır.</p>
          </div>
          <div className="business-fields-grid">
            <label><span>İŞLETME ADI</span><input name="name" required minLength={2} maxLength={120} defaultValue={business.name} /></label>
            <label><span>TELEFON</span><input name="phone" type="tel" maxLength={32} defaultValue={business.phone ?? ""} /></label>
            <label className="business-field-wide"><span>ADRES</span><input name="address" maxLength={500} defaultValue={business.address ?? ""} /></label>
            <label><span>GOOGLE MAPS BAĞLANTISI</span><input name="mapsUrl" type="url" maxLength={2048} defaultValue={business.maps_url ?? ""} /></label>
            <label><span>INSTAGRAM PROFİLİ</span><input name="instagramUrl" type="url" maxLength={2048} defaultValue={business.instagram_url ?? ""} /></label>
            <label><span>WHATSAPP NUMARASI</span><input name="whatsappPhone" type="tel" maxLength={32} defaultValue={business.whatsapp_phone ?? ""} /></label>
            <label><span>LOGO GÖRSEL URL</span><input name="logoUrl" type="url" maxLength={2048} defaultValue={business.logo_url ?? ""} /></label>
            <label className="business-field-wide"><span>İPTAL POLİTİKASI</span><textarea name="cancellationPolicy" rows={3} maxLength={2000} defaultValue={business.cancellation_policy} /></label>
          </div>
          <button className="button" type="submit" disabled={saving}>{saving ? <LoaderCircle className="spin" size={15} /> : <Save size={15} />} İşletme bilgilerini kaydet</button>
        </form>
      )}

      {tab === "services" && (
        <section className="management-grid">
          <form key={editingService?.id ?? "new-service"} className="management-form" onSubmit={saveService}>
            <h2>{editingService ? "Hizmeti düzenle" : "Yeni hizmet ekle"}</h2>
            <label><span>HİZMET ADI</span><input name="name" required minLength={2} maxLength={100} defaultValue={editingService?.name ?? ""} /></label>
            <label><span>AÇIKLAMA</span><textarea name="description" rows={3} maxLength={500} defaultValue={editingService?.description ?? ""} /></label>
            <div className="management-fields-row">
              <label><span>FİYAT (₺)</span><input name="price" type="number" min="0" max="1000000" step="1" required defaultValue={editingService ? editingService.price_cents / 100 : ""} /></label>
              <label><span>SÜRE (DAKİKA)</span><input name="duration" type="number" min="5" max="480" step="5" required defaultValue={editingService?.duration_minutes ?? 30} /></label>
            </div>
            <label><span>GÖRSEL URL <small>(İSTEĞE BAĞLI)</small></span><input name="imageUrl" type="url" maxLength={2048} defaultValue={editingService?.image_url ?? ""} /></label>
            <div className="management-form-actions">
              {editingService && <button className="back-button" type="button" onClick={() => setEditingService(null)}>Vazgeç</button>}
              <button className="button" type="submit" disabled={saving}>{saving ? <LoaderCircle className="spin" size={15} /> : <Save size={15} />}{editingService ? "Değişiklikleri kaydet" : "Hizmeti ekle"}</button>
            </div>
          </form>
          <div className="management-list">
            <h2>Kayıtlı hizmetler <span>{services.length}</span></h2>
            {services.length ? services.map((service) => (
              <article className={`management-list-item ${!service.is_active ? "inactive-item" : ""}`} key={service.id}>
                <div><h3>{service.name}</h3><p>{service.duration_minutes} dk · {priceText(service.price_cents)} {!service.is_active && <span>· Pasif</span>}</p></div>
                <div className="management-item-actions">
                  <button type="button" onClick={() => setEditingService(service)}>Düzenle</button>
                  <button type="button" disabled={saving} onClick={() => toggleService(service)}>{service.is_active ? "Pasifleştir" : "Etkinleştir"}</button>
                </div>
              </article>
            )) : <p className="management-empty">Henüz hizmet eklenmedi.</p>}
          </div>
        </section>
      )}

      {tab === "team" && (
        <section className="management-grid">
          <form className="management-form" onSubmit={addEmployee}>
            <h2><UserPlus size={18} /> Personel ve giriş hesabı ekle</h2>
            <label><span>AD SOYAD</span><input name="fullName" required minLength={2} maxLength={120} /></label>
            <label><span>WHATSAPP NUMARASI</span><input name="phone" type="tel" required minLength={10} maxLength={24} placeholder="+90 5XX XXX XX XX" /></label>
            <label><span>UZMANLIK ALANLARI <small>(VİRGÜLLE AYIR)</small></span><input name="specialties" placeholder="Saç kesimi, sakal tasarımı" /></label>
            <label><span>FOTOĞRAF URL <small>(İSTEĞE BAĞLI)</small></span><input name="photoUrl" type="url" maxLength={2048} /></label>
            <label><span>GİRİŞ E-POSTASI</span><input name="email" type="email" autoComplete="off" required maxLength={254} /></label>
            <label><span>GEÇİCİ ŞİFRE <small>(EN AZ 12 KARAKTER)</small></span><input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={200} required /></label>
            <fieldset className="weekday-choices"><legend>ÇALIŞMA GÜNLERİ</legend>
              {days.map((day, weekday) => <label key={day}><input name="weekdays" type="checkbox" value={weekday} defaultChecked={weekday >= 1 && weekday <= 6} /><span>{day.slice(0, 3)}</span></label>)}
            </fieldset>
            <div className="management-fields-row">
              <label><span>BAŞLANGIÇ</span><input name="startTime" type="time" required defaultValue="09:00" /></label>
              <label><span>BİTİŞ</span><input name="endTime" type="time" required defaultValue="18:00" /></label>
            </div>
            <div className="management-fields-row">
              <label><span>MOLA BAŞLANGIÇ</span><input name="breakStart" type="time" defaultValue="13:00" /></label>
              <label><span>MOLA BİTİŞ</span><input name="breakEnd" type="time" defaultValue="14:00" /></label>
            </div>
            <button className="button" type="submit" disabled={saving}>{saving ? <LoaderCircle className="spin" size={15} /> : <Plus size={15} />} Personeli ekle</button>
          </form>
          <div className="management-list">
            <h2>Personel listesi <span>{employees.length}</span></h2>
            {employees.length ? employees.map((employee) => (
              <article className={`management-list-item ${!employee.is_active ? "inactive-item" : ""}`} key={employee.id}>
                <div>
                  <h3>{employee.full_name}</h3>
                  <p>{employee.specialties.join(" · ") || "Uzmanlık eklenmedi"} · {employee.email ?? "Giriş hesabı yok"}</p>
                  {!employee.phone && <p><span>Randevu bildirimi için WhatsApp numarası gerekli.</span></p>}
                </div>
                <div className="employee-management-actions">
                  <form className="employee-phone-form" key={`${employee.id}-${employee.phone ?? ""}`} onSubmit={(event) => void saveEmployeePhone(event, employee)}>
                    <input aria-label={`${employee.full_name} WhatsApp numarası`} name="phone" type="tel" defaultValue={employee.phone ?? ""} placeholder="WhatsApp numarası" maxLength={24} />
                    <button type="submit" disabled={saving}>Numarayı kaydet</button>
                  </form>
                  <button className="management-toggle" type="button" disabled={saving} onClick={() => toggleEmployee(employee)}>{employee.is_active ? "Erişimi kapat" : "Erişimi aç"}</button>
                </div>
              </article>
            )) : <p className="management-empty">Henüz personel eklenmedi.</p>}
          </div>
        </section>
      )}

      {tab === "hours" && (
        <form className="hours-management" onSubmit={saveHours}>
          <div className="hours-management-intro"><h2>Salon çalışma saatleri</h2><p>Açık günler ve molalar randevu uygunluğuna uygulanır. Personel vardiyası ayrıca personel kaydında belirlenir.</p></div>
          <div className="hours-editor">
            {hours.map((day) => (
              <div className={`hours-row ${day.is_closed ? "hours-closed" : ""}`} key={day.weekday}>
                <label className="closed-toggle"><input type="checkbox" checked={day.is_closed} onChange={(event) => updateHours(day.weekday, { is_closed: event.target.checked })} /><strong>{days[day.weekday]}</strong></label>
                <span className="hours-label">AÇILIŞ</span>
                <input aria-label={`${days[day.weekday]} açılış saati`} type="time" disabled={day.is_closed} value={day.open_time ?? ""} onChange={(event) => updateHours(day.weekday, { open_time: event.target.value || null })} />
                <span className="hours-separator">—</span>
                <input aria-label={`${days[day.weekday]} kapanış saati`} type="time" disabled={day.is_closed} value={day.close_time ?? ""} onChange={(event) => updateHours(day.weekday, { close_time: event.target.value || null })} />
                <span className="hours-label">MOLA</span>
                <input aria-label={`${days[day.weekday]} mola başlangıcı`} type="time" disabled={day.is_closed} value={day.break_start ?? ""} onChange={(event) => updateHours(day.weekday, { break_start: event.target.value || null })} />
                <span className="hours-separator">—</span>
                <input aria-label={`${days[day.weekday]} mola bitişi`} type="time" disabled={day.is_closed} value={day.break_end ?? ""} onChange={(event) => updateHours(day.weekday, { break_end: event.target.value || null })} />
                <span className="hours-label hours-status">{day.is_closed ? "KAPALI" : "AÇIK"}</span>
              </div>
            ))}
          </div>
          <button className="button" type="submit" disabled={saving}>{saving ? <LoaderCircle className="spin" size={15} /> : <Save size={15} />} Saatleri kaydet</button>
        </form>
      )}
    </main>
  );
}
