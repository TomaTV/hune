import { Hero } from '../components/Hero';
import { SmoothScroll } from '../components/SmoothScroll';
import { Motion } from '../components/sections/Motion';
import { Intro } from '../components/sections/Intro';
import { Early, Footer } from '../components/sections/Early';
import './sections.css';

export default function Page() {
  return (
    <>
      <SmoothScroll />
      <Hero />
      <Motion>
        <Intro />
        <Early />
        <Footer />
      </Motion>
    </>
  );
}
