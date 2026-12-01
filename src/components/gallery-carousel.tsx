"use client";

import { useEffect, useState } from "react";

const galleryImages = [
  [
    "/hero-barber-1.png",
    "https://images.unsplash.com/photo-1593702295094-aea8c7c24a9b?auto=format&fit=crop&w=1100&q=85",
  ],
  [
    "https://images.unsplash.com/photo-1599351431202-1e0f0137899a?auto=format&fit=crop&w=1100&q=85",
    "https://images.unsplash.com/photo-1621605815971-fbc98d665033?auto=format&fit=crop&w=1100&q=85",
  ],
  [
    "https://images.unsplash.com/photo-1621605815971-fbc98d665033?auto=format&fit=crop&w=1100&q=85",
    "https://images.unsplash.com/photo-1503951914875-452162b0f3f1?auto=format&fit=crop&w=1100&q=85",
  ],
  [
    "https://images.unsplash.com/photo-1512690459411-b9245aed614b?auto=format&fit=crop&w=1100&q=85",
    "/hero-barber-1.png",
  ],
];

export default function GalleryCarousel() {
  const [phase, setPhase] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setPhase((current) => (current + 1) % 2);
    }, 5000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="gallery-grid gallery-carousel" aria-label="Berber salonu fotoğraf galerisi">
      {galleryImages.map((images, index) => (
        <div
          className={`gallery-photo gallery-frame gallery-frame-${index + 1}`}
          role="img"
          aria-label={`Salon çalışması ${index + 1}`}
          key={index}
        >
          {images.map((src, imageIndex) => (
            <span
              className={`gallery-slide ${phase === imageIndex ? "active" : ""}`}
              style={{ backgroundImage: `url("${src}")` }}
              key={src}
              aria-hidden="true"
            />
          ))}
        </div>
      ))}
    </div>
  );
}
