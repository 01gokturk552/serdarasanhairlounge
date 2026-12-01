export default function HeroCarousel() {
  return (
    <div className="hero-video-wrap" aria-label="Salon tanıtım videosu">
      <video
        className="hero-video"
        autoPlay
        muted
        loop
        playsInline
        preload="metadata"
        poster="/hero-barber-1.png"
      >
        <source src="/hero-salon.mp4" type="video/mp4" />
      </video>
    </div>
  );
}
