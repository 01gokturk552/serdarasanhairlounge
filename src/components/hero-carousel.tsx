"use client";

import { useEffect, useState } from "react";

const slides = [
  {
    src: "/hero-barber-1.png",
    alt: "Berber ustası saç kesimi yaparken",
  },
  {
    src: "https://images.unsplash.com/photo-1503951914875-452162b0f3f1?auto=format&fit=crop&w=2200&q=88",
    alt: "Premium berber salonu",
  },
  {
    src: "https://images.unsplash.com/photo-1621605815971-fbc98d665033?auto=format&fit=crop&w=2200&q=88",
    alt: "Berber ustası profesyonel saç kesimi yapıyor",
  },
  {
    src: "https://images.unsplash.com/photo-1599351431202-1e0f0137899a?auto=format&fit=crop&w=2200&q=88",
    alt: "Berber makası ve saç kesimi detayı",
  },
];

export default function HeroCarousel() {
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setActiveIndex((current) => (current + 1) % slides.length);
    }, 6000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="hero-carousel" aria-label="Salon tanıtım fotoğrafları">
      {slides.map((slide, index) => (
        <div
          key={slide.src}
          className={`hero-slide ${index === activeIndex ? "active" : ""}`}
          role="img"
          aria-label={slide.alt}
          style={{ backgroundImage: `url("${slide.src}")` }}
        />
      ))}
      <div className="hero-slide-controls" aria-label="Hero fotoğraf seçimi">
        {slides.map((slide, index) => (
          <button
            key={slide.src}
            type="button"
            className={index === activeIndex ? "active" : ""}
            aria-label={`${index + 1}. fotoğrafı göster`}
            aria-current={index === activeIndex ? "true" : undefined}
            onClick={() => setActiveIndex(index)}
          />
        ))}
      </div>
    </div>
  );
}
