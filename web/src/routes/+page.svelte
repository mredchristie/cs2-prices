<script lang="ts">
  import { onMount } from 'svelte'
  import type { PageData } from './$types'

  export let data: PageData

  type MarketplacePrice = {
    display_name: string
    price_display: number
    price_usd: number
    float_value: number | null
    listing_url: string | null
    fetched_at: string
  }

  type Skin = {
    id: string
    market_hash_name: string
    weapon_type: string | null
    skin_name: string | null
    exterior: string | null
    rarity: string | null
    image_url: string | null
    stattrak: boolean
    avg_price_usd: number
    avg_price_display: number
    float_value: number | null
    fetched_at: string
    marketplaces: Record<string, MarketplacePrice>
  }

  function urlParam(name: string): string {
    if (typeof window === 'undefined') return ''
    return new URLSearchParams(window.location.search).get(name) ?? ''
  }

  function pushUrlParams() {
    if (typeof window === 'undefined') return
    const p = new URLSearchParams()
    if (query)    p.set('q',         query)
    if (minPrice) p.set('price_min', minPrice)
    if (maxPrice) p.set('price_max', maxPrice)
    if (minFloat) p.set('float_min', minFloat)
    if (maxFloat) p.set('float_max', maxFloat)
    const qs = p.toString()
    history.replaceState(null, '', qs ? `?${qs}` : window.location.pathname)
  }

  let query    = urlParam('q')
  const currency = 'GBP'
  let minPrice = urlParam('price_min')
  let maxPrice = urlParam('price_max')
  let minFloat = urlParam('float_min')
  let maxFloat = urlParam('float_max')
  let skins: Skin[] = []
  let total = 0
  let loading = false
  let searched = false
  let debounceTimer: ReturnType<typeof setTimeout>

  const rarityColors: Record<string, string> = {
    'Consumer Grade': '#b0c3d9',
    'Industrial Grade': '#5e98d9',
    'Mil-Spec': '#4b69ff',
    'Restricted': '#8847ff',
    'Classified': '#d32ce6',
    'Covert': '#eb4b4b',
    'Extraordinary': '#e4ae39',
    'Contraband': '#e4ae39',
  }

  // fallback: generates a search URL when we have no live listing for this item
  const MARKETPLACE_ORDER: {
    slug: string
    name: string
    fallback: ((name: string) => string) | null
  }[] = [
    {
      slug: 'skinport',
      name: 'Skinport',
      fallback: (n) => `https://skinport.com/market/730?search=${encodeURIComponent(n)}`,
    },
    {
      slug: 'waxpeer',
      name: 'Waxpeer',
      fallback: (n) => `https://waxpeer.com/csgo?search=${encodeURIComponent(n)}`,
    },
    {
      slug: 'dmarket',
      name: 'DMarket',
      fallback: (n) => `https://dmarket.com/ingame-items/item-list/csgo-skins?title=${encodeURIComponent(n)}`,
    },
    {
      slug: 'csfloat',
      name: 'CSFloat',
      fallback: (n) => `https://csfloat.com/market?market_hash_name=${encodeURIComponent(n)}`,
    },
    {
      slug: 'steam',
      name: 'Steam',
      fallback: (n) => `https://steamcommunity.com/market/listings/730/${encodeURIComponent(n)}`,
    },
    { slug: 'buff163', name: 'Buff163', fallback: null },
  ]

  // Seller fee per marketplace — multiply listed price by this to get what seller receives
  const SELL_FEE: Record<string, number> = {
    skinport: 0.88,   // 12% platform fee
    waxpeer:  0.99,   // 1% fee
    dmarket:  0.95,   // 5% fee
    csfloat:  0.98,   // 2% fee
    buff163:  0.975,  // 2.5% fee
    steam:    0.85,   // 15% fee (10% Steam + 5% game publisher)
  }

  // Label positions = centre of each condition's float zone, so they align with the marker
  const COND_LABELS: { ext: string; short: string; pos: number }[] = [
    { ext: 'Factory New',    short: 'FN', pos: 3.5  },  // centre of 0–7%
    { ext: 'Minimal Wear',  short: 'MW', pos: 11   },  // centre of 7–15%
    { ext: 'Field-Tested',  short: 'FT', pos: 26.5 },  // centre of 15–38%
    { ext: 'Well-Worn',     short: 'WW', pos: 41.5 },  // centre of 38–45%
    { ext: 'Battle-Scarred',short: 'BS', pos: 72.5 },  // centre of 45–100%
  ]

  let feeMode: 'buy' | 'sell' = 'buy'

  function applyFee(price: number, slug: string): number {
    if (feeMode === 'sell') return price * (SELL_FEE[slug] ?? 1)
    return price
  }

  const EXTERIOR_RANGES: Record<string, [number, number]> = {
    'Factory New':    [0, 0.07],
    'Minimal Wear':   [0.07, 0.15],
    'Field-Tested':   [0.15, 0.38],
    'Well-Worn':      [0.38, 0.45],
    'Battle-Scarred': [0.45, 1.0],
  }

  function floatToGrade(f: number): string {
    if (f < 0.07) return 'FN'
    if (f < 0.15) return 'MW'
    if (f < 0.38) return 'FT'
    if (f < 0.45) return 'WW'
    return 'BS'
  }

  function floatBar(f: number): string {
    return (f * 100).toFixed(1)
  }

  function exteriorRange(ext: string | null): [number, number] | null {
    if (!ext) return null
    return EXTERIOR_RANGES[ext] ?? null
  }

  async function search() {
    loading = true
    searched = true
    pushUrlParams()
    const params = new URLSearchParams({ q: query, currency, limit: '48' })
    if (minPrice) params.set('price_min', minPrice)
    if (maxPrice) params.set('price_max', maxPrice)
    if (minFloat) params.set('float_min', minFloat)
    if (maxFloat) params.set('float_max', maxFloat)

    const res = await fetch(`/api/skins?${params}`)
    const data = await res.json()
    skins = data.skins
    total = data.total
    loading = false
  }

  function onQueryInput() {
    clearTimeout(debounceTimer)
    debounceTimer = setTimeout(search, 350)
  }

  function formatPrice(n: number): string {
    return `£${n.toFixed(2)}`
  }

  function formatDate(d: string): string {
    return new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  }

  onMount(() => {
    search()
  })
</script>

<svelte:head>
  <title>CS2 Price Index</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link href="https://fonts.googleapis.com/css2?family=Rajdhani:wght@400;500;600;700&family=DM+Mono:wght@400;500&display=swap" rel="stylesheet">
</svelte:head>

<div class="app">
  <!-- Header -->
  <header>
    <div class="header-inner">
      <div class="logo">
        <span class="logo-mark">⬡</span>
        <span class="logo-text">CS2<em>Price</em></span>
      </div>
      <div class="stats">
        <div class="stat">
          <span class="stat-value">{Number(data.stats.total_skins).toLocaleString()}</span>
          <span class="stat-label">skins</span>
        </div>
        <div class="stat-divider"></div>
        <div class="stat">
          <span class="stat-value">{Number(data.stats.total_listings).toLocaleString()}</span>
          <span class="stat-label">listings</span>
        </div>
        <div class="stat-divider"></div>
        <div class="stat">
          <span class="stat-value">
            {data.stats.last_updated ? formatDate(data.stats.last_updated) : '—'}
          </span>
          <span class="stat-label">updated</span>
        </div>
      </div>
    </div>
  </header>

  <!-- Search bar -->
  <section class="search-section">
    <div class="search-wrap">
      <div class="search-row">
        <div class="search-field">
          <span class="search-icon">⌕</span>
          <input
            type="text"
            bind:value={query}
            on:input={onQueryInput}
            placeholder="Search skins, weapons, stickers..."
            class="search-input"
            autocomplete="off"
          />
        </div>
      </div>

      <div class="filters-row">
        <div class="filter-group">
          <label>Price (£)</label>
          <div class="range-inputs">
            <input type="number" bind:value={minPrice} on:change={search} placeholder="Min" class="range-input" min="0" />
            <span>–</span>
            <input type="number" bind:value={maxPrice} on:change={search} placeholder="Max" class="range-input" min="0" />
          </div>
        </div>
        <div class="filter-group">
          <label>Float value</label>
          <div class="range-inputs">
            <input type="number" bind:value={minFloat} on:change={search} placeholder="0.00" class="range-input" min="0" max="1" step="0.01" />
            <span>–</span>
            <input type="number" bind:value={maxFloat} on:change={search} placeholder="1.00" class="range-input" min="0" max="1" step="0.01" />
          </div>
        </div>
        <div class="fee-toggle">
          <button class="fee-btn" class:fee-btn--active={feeMode === 'buy'} on:click={() => feeMode = 'buy'}>Buyer</button>
          <button class="fee-btn" class:fee-btn--active={feeMode === 'sell'} on:click={() => feeMode = 'sell'}>Seller</button>
        </div>

        {#if searched}
          <div class="results-count">
            {#if loading}
              <span class="loading-dot"></span>
            {:else}
              <span>{total.toLocaleString()} results</span>
            {/if}
          </div>
        {/if}
      </div>
    </div>
  </section>

  <!-- Results grid -->
  <main class="results">
    {#if loading}
      <div class="loading-grid">
        {#each Array(12) as _}
          <div class="skin-card skeleton"></div>
        {/each}
      </div>
    {:else if skins.length === 0 && searched}
      <div class="empty">
        <span class="empty-icon">◈</span>
        <p>No skins found matching your filters</p>
      </div>
    {:else}
      <div class="skins-grid">
        {#each skins as skin}
          {@const cheapestEntry = Object.entries(skin.marketplaces).sort((a,b) => a[1].price_display - b[1].price_display)[0]}
          <div
            class="skin-card"
            style="--rarity: {rarityColors[skin.rarity ?? ''] ?? '#888'}"
          >
            <div class="card-top">
              <div class="rarity-bar"></div>
              <div class="card-meta">
                {#if skin.stattrak}
                  <span class="badge stattrak">ST™</span>
                {/if}
                {#if skin.exterior}
                  <span class="badge exterior">{skin.exterior.replace('Factory New','FN').replace('Minimal Wear','MW').replace('Field-Tested','FT').replace('Well-Worn','WW').replace('Battle-Scarred','BS')}</span>
                {/if}
              </div>
            </div>

            {#if skin.image_url}
              <div class="card-image">
                <img src={skin.image_url} alt={skin.skin_name ?? skin.market_hash_name} loading="lazy" />
              </div>
            {/if}

            <div class="card-body">
              <div class="skin-name">
                {#if skin.weapon_type}
                  <span class="weapon">{skin.weapon_type}</span>
                {/if}
                <span class="name">{skin.skin_name ?? skin.market_hash_name}</span>
              </div>

              <div class="avg-price">
                <span class="avg-label">avg</span>
                {formatPrice(skin.avg_price_display)}
              </div>

              <div class="mp-prices">
                {#each MARKETPLACE_ORDER as mp}
                  {@const mpData = skin.marketplaces[mp.slug]}
                  {@const href = mpData?.listing_url ?? mp.fallback?.(skin.market_hash_name) ?? null}
                  {@const skinportPrice = skin.marketplaces['skinport']?.price_usd ?? null}
                  {@const discount = (mp.slug !== 'skinport' && mp.slug !== 'steam' && mpData && skinportPrice)
                    ? ((mpData.price_usd - skinportPrice) / skinportPrice) * 100
                    : null}
                  {#if href}
                    <a
                      {href}
                      target="_blank"
                      rel="noopener noreferrer"
                      class="mp-row"
                      class:mp-row--search={!mpData}
                    >
                      <span class="mp-name">{mp.name}</span>
                      {#if mpData}
                        <span class="mp-price">{formatPrice(applyFee(mpData.price_display, mp.slug))}</span>
                        {#if discount !== null}
                          <span class="mp-discount" class:cheaper={discount < 0} class:pricier={discount > 0}>
                            {discount > 0 ? '+' : ''}{discount.toFixed(0)}%
                          </span>
                        {/if}
                        {#if mpData.float_value !== null}
                          <span class="mp-float">{mpData.float_value.toFixed(4)}</span>
                        {/if}
                      {:else}
                        <span class="mp-price mp-na">—</span>
                        <span class="mp-search-hint">search ↗</span>
                      {/if}
                    </a>
                  {:else if mpData}
                    <a
                      href={mpData.listing_url ?? '#'}
                      target="_blank"
                      rel="noopener noreferrer"
                      class="mp-row"
                    >
                      <span class="mp-name">{mp.name}</span>
                      <span class="mp-price">{formatPrice(applyFee(mpData.price_display, mp.slug))}</span>
                    </a>
                  {/if}
                {/each}
              </div>

              {#if skin.exterior || skin.float_value !== null}
                {@const range = exteriorRange(skin.exterior)}
                {@const indicatorPos = skin.float_value !== null
                  ? skin.float_value
                  : (range ? (range[0] + range[1]) / 2 : null)}
                <div class="float-section">
                  <div class="float-bar-wrap">
                    <div class="float-bar">
                      {#if range}
                        <div class="float-zone" style="left: {range[0] * 100}%; width: {(range[1] - range[0]) * 100}%"></div>
                      {/if}
                      {#if indicatorPos !== null}
                        <div
                          class="float-indicator"
                          class:float-indicator--approx={skin.float_value === null}
                          style="left: {floatBar(indicatorPos)}%"
                        ></div>
                      {/if}
                    </div>
                    <div class="float-labels">
                      {#each COND_LABELS as lbl}
                        <span
                          style="left: {lbl.pos}%"
                          class:float-label--active={skin.exterior === lbl.ext}
                        >{lbl.short}</span>
                      {/each}
                    </div>
                  </div>
                  <div class="float-value">
                    {#if skin.float_value !== null}
                      <span class="float-grade">{floatToGrade(skin.float_value)}</span>
                      <span class="float-num">{skin.float_value.toFixed(10)}</span>
                    {:else if skin.exterior}
                      <span class="float-grade">{skin.exterior.replace('Factory New','FN').replace('Minimal Wear','MW').replace('Field-Tested','FT').replace('Well-Worn','WW').replace('Battle-Scarred','BS')}</span>
                      <span class="float-num float-na">no float data</span>
                    {/if}
                  </div>
                </div>
              {/if}
            </div>

            <div class="card-footer">
              <span class="updated">Updated {formatDate(skin.fetched_at)}</span>
              {#if cheapestEntry}
                <a href={cheapestEntry[1].listing_url ?? '#'} target="_blank" rel="noopener noreferrer" class="ext-link">↗</a>
              {/if}
            </div>
          </div>
        {/each}
      </div>
    {/if}
  </main>
</div>

<style>
  :global(*, *::before, *::after) { box-sizing: border-box; margin: 0; padding: 0; }
  :global(body) {
    background: #0a0c0f;
    color: #c8cdd6;
    font-family: 'Rajdhani', sans-serif;
    min-height: 100vh;
  }

  .app { min-height: 100vh; display: flex; flex-direction: column; }

  /* Header */
  header {
    border-bottom: 1px solid #1e2530;
    background: #0d1017;
    position: sticky;
    top: 0;
    z-index: 100;
  }
  .header-inner {
    max-width: 1400px;
    margin: 0 auto;
    padding: 0 2rem;
    height: 56px;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .logo { display: flex; align-items: center; gap: 10px; }
  .logo-mark { color: #f0a000; font-size: 20px; }
  .logo-text {
    font-size: 22px;
    font-weight: 700;
    letter-spacing: 0.05em;
    color: #e8ecf0;
  }
  .logo-text em { color: #f0a000; font-style: normal; }

  .stats { display: flex; align-items: center; gap: 16px; }
  .stat { display: flex; flex-direction: column; align-items: flex-end; }
  .stat-value { font-family: 'DM Mono', monospace; font-size: 14px; color: #e8ecf0; line-height: 1; }
  .stat-label { font-size: 10px; color: #4a5568; text-transform: uppercase; letter-spacing: 0.1em; }
  .stat-divider { width: 1px; height: 28px; background: #1e2530; }

  /* Search */
  .search-section {
    background: #0d1017;
    border-bottom: 1px solid #1e2530;
    padding: 1.25rem 0;
  }
  .search-wrap {
    max-width: 1400px;
    margin: 0 auto;
    padding: 0 2rem;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .search-row { display: flex; gap: 12px; }
  .search-field {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 10px;
    background: #131820;
    border: 1px solid #1e2530;
    border-radius: 4px;
    padding: 0 14px;
    transition: border-color 0.15s;
  }
  .search-field:focus-within { border-color: #f0a000; }
  .search-icon { color: #4a5568; font-size: 20px; }
  .search-input {
    flex: 1;
    background: none;
    border: none;
    outline: none;
    color: #e8ecf0;
    font-family: 'Rajdhani', sans-serif;
    font-size: 16px;
    padding: 12px 0;
  }
  .search-input::placeholder { color: #3a4555; }
  .filters-row {
    display: flex;
    align-items: center;
    gap: 24px;
    flex-wrap: wrap;
  }
  .filter-group { display: flex; align-items: center; gap: 10px; }
  .filter-group label { font-size: 12px; color: #4a5568; text-transform: uppercase; letter-spacing: 0.08em; white-space: nowrap; }
  .range-inputs { display: flex; align-items: center; gap: 6px; color: #4a5568; }
  .range-input {
    width: 80px;
    background: #131820;
    border: 1px solid #1e2530;
    border-radius: 4px;
    color: #e8ecf0;
    font-family: 'DM Mono', monospace;
    font-size: 12px;
    padding: 6px 8px;
    outline: none;
  }
  .range-input:focus { border-color: #f0a000; }
  .range-input::placeholder { color: #3a4555; }

  .fee-toggle {
    display: flex;
    background: #131820;
    border: 1px solid #1e2530;
    border-radius: 4px;
    overflow: hidden;
  }
  .fee-btn {
    background: none;
    border: none;
    color: #4a5568;
    font-family: 'Rajdhani', sans-serif;
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    padding: 5px 12px;
    cursor: pointer;
    transition: color 0.12s, background 0.12s;
  }
  .fee-btn--active {
    background: #f0a000;
    color: #0a0c0f;
  }
  .fee-btn:not(.fee-btn--active):hover { color: #c8cdd6; }

  .results-count {
    margin-left: auto;
    font-size: 13px;
    color: #4a5568;
    font-family: 'DM Mono', monospace;
  }
  .loading-dot {
    display: inline-block;
    width: 6px; height: 6px;
    border-radius: 50%;
    background: #f0a000;
    animation: pulse 1s ease-in-out infinite;
  }
  @keyframes pulse { 0%, 100% { opacity: 0.3 } 50% { opacity: 1 } }

  /* Results */
  .results {
    flex: 1;
    max-width: 1400px;
    margin: 0 auto;
    width: 100%;
    padding: 2rem;
  }

  .skins-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
    gap: 12px;
  }

  .loading-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
    gap: 12px;
  }

  /* Card */
  .skin-card {
    background: #0d1017;
    border: 1px solid #1e2530;
    border-radius: 6px;
    display: flex;
    flex-direction: column;
    text-decoration: none;
    color: inherit;
    transition: border-color 0.15s, transform 0.15s;
    overflow: hidden;
    position: relative;
  }
  .skin-card:hover {
    border-color: var(--rarity, #f0a000);
    transform: translateY(-2px);
  }

  .card-top { padding: 10px 12px 0; }
  .card-image {
    display: flex;
    align-items: center;
    justify-content: center;
    background: #0c1015;
    padding: 8px 12px;
    min-height: 110px;
  }
  .card-image img {
    max-height: 100px;
    max-width: 100%;
    object-fit: contain;
    filter: drop-shadow(0 2px 8px rgba(0,0,0,0.6));
    transition: transform 0.15s;
  }
  .skin-card:hover .card-image img { transform: scale(1.05); }
  .rarity-bar {
    height: 2px;
    background: var(--rarity, #888);
    border-radius: 2px;
    margin-bottom: 10px;
    opacity: 0.7;
  }
  .card-meta { display: flex; gap: 6px; flex-wrap: wrap; }

  .badge {
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.05em;
    padding: 2px 6px;
    border-radius: 2px;
    text-transform: uppercase;
  }
  .badge.stattrak { background: #2a1800; color: #f0a000; border: 1px solid #3d2200; }
  .badge.exterior { background: #131820; color: #8899aa; border: 1px solid #1e2530; }
  .badge.marketplace { background: #0f1a14; color: #4caf79; border: 1px solid #1a3025; margin-left: auto; }

  .card-body { padding: 10px 12px; flex: 1; }

  .skin-name { margin-bottom: 8px; }
  .weapon { display: block; font-size: 11px; color: #4a5568; text-transform: uppercase; letter-spacing: 0.08em; }
  .name { font-size: 16px; font-weight: 600; color: #dde3ec; line-height: 1.2; }

  .avg-price {
    font-family: 'DM Mono', monospace;
    font-size: 22px;
    font-weight: 500;
    color: #f0a000;
    margin-bottom: 8px;
    display: flex;
    align-items: baseline;
    gap: 6px;
  }
  .avg-label {
    font-size: 10px;
    color: #4a5568;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    font-family: 'Rajdhani', sans-serif;
  }

  .mp-prices {
    display: flex;
    flex-direction: column;
    gap: 3px;
    margin-bottom: 8px;
  }
  .mp-row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 3px 6px;
    border-radius: 3px;
    background: #131820;
    border: 1px solid #1e2530;
    text-decoration: none;
    color: inherit;
    transition: border-color 0.12s;
  }
  .mp-row:hover { border-color: #f0a000; }
  .mp-name {
    font-size: 10px;
    color: #4a5568;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    min-width: 60px;
  }
  .mp-price {
    font-family: 'DM Mono', monospace;
    font-size: 12px;
    color: #c8cdd6;
    flex: 1;
  }
  .mp-float {
    font-family: 'DM Mono', monospace;
    font-size: 10px;
    color: #4a5568;
  }
  .mp-row--na { opacity: 0.4; cursor: default; }
  .mp-row--search { opacity: 0.55; }
  .mp-row--search:hover { opacity: 1; border-color: #f0a000; }
  .mp-na { color: #3a4555 !important; }
  .mp-search-hint {
    font-size: 10px;
    color: #3a4555;
    margin-left: auto;
    font-family: 'DM Mono', monospace;
    letter-spacing: 0.03em;
  }
  .mp-row--search:hover .mp-search-hint { color: #f0a000; }
  .float-na { color: #3a4555 !important; font-style: italic; }
  .mp-discount {
    font-family: 'DM Mono', monospace;
    font-size: 10px;
    font-weight: 600;
    padding: 1px 4px;
    border-radius: 3px;
    color: #6b7280;
    background: #1a2030;
  }
  .mp-discount.cheaper { color: #4ade80; background: #0a2010; }
  .mp-discount.pricier { color: #f87171; background: #200a0a; }

  /* Float bar */
  .float-section { margin-top: 8px; }
  .float-bar-wrap { margin-bottom: 4px; }
  .float-bar {
    height: 4px;
    background: linear-gradient(to right, #4caf79, #8bc34a, #ffeb3b, #ff9800, #f44336);
    border-radius: 2px;
    position: relative;
    margin-bottom: 3px;
  }
  .float-zone {
    position: absolute;
    top: 0;
    height: 100%;
    background: rgba(255,255,255,0.18);
    border-radius: 2px;
  }
  .float-indicator {
    position: absolute;
    top: -3px;
    width: 2px;
    height: 10px;
    background: #fff;
    border-radius: 1px;
    transform: translateX(-50%);
    box-shadow: 0 0 4px rgba(255,255,255,0.5);
  }
  .float-indicator--approx {
    background: rgba(255,255,255,0.45);
    box-shadow: none;
    border-radius: 1px;
  }
  .float-labels {
    position: relative;
    height: 14px;
  }
  .float-labels span {
    position: absolute;
    transform: translateX(-50%);
    font-size: 9px;
    color: #3a4555;
    letter-spacing: 0.05em;
    line-height: 14px;
  }
  .float-label--active {
    color: #c8cdd6 !important;
    font-weight: 700;
  }
  .float-value {
    display: flex;
    align-items: baseline;
    gap: 8px;
    margin-top: 4px;
  }
  .float-grade {
    font-size: 11px;
    font-weight: 700;
    color: #8899aa;
    letter-spacing: 0.05em;
  }
  .float-num {
    font-family: 'DM Mono', monospace;
    font-size: 11px;
    color: #3a4555;
  }

  .card-footer {
    padding: 8px 12px;
    border-top: 1px solid #131820;
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .updated { font-size: 11px; color: #3a4555; font-family: 'DM Mono', monospace; }
  .ext-link { font-size: 14px; color: #3a4555; transition: color 0.15s; }
  .skin-card:hover .ext-link { color: #f0a000; }

  /* Skeleton */
  .skeleton {
    height: 200px;
    background: linear-gradient(90deg, #0d1017 25%, #131820 50%, #0d1017 75%);
    background-size: 200% 100%;
    animation: shimmer 1.5s infinite;
  }
  @keyframes shimmer { 0% { background-position: 200% 0 } 100% { background-position: -200% 0 } }

  /* Empty */
  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 6rem;
    gap: 16px;
    color: #3a4555;
  }
  .empty-icon { font-size: 48px; }
  .empty p { font-size: 16px; }

  /* Responsive */
  @media (max-width: 640px) {
    .stats { display: none; }
    .filters-row { flex-direction: column; align-items: flex-start; }
    .results { padding: 1rem; }
    .skins-grid { grid-template-columns: 1fr; }
  }
</style>
