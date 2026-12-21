import { LandingNav } from "./nav";
import { Hero } from "./hero";
import { Features } from "./features";
import { HowItWorks, LandingFooter } from "./cta";

export function LandingPage() {
  return (
    <div className="luna-public-site">
      <LandingNav />
      <main>
        <Hero />
        <Features />
        <HowItWorks />
      </main>
      <LandingFooter />
    </div>
  );
}
