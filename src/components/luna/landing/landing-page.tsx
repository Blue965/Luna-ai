import { LandingNav } from "./nav";
import { Hero } from "./hero";
import { Features } from "./features";
import { MissionGallery } from "./missions";
import { HowItWorks, LandingFooter } from "./cta";

export function LandingPage() {
  return (
    <div className="luna-public-site">
      <LandingNav />
      <main>
        <Hero />
        <Features />
        <MissionGallery />
        <HowItWorks />
      </main>
      <LandingFooter />
    </div>
  );
}
