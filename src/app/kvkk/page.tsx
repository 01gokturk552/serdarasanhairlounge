import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { connection } from "next/server";
import { getPool } from "@/lib/db";

export const instant = false;

export default async function PrivacyPage() {
  await connection();
  const business = process.env.DATABASE_URL
    ? (await getPool().query<{ name: string; phone: string | null; address: string | null }>(
        "SELECT name, phone, address FROM business_settings WHERE id = 1",
      )).rows[0]
    : undefined;

  return (
    <div className="privacy-page">
      <Link className="back-link" href="/"><ArrowLeft size={15} /> ANA SAYFAYA DÖN</Link>
      <main>
        <p className="eyebrow dark-eyebrow">KİŞİSEL VERİLERİN KORUNMASI</p>
        <h1>KVKK Aydınlatma Metni</h1>
        <p>
          {business?.name ?? "Serdar Asan Hair Lounge"} olarak randevu talebin sırasında paylaştığın kişisel verilerin
          6698 sayılı Kişisel Verilerin Korunması Kanunu kapsamında işlenmesine ilişkin bilgilendirme.
        </p>
        <p className="privacy-warning">
          Bu metin yayına hazırlık taslağıdır. Veri sorumlusunun resmi unvanı, başvuru kanalı, saklama süreleri ve
          veri aktarım koşulları işletme tarafından tamamlanıp hukuki incelemeden geçirilmeden randevu sistemi
          etkinleştirilmemelidir.
        </p>
        <h2>İşlenen veriler ve amaç</h2>
        <p>
          Randevu talebinde ad-soyad, telefon numarası, seçilen hizmet/personel, randevu zamanı ve isteğe bağlı
          açıklama alınır. Bu veriler randevuyu oluşturmak, planlamak ve talebin hakkında seninle iletişim kurmak
          amacıyla işlenir. Özel nitelikli kişisel veri paylaşmamanı rica ederiz.
        </p>
        <h2>Hukuki sebep ve saklama</h2>
        <p>
          Randevu hizmetinin sunulması için gerekli veriler, KVKK&apos;nın 5. maddesindeki uygulanabilir hukuki
          sebepler kapsamında işlenir. Veriler yalnızca ilgili amaç için gerekli süre boyunca ve yasal
          yükümlülükler dikkate alınarak saklanmalıdır. Kesin saklama süresi, aktarım alıcıları ve imha yöntemi
          işletme tarafından burada açıklanmalıdır.
        </p>
        <h2>Hakların ve başvuru</h2>
        <p>
          KVKK&apos;nın 11. maddesi kapsamındaki hakların için veri sorumlusuna başvuru yöntemini işletme iletişim
          bilgileri tamamlandığında burada belirt. Mevcut işletme iletişim kaydı:
          {" "}{business?.phone ?? "telefon bilgisi henüz eklenmedi"}
          {business?.address ? ` · ${business.address}` : ""}
        </p>
        <p>
          Bu bilgilendirme, işletmenin kendi faaliyetlerine göre tamamlaması gereken bir başlangıç metnidir;
          hukuki görüş veya mevzuata uygunluk garantisi değildir.
        </p>
      </main>
    </div>
  );
}
