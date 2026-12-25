// Hosts the 3D basin story (src/app/views/basin_story, shared with the Streamlit app) in a shadow root,
// so its short class names (.map, .btn, .title…) never meet the page styles.
import html from 'story:html';
import css from 'story:css';
import run from 'story:js';

export function mountStory(box) {
  const host = document.createElement('div');
  const parentElement = host.attachShadow({ mode: 'open' });
  parentElement.innerHTML = `<style>${css}</style>${html}`;
  box.replaceChildren(host);
  let dispose;
  return { update(data) { dispose = run({ data, parentElement }); }, dispose() { dispose?.(); } };
}
