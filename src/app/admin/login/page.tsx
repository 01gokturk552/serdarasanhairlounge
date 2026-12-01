"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight, LoaderCircle } from "lucide-react";

export default function AdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      const response = await fetch("/api/admin/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Giriş yapılamadı.");
      router.replace("/admin");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Giriş yapılamadı.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="admin-login-page">
      <Link className="brand" href="/">
        <span className="brand-mark brand-logo-image" style={{ backgroundImage: 'url("/hair-lounge-logo.jpg")', backgroundSize: "cover", backgroundPosition: "center", border: 0 }} />
        <span className="brand-copy"><strong>SERDAR ASAN</strong><small>YÖNETİM PANELİ</small></span>
      </Link>
      <form className="admin-login-card" onSubmit={submit}>
        <p className="eyebrow dark-eyebrow">GÜVENLİ PERSONEL ERİŞİMİ</p>
        <h1>Tekrar <em>hoş geldin.</em></h1>
        <p className="admin-login-help">Salon paneline devam etmek için giriş yap.</p>
        <label><span>E-POSTA</span><input type="email" autoComplete="username" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <label><span>ŞİFRE</span><input type="password" autoComplete="current-password" required maxLength={200} value={password} onChange={(event) => setPassword(event.target.value)} /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="button" type="submit" disabled={submitting}>
          {submitting ? <><LoaderCircle className="spin" size={16} /> Kontrol ediliyor</> : <>Giriş yap <ArrowRight size={16} /></>}
        </button>
      </form>
      <Link className="admin-home-link" href="/">← Siteye dön</Link>
    </main>
  );
}
