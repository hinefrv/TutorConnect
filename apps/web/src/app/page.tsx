import "@/components/home/home.css";
import { HeroCarousel } from "@/components/home/hero-carousel";
import { HomeContent } from "@/components/home/home-content";
import { HomeFooter } from "@/components/home/home-footer";
import { LandingHeader } from "@/components/landing-header";

export default function Home() {
  return (
    <div className="home flex min-h-screen flex-col bg-[var(--surface)] text-[var(--on-surface)]">
      <LandingHeader />
      <main className="flex-1">
        <HeroCarousel />
        <HomeContent />
      </main>
      <HomeFooter />
    </div>
  );
}
