import { Hero } from '../components/Hero';
import { SmoothScroll } from '../components/SmoothScroll';
import { Motion } from '../components/sections/Motion';
import { Manifesto } from '../components/sections/Manifesto';
import { Scenes } from '../components/sections/Scenes';
import { Features } from '../components/sections/Features';
import { WhyGecko } from '../components/sections/WhyGecko';
import { Status } from '../components/sections/Status';
import { Dawn } from '../components/sections/Dawn';
import { Footer } from '../components/sections/Footer';
import { siteUrl, siteName, description } from '../content/site';
import { repo } from '../components/links';
import './sections.css';

const jsonLd = {
  '@context': 'https://schema.org',
  '@type': 'SoftwareApplication',
  name: siteName,
  description,
  url: siteUrl,
  applicationCategory: 'BrowserApplication',
  operatingSystem: 'Windows',
  softwareVersion: 'pre-alpha',
  isAccessibleForFree: true,
  sameAs: [repo],
  offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
};

export default function Page() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <SmoothScroll />
      <Hero />
      <Motion>
        <Manifesto />
        <Scenes />
        <Features />
        <WhyGecko />
        <Status />
        <Dawn />
        <Footer />
      </Motion>
    </>
  );
}
