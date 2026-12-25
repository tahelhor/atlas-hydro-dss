// Only the chart types this site uses.
import Plotly from 'plotly.js/lib/core';
import bar from 'plotly.js/lib/bar';
import heatmap from 'plotly.js/lib/heatmap';
import sankey from 'plotly.js/lib/sankey';
import fr from 'plotly.js/lib/locales/fr';

Plotly.register([bar, heatmap, sankey, fr]);
export default Plotly;
