"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Download, LoaderCircle, Save, Trash2 } from "lucide-react";

type Section = "campaigns" | "reviews" | "leaves" | "customers" | "expenses" | "notifications" | "analytics";
type RecordRow = Record<string, string | number | boolean | null>;

const sectionTitles: Record<Section, string> = {
  campaigns: "Kampanyalar",
  reviews: "Yorumlar",
  leaves: "Personel izinleri",
  customers: "Müşteri kayıtları",
  expenses: "Giderler",
  notifications: "Bildirim geçmişi",
  analytics: "Raporlar ve analiz",
};

function money(value: number) {
  return new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" }).format(value / 100);
}

function displayDate(value: string) {
  return new Intl.DateTimeFormat("tr-TR", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Europe/Istanbul",
  }).format(new Date(value));
}

export default function OperationsConsole() {
  const [section, setSection] = useState<Section>("campaigns");
  const [data, setData] = useState<RecordRow[]>([]);
  const [employees, setEmployees] = useState<RecordRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [customerEditId, setCustomerEditId] = useState("");
  const [reportFrom, setReportFrom] = useState("");
  const [reportTo, setReportTo] = useState("");

  const loadSection = useCallback(async () => {
    try {
      const params = new URLSearchParams({ section });
      if (section === "customers" && search) params.set("q", search);
      const response = await fetch(`/api/admin/operations?${params}`);
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Kayıtlar yüklenemedi.");
      const key: Record<Section, string> = {
        campaigns: "campaigns",
        reviews: "reviews",
        leaves: "leaves",
        customers: "customers",
        expenses: "expenses",
        notifications: "notifications",
        analytics: "months",
      };
      setData(result[key[section]] ?? []);
      if (section === "leaves") setEmployees(result.employees ?? []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Kayıtlar yüklenemedi.");
    } finally {
      setLoading(false);
    }
  }, [search, section]);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ section });
    if (section === "customers" && search) params.set("q", search);
    fetch(`/api/admin/operations?${params}`)
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error ?? "Kayıtlar yüklenemedi.");
        const key: Record<Section, string> = {
          campaigns: "campaigns",
          reviews: "reviews",
          leaves: "leaves",
          customers: "customers",
          expenses: "expenses",
          notifications: "notifications",
          analytics: "months",
        };
        if (active) {
          setData(result[key[section]] ?? []);
          if (section === "leaves") setEmployees(result.employees ?? []);
        }
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Kayıtlar yüklenemedi.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [search, section]);

  async function send(url: string, method: string, body: Record<string, unknown>) {
    const response = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? "İşlem tamamlanamadı.");
    return result;
  }

  async function submit(event: FormEvent<HTMLFormElement>, type: string) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const value = (name: string) => String(formData.get(name) ?? "");
    let body: Record<string, unknown>;
    if (type === "campaign") {
      body = {
        type,
        title: value("title"),
        description: value("description"),
        discountPercent: value("discountPercent") ? Number(value("discountPercent")) : null,
        startsAt: new Date(value("startsAt")).toISOString(),
        endsAt: new Date(value("endsAt")).toISOString(),
      };
    } else if (type === "leave") {
      body = {
        type,
        employeeId: value("employeeId"),
        startsAt: new Date(value("startsAt")).toISOString(),
        endsAt: new Date(value("endsAt")).toISOString(),
        reason: value("reason") || null,
      };
    } else {
      body = {
        type,
        description: value("description"),
        category: value("category"),
        amountCents: Math.round(Number(value("amount")) * 100),
        spentAt: new Date(value("spentAt")).toISOString(),
      };
    }

    setSaving(true);
    setError("");
    setNotice("");
    try {
      await send("/api/admin/operations", "POST", body);
      form.reset();
      setNotice("Kayıt eklendi.");
      await loadSection();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Kayıt eklenemedi.");
    } finally {
      setSaving(false);
    }
  }

  async function patch(body: Record<string, unknown>) {
    setError("");
    setNotice("");
    try {
      await send("/api/admin/operations", "PATCH", body);
      setNotice("Değişiklik kaydedildi.");
      await loadSection();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Değişiklik kaydedilemedi.");
    }
  }

  async function remove(type: string, id: string) {
    if (!window.confirm("Bu kayıt kalıcı olarak silinsin mi?")) return;
    setError("");
    try {
      await send("/api/admin/operations", "DELETE", { type, id });
      setNotice("Kayıt silindi.");
      await loadSection();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Kayıt silinemedi.");
    }
  }

  return (
    <main className="management-page">
      <header className="management-header">
        <Link className="back-button" href="/admin"><ArrowLeft size={15} /> Panele dön</Link>
        <p className="eyebrow dark-eyebrow">SALON YÖNETİMİ</p>
        <h1>Operasyon <em>merkezi.</em></h1>
        <p className="management-intro">Kampanyaları, müşteri ilişkilerini, ekip izinlerini ve mali kayıtları yönetin.</p>
        <Link className="back-button operations-calendar-link" href="/admin/calendar">Takvime git</Link>
      </header>
      <nav className="management-tabs operations-tabs" aria-label="Yönetim bölümleri">
        {(Object.keys(sectionTitles) as Section[]).map((item) => (
          <button key={item} type="button" className={section === item ? "selected" : ""} onClick={() => { setLoading(true); setSection(item); }}>
            {sectionTitles[item]}
          </button>
        ))}
      </nav>
      {error && <p className="management-message message-error" role="alert">{error}</p>}
      {notice && <p className="management-message message-success" role="status">{notice}</p>}
      <section className="operations-content" aria-live="polite">
        {loading ? <p className="management-message"><LoaderCircle className="spin" size={15} /> Yükleniyor…</p> : null}
        {section === "campaigns" && (
          <div className="management-grid">
            <form className="management-form" onSubmit={(event) => void submit(event, "campaign")}>
              <h2>Yeni kampanya</h2>
              <label><span>BAŞLIK</span><input name="title" required minLength={2} maxLength={120} /></label>
              <label><span>AÇIKLAMA</span><textarea name="description" rows={3} maxLength={1000} /></label>
              <label><span>İNDİRİM YÜZDESİ (İSTEĞE BAĞLI)</span><input name="discountPercent" type="number" min="1" max="100" /></label>
              <label><span>BAŞLANGIÇ</span><input name="startsAt" type="datetime-local" required /></label>
              <label><span>BİTİŞ</span><input name="endsAt" type="datetime-local" required /></label>
              <button className="button" disabled={saving}><Save size={15} /> Kampanyayı kaydet</button>
            </form>
            <div className="management-list"><h2>Kampanyalar <span>{data.length}</span></h2>
              {data.map((item) => (
                <article className="management-list-item" key={String(item.id)}>
                  <div><h3>{String(item.title)}</h3><p>{displayDate(String(item.starts_at))} – {displayDate(String(item.ends_at))} · {item.discount_percent ? `%${item.discount_percent} indirim` : "İndirim belirtilmedi"}</p><small>{String(item.description)}</small></div>
                  <div className="management-item-actions">
                    <button type="button" onClick={() => void patch({ type: "campaign", id: item.id, isActive: !item.is_active })}>{item.is_active ? "Yayından kaldır" : "Yayımla"}</button>
                    <button type="button" aria-label="Kampanyayı sil" onClick={() => void remove("campaign", String(item.id))}><Trash2 size={14} /></button>
                  </div>
                </article>
              ))}
              {!data.length && !loading && <p className="empty-note">Henüz kampanya yok.</p>}
            </div>
          </div>
        )}
        {section === "reviews" && (
          <div className="management-list operations-list"><h2>Müşteri yorumları <span>{data.length}</span></h2>
            {data.map((item) => (
              <article className="management-list-item" key={String(item.id)}>
                <div><h3>{String(item.customer_name)} · {item.rating}/5</h3><p>{String(item.service_name)} · {String(item.employee_name)} · {displayDate(String(item.created_at))}</p><small>{String(item.comment || "Yorum metni yok.")}</small></div>
                <div className="management-item-actions">
                  <button type="button" onClick={() => void patch({ type: "review", id: item.id, isPublished: !item.is_published })}>{item.is_published ? "Yayından kaldır" : "Yayımla"}</button>
                  <button type="button" aria-label="Yorumu sil" onClick={() => void remove("review", String(item.id))}><Trash2 size={14} /></button>
                </div>
              </article>
            ))}
            {!data.length && !loading && <p className="empty-note">Henüz doğrulanmış yorum yok. Tamamlanmış randevular müşteriye yorum daveti açar.</p>}
          </div>
        )}
        {section === "leaves" && (
          <div className="management-grid">
            <form className="management-form" onSubmit={(event) => void submit(event, "leave")}>
              <h2>Personel izni ekle</h2>
              <label><span>PERSONEL</span><select name="employeeId" required defaultValue=""><option value="" disabled>Personel seçin</option>{employees.map((employee) => <option key={String(employee.id)} value={String(employee.id)}>{String(employee.full_name)}</option>)}</select></label>
              <label><span>BAŞLANGIÇ</span><input name="startsAt" type="datetime-local" required /></label>
              <label><span>BİTİŞ</span><input name="endsAt" type="datetime-local" required /></label>
              <label><span>AÇIKLAMA</span><input name="reason" maxLength={300} /></label>
              <button className="button" disabled={saving}><Save size={15} /> İzni kaydet</button>
            </form>
            <div className="management-list"><h2>İzin kayıtları <span>{data.length}</span></h2>
              {data.map((item) => <article className="management-list-item" key={String(item.id)}><div><h3>{String(item.employee_name)}</h3><p>{displayDate(String(item.starts_at))} – {displayDate(String(item.ends_at))}</p><small>{String(item.reason || "Açıklama girilmedi")}</small></div><button type="button" aria-label="İzni sil" onClick={() => void remove("leave", String(item.id))}><Trash2 size={14} /></button></article>)}
              {!data.length && !loading && <p className="empty-note">İzin kaydı yok.</p>}
            </div>
          </div>
        )}
        {section === "customers" && (
          <div className="management-list operations-list">
            <div className="operations-list-heading"><h2>Müşteri kayıtları <span>{data.length}</span></h2><input aria-label="Müşteri ara" placeholder="Ad, telefon veya e-posta ara" value={search} onChange={(event) => { setLoading(true); setSearch(event.target.value); }} /></div>
            {data.map((item) => (
              <form className="customer-operation-card" key={String(item.id)} onSubmit={(event) => {
                event.preventDefault();
                const formData = new FormData(event.currentTarget);
                void patch({ type: "customer", id: item.id, email: String(formData.get("email") || "") || null, privateNotes: String(formData.get("privateNotes") || "") });
                setCustomerEditId("");
              }}>
                <div className="customer-operation-summary"><div><h3>{String(item.first_name)} {String(item.last_name)}</h3><p>{String(item.phone)} · {String(item.appointment_count)} randevu</p><small>Son ziyaret: {item.last_appointment ? displayDate(String(item.last_appointment)) : "Yok"}</small></div><button type="button" onClick={() => setCustomerEditId(customerEditId === item.id ? "" : String(item.id))}>{customerEditId === item.id ? "Kapat" : "Düzenle"}</button></div>
                {customerEditId === item.id && <div className="customer-operation-fields"><label><span>E-POSTA</span><input name="email" type="email" maxLength={254} defaultValue={String(item.email ?? "")} /></label><label><span>ÖZEL NOTLAR (SADECE YÖNETİCİ)</span><textarea name="privateNotes" maxLength={2000} defaultValue={String(item.private_notes ?? "")} /></label><button className="button" type="submit"><Save size={15} /> Müşteri kaydını güncelle</button></div>}
              </form>
            ))}
            {!data.length && !loading && <p className="empty-note">Müşteri bulunamadı.</p>}
          </div>
        )}
        {section === "expenses" && (
          <div className="management-grid">
            <form className="management-form" onSubmit={(event) => void submit(event, "expense")}>
              <h2>Gider ekle</h2>
              <label><span>AÇIKLAMA</span><input name="description" required minLength={2} maxLength={200} /></label>
              <label><span>KATEGORİ</span><input name="category" required minLength={2} maxLength={80} /></label>
              <label><span>TUTAR (₺)</span><input name="amount" type="number" min="0.01" step="0.01" required /></label>
              <label><span>HARCAMA ZAMANI</span><input name="spentAt" type="datetime-local" required /></label>
              <button className="button" disabled={saving}><Save size={15} /> Gideri kaydet</button>
            </form>
            <div className="management-list"><h2>Son giderler <span>{data.length}</span></h2>
              {data.map((item) => <article className="management-list-item" key={String(item.id)}><div><h3>{String(item.description)}</h3><p>{String(item.category)} · {displayDate(String(item.spent_at))}</p></div><div className="management-item-actions"><strong>{money(Number(item.amount_cents))}</strong><button type="button" aria-label="Gideri sil" onClick={() => void remove("expense", String(item.id))}><Trash2 size={14} /></button></div></article>)}
              {!data.length && !loading && <p className="empty-note">Gider kaydı yok.</p>}
            </div>
          </div>
        )}
        {section === "notifications" && (
          <div className="management-list operations-list"><h2>WhatsApp bildirimleri <span>{data.length}</span></h2>
            {data.map((item) => (
              <article className="management-list-item" key={String(item.id)}>
                <div>
                  <h3>{String(item.message)}</h3>
                  <p>{String(item.status)} · {String(item.notification_type ?? "Bilinmeyen tür")} · {String(item.recipient_phone ?? "Telefon yok")}</p>
                  {item.last_error && <small role="alert">{String(item.last_error)}</small>}
                  <small>{item.sent_at ? `Gönderildi: ${displayDate(String(item.sent_at))}` : `Planlandı: ${displayDate(String(item.scheduled_at))} · Deneme: ${item.attempts}`}</small>
                </div>
                {item.status === "failed" && <button type="button" onClick={() => void patch({ type: "notification", id: item.id })}>Yeniden dene</button>}
              </article>
            ))}
            {!data.length && !loading && <p className="empty-note">Bildirim kaydı yok.</p>}
          </div>
        )}
        {section === "analytics" && (
          <div className="management-list operations-list">
            <div className="operations-list-heading"><h2>Aylık performans <span>son 12 ay</span></h2><a className="back-button" aria-disabled={!reportFrom || !reportTo} href={reportFrom && reportTo ? `/api/admin/reports?from=${reportFrom}&to=${reportTo}` : undefined}><Download size={14} /> CSV indir</a></div>
            <div className="report-date-fields"><label><span>BAŞLANGIÇ</span><input type="date" required value={reportFrom} onChange={(event) => setReportFrom(event.target.value)} /></label><label><span>BİTİŞ</span><input type="date" required value={reportTo} onChange={(event) => setReportTo(event.target.value)} /></label></div>
            {data.map((item) => <article className="management-list-item" key={String(item.month)}><div><h3>{new Intl.DateTimeFormat("tr-TR", { month: "long", year: "numeric", timeZone: "Europe/Istanbul" }).format(new Date(`${item.month}T12:00:00Z`))}</h3><p>{item.completed_count} tamamlandı / {item.appointment_count} randevu</p></div><div><strong>{money(Number(item.revenue_cents))}</strong><small> Gelir · Gider {money(Number(item.expenses_cents))}</small></div></article>)}
            {!data.length && !loading && <p className="empty-note">Henüz raporlanabilir veri yok.</p>}
          </div>
        )}
      </section>
    </main>
  );
}
