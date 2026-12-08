/* Token Launch Radar — the page. Everything renders from window.RADAR, the
   dataset main.ts wrote from the sealed snapshot: no fetch, no network.
   Views: the ranked board (sortable, filterable), one detail view per
   protocol, and the live-token market reference the model is anchored to. */

const R = window.RADAR;
const app = document.getElementById('app');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const commas = (n) => Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
function compact(n) {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${n}`;
}
const full = (n) => `$${commas(n)}`;
const pct = (v) => (v === null || v === undefined ? '—' : `${v > 0 ? '+' : ''}${Number(v).toFixed(1)}%`);
const pctClass = (v) => (v === null || v === undefined || v === 0 ? '' : v > 0 ? 'up' : 'down');
function ageText(days) {
  if (days === null || days === undefined) return 'unknown';
  if (days < 90) return `${days}d`;
  if (days < 730) return `${Math.round(days / 30.4)} mo`;
  return `${(days / 365.25).toFixed(1)} yrs`;
}

/* ---------- shared chrome ---------- */

function masthead() {
  return `<header class="masthead">
    <div>
      <h1>Token Launch <span class="sweep">Radar</span></h1>
      <p class="tagline">Protocols that record no token yet, ranked by what their launch would be worth —
      valued against the tokens that already trade, with a farm plan for every row.</p>
    </div>
    <div class="stats">
      <div class="stat"><b>${commas(R.scanned)}</b><span>protocols scanned</span></div>
      <div class="stat"><b>${R.watchlist_size}</b><span>on the watchlist</span></div>
      <div class="stat"><b>${R.board_size}</b><span>ranked on the board</span></div>
      <div class="stat"><b>${R.as_of}</b><span>snapshot date</span></div>
    </div>
  </header>
  <div class="formula">implied value = TVL × <b>peer multiple</b> (category median of live mcap/TVL, here ${R.global_multiple}× overall)
  × <b>growth</b> × <b>maturity</b> × <b>breadth</b> — model ${esc(R.model_version)}, every figure from the snapshot itself</div>`;
}

function tabs(active) {
  return `<nav class="tabs">
    <button class="tab ${active === 'board' ? 'on' : ''}" data-go="board">Launch board</button>
    <button class="tab ${active === 'live' ? 'on' : ''}" data-go="live">Live tokens — the market reference</button>
  </nav>`;
}

/* ---------- board ---------- */

const state = { q: '', cat: '', chain: '', watch: false, sort: 'rank', dir: 1 };

function filteredRows() {
  let rows = R.rows.filter((r) =>
    (state.cat === '' || r.category === state.cat) &&
    (state.chain === '' || r.chains.includes(state.chain)) &&
    (!state.watch || r.on_watchlist) &&
    (state.q === '' || r.name.toLowerCase().includes(state.q) || r.slug.includes(state.q)));
  const key = state.sort;
  rows = [...rows].sort((a, b) => {
    const av = a[key] ?? -Infinity, bv = b[key] ?? -Infinity;
    return (av < bv ? -1 : av > bv ? 1 : a.rank - b.rank) * state.dir;
  });
  return rows;
}

function boardView() {
  const cats = [...new Set(R.rows.map((r) => r.category).filter(Boolean))].sort();
  const chains = [...new Set(R.rows.flatMap((r) => r.chains))].sort();
  const rows = filteredRows();
  const th = (label, key, cls) =>
    `<th class="${cls} sortable" data-sort="${key}">${label}${state.sort === key ? ` <span class="dir">${state.dir === 1 ? '▲' : '▼'}</span>` : ''}</th>`;
  const body = rows.map((r) => `<tr data-slug="${esc(r.slug)}">
    <td class="num">${r.rank}</td>
    <td class="name"><span class="pname">${esc(r.name)}</span>${r.on_watchlist ? '<span class="badge watch">WATCHLIST</span>' : '<span class="badge early">EARLY</span>'}<br><span class="slug">${esc(r.slug)}</span></td>
    <td class="cat">${esc(r.category ?? '—')}</td>
    <td class="name">${esc(r.chains.slice(0, 3).join(', '))}${r.chains.length > 3 ? ` +${r.chains.length - 3}` : ''}</td>
    <td class="num">${compact(r.tvl_usd)}</td>
    <td class="num ${pctClass(r.change_7d)}">${pct(r.change_7d)}</td>
    <td class="num">${ageText(r.age_days)}</td>
    <td class="num">${r.peer_multiple.toFixed(2)}×</td>
    <td class="num implied">${compact(r.implied_value_usd)}</td>
  </tr>`).join('');
  app.innerHTML = `${masthead()}${tabs('board')}
  <section class="controls">
    <input type="search" id="q" placeholder="Search name or slug" value="${esc(state.q)}">
    <select id="cat"><option value="">All categories</option>${cats.map((c) => `<option ${c === state.cat ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
    <select id="chain"><option value="">All chains</option>${chains.map((c) => `<option ${c === state.chain ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
    <label class="check"><input type="checkbox" id="watch" ${state.watch ? 'checked' : ''}> Watchlist only</label>
    <span class="count">${rows.length} of ${R.board_size} rows</span>
  </section>
  ${rows.length === 0 ? '<div class="empty">No protocol matches those filters. Loosen one and the sweep finds it again.</div>' : `
  <table class="board"><thead><tr>
    ${th('#', 'rank', 'num')}<th class="name">Protocol</th><th class="cat">Category</th><th class="name">Chains</th>
    ${th('TVL', 'tvl_usd', 'num')}${th('7d', 'change_7d', 'num')}${th('Age', 'age_days', 'num')}
    ${th('Peer ×', 'peer_multiple', 'num')}${th('Implied value', 'implied_value_usd', 'num')}
  </tr></thead><tbody>${body}</tbody></table>`}
  ${modelSection()}
  <p class="foot">Data: ${esc(R.source)}. “Records no token” is what the snapshot's record shows, not a promise about any protocol.
  An implied value is this model's claim about a launch that has not happened; it is not a prediction that a token will be issued.</p>`;
  bindBoard();
}

function bindBoard() {
  const rerender = () => boardView();
  document.getElementById('q').addEventListener('input', (e) => { state.q = e.target.value.trim().toLowerCase(); rerenderSoft(); });
  document.getElementById('cat').addEventListener('change', (e) => { state.cat = e.target.value; rerender(); });
  document.getElementById('chain').addEventListener('change', (e) => { state.chain = e.target.value; rerender(); });
  document.getElementById('watch').addEventListener('change', (e) => { state.watch = e.target.checked; rerender(); });
  app.querySelectorAll('th.sortable').forEach((el) => el.addEventListener('click', () => {
    const key = el.dataset.sort;
    if (state.sort === key) state.dir *= -1; else { state.sort = key; state.dir = key === 'rank' ? 1 : -1; }
    rerender();
  }));
  bindRows();
  bindTabs();
}

/* Search re-renders only the table body, so the input keeps focus while typing. */
function rerenderSoft() {
  const rows = filteredRows();
  const tbody = app.querySelector('table.board tbody');
  const count = app.querySelector('.controls .count');
  if (count) count.textContent = `${rows.length} of ${R.board_size} rows`;
  if (!tbody) { boardView(); return; }
  tbody.innerHTML = rows.map((r) => `<tr data-slug="${esc(r.slug)}">
    <td class="num">${r.rank}</td>
    <td class="name"><span class="pname">${esc(r.name)}</span>${r.on_watchlist ? '<span class="badge watch">WATCHLIST</span>' : '<span class="badge early">EARLY</span>'}<br><span class="slug">${esc(r.slug)}</span></td>
    <td class="cat">${esc(r.category ?? '—')}</td>
    <td class="name">${esc(r.chains.slice(0, 3).join(', '))}${r.chains.length > 3 ? ` +${r.chains.length - 3}` : ''}</td>
    <td class="num">${compact(r.tvl_usd)}</td>
    <td class="num ${pctClass(r.change_7d)}">${pct(r.change_7d)}</td>
    <td class="num">${ageText(r.age_days)}</td>
    <td class="num">${r.peer_multiple.toFixed(2)}×</td>
    <td class="num implied">${compact(r.implied_value_usd)}</td>
  </tr>`).join('');
  bindRows();
}

function bindRows() {
  app.querySelectorAll('tr[data-slug]').forEach((tr) => tr.addEventListener('click', () => {
    location.hash = `p/${tr.dataset.slug}`;
  }));
}

function bindTabs() {
  app.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
    location.hash = t.dataset.go === 'live' ? 'live' : 'board';
  }));
}

/* ---------- detail ---------- */

function bar(label, value, shown, scale) {
  const w = Math.max(3, Math.min(100, (value / scale) * 100));
  return `<div class="bar-row"><span class="lab">${label}</span><span class="bar"><i style="width:${w}%"></i></span><span class="val">${shown}</span></div>`;
}

function detailView(slug) {
  const r = R.rows.find((x) => x.slug === slug);
  if (!r) { boardView(); return; }
  const sameCat = R.rows.filter((x) => x.category === r.category && x.slug !== r.slug).slice(0, 6);
  app.innerHTML = `${masthead()}
  <button class="back" id="back">← Back to the board</button>
  <div class="detail-head">
    <h2>${esc(r.name)} ${r.on_watchlist ? '<span class="badge watch">WATCHLIST</span>' : '<span class="badge early">EARLY FIND</span>'}</h2>
    <p class="sub">${esc(r.category ?? 'Uncategorised')} · ${esc(r.chains.join(', ') || 'no chain recorded')} · tracked by DefiLlama since ${esc(r.listed_at ?? 'an unrecorded date')} · records no token</p>
  </div>
  <div class="cards">
    <div class="card"><h3>Implied launch value</h3><div class="big">${full(r.implied_value_usd)}</div></div>
    <div class="card"><h3>TVL</h3><div class="big">${full(r.tvl_usd)}</div></div>
    <div class="card"><h3>Board rank</h3><div class="big">#${r.rank} of ${R.board_size}</div></div>
    <div class="card"><h3>Age with no token</h3><div class="big">${r.age_days === null ? 'unknown' : `${commas(r.age_days)} days`}</div></div>
  </div>
  <div class="card">
    <h3>How the model gets there</h3>
    ${bar('TVL base', r.tvl_usd, full(r.tvl_usd), Math.max(...R.rows.map((x) => x.tvl_usd)))}
    ${bar(`Peer multiple (${esc(r.category ?? 'all')})`, r.peer_multiple, r.peer_count >= 3 ? `${r.peer_multiple.toFixed(2)}× from ${r.peer_count} live peers` : `${r.peer_multiple.toFixed(2)}× overall median`, 1.3)}
    ${bar('Growth (7d TVL)', r.growth_multiplier, `${r.growth_multiplier.toFixed(2)}×`, 1.7)}
    ${bar('Maturity (age, tokenless)', r.maturity_multiplier, `${r.maturity_multiplier.toFixed(2)}×`, 1.1)}
    ${bar('Breadth (chains)', r.breadth_multiplier, `${r.breadth_multiplier.toFixed(2)}×`, 1.25)}
    <p style="color:var(--dim);margin:10px 0 0">Base × the four adjustments = ${full(r.implied_value_usd)}. ${r.peer_count >= 3
      ? `The peer multiple is the median market-cap / TVL of the ${r.peer_count} live-token protocols in the same category inside this snapshot, shrunk toward the overall median (${R.global_multiple}×) so thin categories cannot shout.`
      : `This category has only ${r.peer_count} live-token peer${r.peer_count === 1 ? '' : 's'} in the snapshot, too few to trust, so the model values it at the overall median (${R.global_multiple}×) instead.`}</p>
  </div>
  <h3 style="margin:22px 0 4px">The farm plan</h3>
  <ol class="steps">${r.farm_steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
  ${sameCat.length ? `<div class="card" style="margin-top:18px"><h3>Also on the board in ${esc(r.category)}</h3>
    <table class="peers"><thead><tr><th>Protocol</th><th>Rank</th><th>TVL</th><th>Implied value</th></tr></thead>
    <tbody>${sameCat.map((x) => `<tr data-slug="${esc(x.slug)}"><td>${esc(x.name)}</td><td>#${x.rank}</td><td>${compact(x.tvl_usd)}</td><td>${compact(x.implied_value_usd)}</td></tr>`).join('')}</tbody></table></div>` : ''}
  <p class="foot">Farming is positioning, not a guarantee: most protocols on this board may never issue a token, and capital in any of them carries smart-contract and market risk.</p>`;
  document.getElementById('back').addEventListener('click', () => { location.hash = 'board'; });
  bindRows();
  window.scrollTo(0, 0);
}

/* ---------- live reference ---------- */

function liveView() {
  const body = R.live.map((p) => `<tr>
    <td class="name"><span class="pname">${esc(p.name)}</span><br><span class="slug">${esc(p.slug)}</span></td>
    <td class="cat">${esc(p.category ?? '—')}</td>
    <td class="num">${compact(p.tvl_usd)}</td>
    <td class="num">${p.mcap_usd === null ? '—' : compact(p.mcap_usd)}</td>
    <td class="num">${p.multiple === null ? '—' : `${p.multiple.toFixed(2)}×`}</td>
    <td class="num ${pctClass(p.change_7d)}">${pct(p.change_7d)}</td>
  </tr>`).join('');
  app.innerHTML = `${masthead()}${tabs('live')}
  <p style="color:var(--dim);max-width:860px">These protocols already have a token, so the board never ranks them. They are here because they are the evidence:
  the board's peer multiples are the medians of this market's own mcap / TVL ratios, category by category. When a launch on the board is priced,
  it is priced the way these are.</p>
  <table class="board"><thead><tr><th class="name">Protocol</th><th class="cat">Category</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num">mcap / TVL</th><th class="num">7d</th></tr></thead>
  <tbody>${body}</tbody></table>
  ${modelSection()}`;
  bindTabs();
}

/* ---------- the model, stated ---------- */

function modelSection() {
  const rows = R.categories.map((c) => `<tr><td>${esc(c.category)}</td><td>${c.peers}</td><td>${c.multiple.toFixed(3)}×</td></tr>`).join('');
  return `<section class="model-sec">
    <h2>How the radar values a launch</h2>
    <p>The snapshot carries no scores, so the model builds one from the snapshot alone. Protocols whose token already trades reveal what the
    market pays per dollar of TVL in each category; the median of that ratio, shrunk toward the overall median of ${R.global_multiple}× when a
    category has few live peers, becomes the multiple for the pre-token protocols in it. Growth bends the value with the protocol's own 7-day
    TVL change (clamped at −50% / +100%, weighted ${R.model.growth_weight}), maturity rewards time spent tokenless (up to four years), and
    breadth adds ${Math.round(R.model.breadth_per_chain * 100)}% per extra chain, up to five. The watchlist — every pre-token protocol at or above
    ${compact(R.floor_usd)} TVL that is not a wrapped, staked, bridged or versioned product — is covered in full, and the board adds the strongest
    early protocols below that floor under the same screen. Wrapped and staked products are excluded for a reason: their token already exists,
    wearing another name.</p>
    <table><thead><tr><th>Category</th><th>Live peers in snapshot</th><th>Multiple used</th></tr></thead><tbody>${rows}</tbody></table>
  </section>`;
}

/* ---------- routing ---------- */

function route() {
  const hash = location.hash.replace(/^#/, '');
  if (hash.startsWith('p/')) { detailView(decodeURIComponent(hash.slice(2))); return; }
  if (hash === 'live') { liveView(); return; }
  if (hash.startsWith('board')) {
    const q = new URLSearchParams(hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : '');
    if (q.has('cat')) state.cat = q.get('cat');
    if (q.has('chain')) state.chain = q.get('chain');
    if (q.has('watch')) state.watch = q.get('watch') === '1';
    if (q.has('q')) state.q = q.get('q').toLowerCase();
  }
  boardView();
}

window.addEventListener('hashchange', route);
route();
