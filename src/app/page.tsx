import { ArrowDown, ArrowRight, ArrowUpRight, Clock3, MapPin, Scissors, Sparkles, Star } from "lucide-react";
import { connection } from "next/server";
import BookingDialog, { type BookingEmployee, type BookingService } from "@/components/booking-dialog";
import { getPool } from "@/lib/db";

export const instant = false;

type Business = {
  name: string;
  logo_url: string | null;
  phone: string | null;
  address: string | null;
  maps_url: string | null;
  instagram_url: string | null;
  whatsapp_phone: string | null;
};

type BusinessHour = {
  weekday: number;
  is_closed: boolean;
  open_time: string | null;
  close_time: string | null;
};

type Review = {
  customer_name: string;
  rating: number;
  comment: string;
};

type Campaign = {
  id: string;
  title: string;
  description: string;
  discount_percent: number | null;
};

async function getHomeData() {
  const empty = {
    configured: false,
    business: {
      name: "Serdar Asan Hair Lounge",
      logo_url: null,
      phone: null,
      address: null,
      maps_url: null,
      instagram_url: null,
      whatsapp_phone: null,
    } satisfies Business,
    services: [] as BookingService[],
    employees: [] as BookingEmployee[],
    hours: [] as BusinessHour[],
    reviews: [] as Review[],
    campaigns: [] as Campaign[],
  };

  if (!process.env.DATABASE_URL) return empty;

  try {
    const pool = getPool();
    const [business, services, employees, hours, reviews, campaigns] = await Promise.all([
      pool.query<Business>(
        `SELECT name, logo_url, phone, address, maps_url, instagram_url, whatsapp_phone
         FROM business_settings WHERE id = 1`,
      ),
      pool.query<BookingService>(
        `SELECT id, name, description, price_cents, duration_minutes
         FROM services WHERE is_active = true ORDER BY name`,
      ),
      pool.query<BookingEmployee>(
        `SELECT id, full_name, specialties, photo_url
         FROM employees WHERE is_active = true ORDER BY full_name`,
      ),
      pool.query<BusinessHour>(
        `SELECT weekday, is_closed, open_time::text, close_time::text
         FROM business_hours ORDER BY weekday`,
      ),
      pool.query<Review>(
        `SELECT customers.first_name || ' ' || left(customers.last_name, 1) || '.' AS customer_name,
                reviews.rating, reviews.comment
         FROM reviews
         JOIN customers ON customers.id = reviews.customer_id
         WHERE reviews.is_published = true
         ORDER BY reviews.created_at DESC
         LIMIT 3`,
      ),
      pool.query<Campaign>(
        `SELECT id, title, description, discount_percent
         FROM campaigns
         WHERE is_active = true AND starts_at <= now() AND ends_at > now()
         ORDER BY starts_at
         LIMIT 2`,
      ),
    ]);

    return {
      configured: true,
      business: business.rows[0] ?? empty.business,
      services: services.rows,
      employees: employees.rows,
      hours: hours.rows,
      reviews: reviews.rows,
      campaigns: campaigns.rows,
    };
  } catch (error) {
    console.error("Could not load public home data.", error);
    return empty;
  }
}

function formatPrice(priceCents: number) {
  return new Intl.NumberFormat("tr-TR", {
    style: "currency",
    currency: "TRY",
    maximumFractionDigits: 0,
  }).format(priceCents / 100);
}

export default async function Home() {
  await connection();
  const { configured, business, services, employees, hours, reviews, campaigns } = await getHomeData();
  const whatsappLink = business.whatsapp_phone
    ? `https://wa.me/${business.whatsapp_phone.replace(/\D/g, "")}`
    : null;

  return (
    <main>
      <header className="site-header">
        <a className="brand" href="#top" aria-label={`${business.name} ana sayfa`}>
          <span className="brand-mark" style={business.logo_url ? { backgroundImage: `url("${business.logo_url}")`, backgroundSize: "cover", border: 0 } : undefined}>
            {business.logo_url ? null : <Scissors size={19} strokeWidth={1.5} />}
          </span>
          <span className="brand-copy">
            <strong>{business.name}</strong>
            <small>BERBER · SAÇ & BAKIM</small>
          </span>
        </a>
        <nav className="main-nav" aria-label="Ana menü">
          <a href="#hikayemiz">Hikâyemiz</a>
          <a href="#hizmetler">Hizmetler</a>
          <a href="#ekip">Ekibimiz</a>
          <a href="#iletisim">İletişim</a>
        </nav>
        <a className="customer-account-link" href="/appointments">Randevularım</a>
        <BookingDialog services={services} employees={employees} compact />
      </header>

      <section className="hero" id="top">
        <div className="hero-image" role="img" aria-label="Klasik berber koltuğu ve sıcak ışıklarla premium berber salonu" />
        <div className="hero-shade" />
        <div className="hero-content">
          <p className="eyebrow"><span /> İYİ BİR KESİM, İYİ BİR HİS</p>
          <h1>Tarzın,<br /><em>ustalıkla</em> şekillensin.</h1>
          <p className="hero-description">
            Kendine ayırdığın zaman. Sana ait bir stil. Her detayında özen olan bir berber deneyimi.
          </p>
          <div className="hero-actions">
            <BookingDialog services={services} employees={employees} />
            <a className="text-link light-link" href="#hikayemiz">Hikâyemizi keşfet <ArrowDown size={15} /></a>
          </div>
        </div>
        <div className="hero-index"><span>01</span><i /> 03</div>
        <p className="hero-note">KESİMİN ÖTESİNDE BİR DENEYİM</p>
        <div className="hero-scroll"><span>SCROLL TO EXPLORE</span><i /></div>
      </section>

      <section className="intro-section section-wrap" id="hikayemiz">
        <div className="intro-kicker"><span className="section-number">01 /</span><span>HİKÂYEMİZ</span></div>
        <div className="intro-copy">
          <p className="eyebrow dark-eyebrow">İYİ BİR DENEYİMİN BAŞLANGICI</p>
          <h2>Koltukta geçen<br />vakit, <em>sana ait.</em></h2>
          <div className="intro-bottom">
            <p>
              Ne istediğini konuşur, saçının ihtiyacını birlikte değerlendiririz.
              Sen kendine ayırdığın vaktin tadını çıkar; detaylarla biz ilgileniriz.
            </p>
            <a className="circle-arrow" href="#hizmetler" aria-label="Hizmetleri keşfet"><ArrowDown size={19} /></a>
          </div>
          <div className="experience-values" aria-label="Salon yaklaşımımız">
            <div><span>01</span><strong>Önce dinleriz</strong><small>Beklentini ve tarzını anlamak için.</small></div>
            <div><span>02</span><strong>Birlikte karar veririz</strong><small>Sana uygun kesim ve bakımı seçmek için.</small></div>
            <div><span>03</span><strong>Özenle tamamlarız</strong><small>Randevunun her detayında.</small></div>
          </div>
        </div>
        <div className="intro-image" role="img" aria-label="Berberin makasla saç kesimi" />
        <div className="intro-caption">A CLOSER LOOK <span>—</span> SA 01</div>
      </section>

      <section className="services-section" id="hizmetler">
        <div className="section-wrap">
          <div className="section-heading">
            <div>
              <p className="eyebrow dark-eyebrow"><span className="section-number">02 /</span> SERVİSLERİMİZ</p>
              <h2>Her dokunuşta <em>özen.</em></h2>
            </div>
            <p className="section-aside">İhtiyacına uygun hizmeti seç, gerisini ustalığa bırak.</p>
          </div>
          {services.length > 0 ? (
            <div className="service-grid">
              {services.map((service, index) => (
                <article className="service-card" key={service.id}>
                  <span className="service-index">0{index + 1}</span>
                  <div className="service-icon"><Scissors size={19} strokeWidth={1.4} /></div>
                  <h3>{service.name}</h3>
                  <p>{service.description || "Kişisel stiline göre özenle şekillendirilir."}</p>
                  <div className="service-meta">
                    <span><Clock3 size={14} /> {service.duration_minutes} dk</span>
                    <strong>{formatPrice(service.price_cents)}</strong>
                  </div>
                  <BookingDialog services={services} employees={employees} text="Bu hizmeti seç" selectedServiceId={service.id} />
                </article>
              ))}
            </div>
          ) : (
            <div className="empty-data">
              <Sparkles size={20} />
              <p>{configured ? "Hizmet listemiz hazırlanıyor. Güncel bilgi için bize ulaşabilirsin." : "Online hizmet ve fiyat listesi yakında burada olacak."}</p>
            </div>
          )}
        </div>
      </section>

      <section className="craft-section">
        <div className="craft-image" role="img" aria-label="Berber makası ve tarakla saç kesimi" />
        <div className="craft-content">
          <p className="eyebrow"><span className="section-number">03 /</span> İMZA DOKUNUŞUMUZ</p>
          <h2>İyi stil,<br />iyi hissettirir.</h2>
          <p>Her randevu, sana özel bir sohbetle başlar. Çünkü en iyi sonuç, seni dinlemekle başlar.</p>
          <BookingDialog services={services} employees={employees} />
        </div>
        <span className="craft-side-label">YOUR STYLE. YOUR STORY.</span>
      </section>

      <section className="team-section section-wrap" id="ekip">
        <div className="section-heading">
          <div>
            <p className="eyebrow dark-eyebrow"><span className="section-number">04 /</span> USTALARIMIZ</p>
            <h2>İyi iş, iyi <em>ekiple.</em></h2>
          </div>
          <p className="section-aside">Doğru dokunuş, seni dinleyen bir ustayla başlar.</p>
        </div>
        {employees.length > 0 ? (
          <div className="team-grid">
            {employees.map((employee) => (
              <article className="team-card" key={employee.id}>
                <div
                  className="team-photo"
                  role="img"
                  aria-label={employee.full_name}
                  style={employee.photo_url ? { backgroundImage: `url("${employee.photo_url}")` } : undefined}
                >
                  {employee.photo_url ? null : <span aria-hidden="true">{employee.full_name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("")}</span>}
                </div>
                <div className="team-details">
                  <div>
                    <h3>{employee.full_name}</h3>
                    <p>{employee.specialties?.join(" · ") || "Berber"}</p>
                  </div>
                  <BookingDialog services={services} employees={employees} text="Randevu" selectedEmployeeId={employee.id} />
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="empty-data"><p>Ekibimizi yakında burada tanıyabilirsin.</p></div>
        )}
      </section>

      <section className="gallery-section">
        <div className="section-wrap gallery-heading">
          <div>
            <p className="eyebrow"><span className="section-number">05 /</span> STİL İLHAMINDAN KARELER</p>
            <h2>İşimizin <em>izleri.</em></h2>
          </div>
          <a className="text-link light-link" href={business.instagram_url ?? "#iletisim"} target={business.instagram_url ? "_blank" : undefined} rel={business.instagram_url ? "noreferrer" : undefined}>
            Instagram’da takip et <ArrowUpRight size={15} />
          </a>
        </div>
        <div className="gallery-grid">
          <div className="gallery-photo gallery-one" role="img" aria-label="Barber koltuğunda klasik saç kesimi" />
          <div className="gallery-photo gallery-two" role="img" aria-label="Berber salonunda saç şekillendirme" />
          <div className="gallery-photo gallery-three" role="img" aria-label="Sakal tıraşı ve bakım" />
          <div className="gallery-photo gallery-four" role="img" aria-label="Salonun detayları" />
        </div>
      </section>

      <section className="reviews-section section-wrap">
        <div className="review-title">
          <p className="eyebrow dark-eyebrow"><span className="section-number">06 /</span> MİSAFİRLERİMİZ</p>
          <h2>Onların sözü,<br /><em>en güzel referans.</em></h2>
          <div className="review-rating"><Star size={15} fill="currentColor" /><Star size={15} fill="currentColor" /><Star size={15} fill="currentColor" /><Star size={15} fill="currentColor" /><Star size={15} fill="currentColor" /><span>DOĞRULANMIŞ MİSAFİR YORUMLARI</span></div>
        </div>
        {reviews.length ? (
          <div className="review-list">
            {reviews.map((review, index) => (
              <article className="review-card" key={`${review.customer_name}-${index}`}>
                <div className="review-stars" aria-label={`${review.rating} üzerinden 5 yıldız`}>
                  {Array.from({ length: review.rating }, (_, star) => <Star key={star} size={13} fill="currentColor" />)}
                </div>
                <blockquote>“{review.comment}”</blockquote>
                <p>{review.customer_name} <span>·</span> DOĞRULANMIŞ MİSAFİR</p>
              </article>
            ))}
          </div>
        ) : (
          <div className="review-empty">İlk ziyaretinden sonra senin yorumunu da burada görmek isteriz.</div>
        )}
      </section>

      {campaigns.length > 0 && (
        <section className="campaign-strip">
          <div className="section-wrap campaign-inner">
            <div><p className="eyebrow">SANA ÖZEL</p><h2>Güzel bir <em>fırsat.</em></h2></div>
            <div className="campaign-list">
              {campaigns.map((campaign) => (
                <article key={campaign.id}>
                  <span>{campaign.discount_percent ? `%${campaign.discount_percent}` : "ÖZEL"}</span>
                  <div><h3>{campaign.title}</h3><p>{campaign.description}</p></div>
                  <BookingDialog services={services} employees={employees} text="Keşfet" />
                </article>
              ))}
            </div>
          </div>
        </section>
      )}

      <section className="visit-section" id="iletisim">
        <div className="visit-photo" role="img" aria-label="Berber salonunda özel tasarım detayları" />
        <div className="visit-panel">
          <p className="eyebrow dark-eyebrow"><span className="section-number">07 /</span> BİZİ BUL</p>
          <h2>Bir kahveye<br /><em>bekleriz.</em></h2>
          <div className="visit-details">
            <div><MapPin size={17} /><p>{business.address || "Adres bilgisi yakında paylaşılacak."}</p></div>
            <div><Clock3 size={17} /><div className="hours-list">
              {hours.length ? hours.map((hour) => (
                <p key={hour.weekday}>
                  {["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"][hour.weekday]}
                  {" · "}
                  {hour.is_closed ? "Kapalı" : `${hour.open_time?.slice(0, 5)} – ${hour.close_time?.slice(0, 5)}`}
                </p>
              )) : <p>Çalışma saatleri henüz eklenmedi.</p>}
            </div></div>
          </div>
          <div className="visit-actions">
            {business.maps_url && <a className="outline-button" href={business.maps_url} target="_blank" rel="noreferrer">Yol tarifi <ArrowUpRight size={15} /></a>}
            {business.phone && <a className="outline-button" href={`tel:${business.phone}`}>Bizi ara <ArrowUpRight size={15} /></a>}
            {whatsappLink && <a className="outline-button" href={whatsappLink} target="_blank" rel="noreferrer">WhatsApp <ArrowUpRight size={15} /></a>}
            {business.instagram_url && <a className="outline-button" href={business.instagram_url} target="_blank" rel="noreferrer">Instagram <ArrowUpRight size={15} /></a>}
          </div>
        </div>
      </section>

      <section className="final-cta">
        <p className="eyebrow"><span /> SIRADAKİ ADIM SENİN</p>
        <h2>Tarzına yer <em>aç.</em></h2>
        <p>Takviminden sana uygun zamanı seç. Gerisini bize bırak.</p>
        <BookingDialog services={services} employees={employees} text="Randevunu oluştur" />
      </section>

      <footer className="site-footer">
        <a className="brand footer-brand" href="#top">
          <span className="brand-mark" style={business.logo_url ? { backgroundImage: `url("${business.logo_url}")`, backgroundSize: "cover", border: 0 } : undefined}>
            {business.logo_url ? null : <Scissors size={18} strokeWidth={1.5} />}
          </span>
          <span className="brand-copy"><strong>{business.name}</strong><small>BERBER · SAÇ & BAKIM</small></span>
        </a>
        <span>© {new Date().getFullYear()} {business.name}. Tüm hakları saklıdır.</span>
        <a href="/kvkk">KVKK Aydınlatma</a>
        <a className="back-top" href="#top" aria-label="Sayfanın başına dön"><ArrowRight size={16} /></a>
      </footer>
    </main>
  );
}
