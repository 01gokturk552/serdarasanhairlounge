"use client";

const galleryImages = [
  {
    src: "https://images.unsplash.com/photo-1593702295094-aea8c7c24a9b?auto=format&fit=crop&w=1100&q=85",
    alt: "Berber koltuğunda klasik saç kesimi",
  },
  {
    src: "https://images.unsplash.com/photo-1599351431202-1e0f0137899a?auto=format&fit=crop&w=1100&q=85",
    alt: "Berber salonunda saç şekillendirme",
  },
  {
    src: "https://images.unsplash.com/photo-1621605815971-fbc98d665033?auto=format&fit=crop&w=1100&q=85",
    alt: "Sakal tasarımı ve bakım",
  },
  {
    src: "https://images.unsplash.com/photo-1512690459411-b9245aed614b?auto=format&fit=crop&w=1100&q=85",
    alt: "Salon atmosferi",
  },
];

export default function GalleryCarousel() {
  const repeatedImages = [...galleryImages, ...galleryImages];

  return (
    <div className="gallery-marquee" aria-label="Berber salonu fotoğraf galerisi">
      <div className="gallery-track">
        {repeatedImages.map((image, index) => (
          <div
            className="gallery-photo gallery-marquee-item"
            role="img"
            aria-label={image.alt}
            style={{ backgroundImage: `url("${image.src}")` }}
            key={`${image.src}-${index}`}
          />
        ))}
      </div>
    </div>
  );
}
