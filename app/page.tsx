import { DiscordCta } from "@/components/DiscordCta";
import { Faq } from "@/components/Faq";
import { Hero } from "@/components/Hero";
import { HowItWorks } from "@/components/HowItWorks";
import { StatsStrip } from "@/components/StatsStrip";
import { getCurrentAccount } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  let signedIn = false;
  try {
    signedIn = Boolean(await getCurrentAccount());
  } catch {
    signedIn = false;
  }

  return (
    <>
      <Hero signedIn={signedIn} />
      <StatsStrip />
      <HowItWorks signedIn={signedIn} />
      <Faq />
      <DiscordCta />
    </>
  );
}
