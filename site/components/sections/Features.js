import { features } from '../../content/features';
import { FeatureMedia } from './FeatureMedia';

const Item = ({ f, as: Tag = 'li' }) => (
  <Tag className="m-feat" data-layout={f.layout}>
    <FeatureMedia media={f.media} name={f.name} />
    <div className="m-feat-text">
      <h3>{f.name}</h3>
      <p>{f.text}</p>
    </div>
  </Tag>
);

// Consecutive features with the same layout share a block: a pair sits in one row, the others stand alone
function blocks() {
  const out = [];
  for (const f of features) {
    const last = out[out.length - 1];
    if (f.layout === 'pair' && last && last.layout === 'pair') last.items.push(f);
    else out.push({ layout: f.layout, items: [f] });
  }
  return out;
}

export function Features() {
  return (
    <section className="m-features" id="features">
      <div className="m-wrap">
        <p className="m-kicker">Made for every day</p>
        <h2 className="m-title">Light on your machine. Quiet about you.</h2>
      </div>
      <div className="m-feat-flow">
        {blocks().map((b) => (
          <div key={b.items[0].name} className="m-feat-block" data-layout={b.layout}>
            <div className="m-wrap">
              <ul className="m-feat-list">
                {b.items.map((f) => <Item key={f.name} f={f} />)}
              </ul>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
