/* ── TypeScript interfaces mirroring Django REST API ── */

// Solo el tipo: el catálogo de paths SVG no debe entrar con él a los Server Components.
import type { RegionCode } from './chile-regions';

export interface Platform {
    /** Idéntico a `slug`: el backend los mantiene iguales por catálogo. La
     *  serie de `min_price_history` se indexa por este campo. */
    name: string;
    id: number;
    slug: string;
    /** Abreviatura: "PS5", "Switch", "Windows". Para el nombre completo, ver
     *  `PLATFORM_LONG_LABELS` o el `long_name` que publica la API. */
    display_name: string;
    long_name?: string;
    /** Marca por la que se agrupa el menú: playstation | xbox | nintendo | pc. */
    family?: string;
    /** Orden de negocio (familia y generación), no alfabético. */
    order?: number;
    game_count?: number;
}

/**
 * El nombre LARGO de una consola: el que se lee de corrido.
 *
 * `display_name` es el abreviado ("NS", "Win", "XSeries") y no sirve para un
 * título ni para una frase — "Juegos de Win baratos en Chile" no lo lee nadie.
 * Todo lo que sea texto corrido, metadata o dato estructurado pasa por aquí; el
 * abreviado se queda para las insignias y los selectores estrechos.
 *
 * El fallback cubre a un backend anterior a `long_name`, que no lo publicaba.
 *
 * Vive en este módulo, y no en el catálogo de `platforms.ts`, porque lo usan
 * Server Components y páginas que no necesitan nada más: importar el catálogo
 * arrastraría con él los iconos de las 17 consolas.
 */
export function platformLongName(platform: Platform): string {
    return platform.long_name || platform.display_name;
}

export type SellerLocation = 'international' | 'national' | 'digital' | RegionCode;

export interface Seller {
    id: number;
    name: string;
    url: string;
    logo: string | null;
    favicon?: string;
    description?: string;  // only present on the store detail response
    addresses?: SellerAddress[]; // only present on the store detail response
    game_count?: number;
    /** Dónde está la tienda física: `international` (importación), `national`
     *  (opera en muchas regiones), `digital` (sin tienda física: vende
     *  descargas) o el código de una región (`CL-BI`). Solo
     *  informativo y para filtrar: no decide si se cobra envío, eso lo dice
     *  shipping_cost. */
    location: SellerLocation;
    /** Derivado de `location === 'international'`; el backend lo sigue
     *  publicando para clientes anteriores a la ubicación de tienda. */
    is_international: boolean;
    /** Envío promedio que se suma al precio de lista de sus productos.
     *  "0.00" = envío gratis o incluido. */
    shipping_cost: string;
    /** Convenio activo con esta tienda. Interruptor maestro: si es `false`,
     *  ignorar coupon_code/coupon_discount_percent aunque vengan cargados. */
    has_agreement: boolean;
    /** Código de cupón del convenio. Vacío si no hay uno cargado. */
    coupon_code: string;
    /** Descuento del cupón en %, ej. 5 = 5%. `null` si no hay cupón. Se aplica
     *  sobre el precio de LISTA de la oferta (antes de envío), en el carrito
     *  de la tienda externa. */
    coupon_discount_percent: number | null;
}

export interface SellerAddress {
    id: number;
    label: string;
    address: string;
}

/** Seller con convenio y cupón realmente aplicables (no solo cargados):
 *  `has_agreement` apagado ignora el resto aunque tenga datos. */
export function activeCoupon(
    seller: Pick<Seller, 'has_agreement' | 'coupon_code' | 'coupon_discount_percent'>,
): { code: string; percent: number } | null {
    if (!seller.has_agreement || !seller.coupon_code) return null;
    if (!seller.coupon_discount_percent || seller.coupon_discount_percent <= 0) return null;
    return { code: seller.coupon_code, percent: seller.coupon_discount_percent };
}

/** ¿La oferta es de una tienda afiliada a PIO? Tiene link de afiliado propio o
 *  su tienda da un cupón de convenio activo. Misma regla que
 *  `recommendations.AFFILIATE_OFFER_Q` del backend (la que decide
 *  `min_price_is_affiliate` y los Destacados): si una cambia, la otra también. */
export function isAffiliateOffer(p: Pick<Product, 'affiliate_url' | 'seller' | 'is_affiliate'>): boolean {
    return Boolean(p.is_affiliate ?? p.affiliate_url) || activeCoupon(p.seller) !== null;
}

export interface PriceHistory {
    id: number;
    product: number;
    price: string;       // Decimal comes as string from DRF
    timestamp: string;   // ISO date-time
}

/** Un punto de la serie del precio mínimo por consola.
 *  price = null marca "sin stock": el gráfico corta la línea en vez de
 *  interpolar sobre el hueco. */
export interface MinPricePoint {
    price: string | null;
    timestamp: string;
}

/** {[Platform.name]: {[condición]: puntos}}. La condición "" es la serie
 *  agregada (mínimo entre nuevo/usado/digital). Orden: del más reciente al
 *  más antiguo, igual que PriceHistory. */
export type MinPriceHistory = Record<string, Record<string, MinPricePoint[]>>;

/** `console` es el modelo de consola (se reporta su imagen); sus ofertas son
 *  productos y viajan como `product`. */
export type ReportTargetType = 'game' | 'product' | 'console';
export type ReportReason =
    | 'image_not_official' | 'image_wrong_game' | 'image_not_loading' | 'image_low_quality'
    | 'price_incorrect' | 'game_incorrect' | 'out_of_stock' | 'console_incorrect'
    | 'configuration_incorrect';

export interface ReportDisplayContext {
    image_url?: string;
    platform?: string;
    displayed_price?: string | null;
}

export interface IssueReport {
    id: number;
    target_type: ReportTargetType;
    target_id: number;
    target_name: string;
    reason: ReportReason;
    game: number | null;
    product: number | null;
    console?: number | null;
    snapshot: {
        game_name?: string;
        console_name?: string;
        configuration?: string;
        image_url?: string;
        title?: string;
        seller?: string;
        platform?: string;
        platform_label?: string;
        url?: string;
        price?: string | null;
    };
    context: ReportDisplayContext;
    reviewed: boolean;
    created_at: string;
}

export interface Product {
    id: number;
    category?: 'game' | 'console';
    configuration?: number | null;
    title: string;
    platform: Platform;
    url: string;
    /** Link de afiliado (opcional). Cuando existe, reemplaza a `url` como
     *  destino de los botones "Ir a la Tienda" / "Ver en Tienda". */
    affiliate_url: string;
    /** Public SSR payload preserves affiliation without exposing the URL. */
    is_affiliate?: boolean;
    image: string | null;
    seller: Seller;
    /** `store` es compra en tienda oficial y `key` un código de canje. */
    condition: 'new' | 'used' | 'store' | 'key';
    game: number | null;
    /** Precio EFECTIVO: lista + envío de la tienda. Es el que se muestra, se
     *  ordena y se compara en toda la plataforma. */
    current_price: string | null;
    /** Precio de lista, sin envío. Solo para el desglose del ícono de info. */
    base_price: string | null;
    /** Envío que aporta esta oferta. "0.00" en digitales y en tiendas sin
     *  despacho; null cuando la oferta no tiene precio. */
    shipping_cost: string | null;
    rating: string | null;
    /** `false` cuando la oferta dejo de escrapearse (delisted): se sigue
     *  mostrando en la ficha, pero grisada y sin pesar en el precio/orden. */
    in_stock: boolean;
}

export interface Genre {
    id: number;
    name: string;
    slug: string;
    game_count?: number;
}

/** Franquicia curada a mano en el admin (p. ej. "The Legend of Zelda"),
 *  para la sección de sagas del home y `/sagas`. */
export interface Saga {
    id: number;
    name: string;
    slug: string;
    logo: string;
    /** Ancho del logo en px (el alto sale de la proporción). Opcional: una
     *  respuesta cacheada de antes del campo no lo trae. */
    logo_width?: number;
    game_count: number;
    /** Promedio de `Game.rating` de los juegos de la saga (0-10); `null` si
     *  ninguno tiene calificación todavía. */
    avg_rating: number | null;
    /** Hasta 4 URLs de portada de juegos de la saga, para las miniaturas de
     *  la tarjeta de `/sagas`. Puede traer menos de 4 (o ninguna). */
    game_covers: string[];
}

/** La saga + su descripción y destacados, para `/saga/<slug>`. El listado
 *  completo de juegos NO viaja acá: sale de `getGames({ saga: slug })`, que
 *  filtra visibilidad y anota precio igual que la galería normal. */
export interface SagaDetail extends Saga {
    description: string;
    featured_games: Game[];
}

export interface GameFacets {
    platforms: Record<number, number>;
    genres: Record<number, number>;
    sellers: Record<number, number>;
}

export type GameRatingSource =
    | 'metacritic'
    | 'igdb'
    | 'steam';

/** Calificación externa individual incluida únicamente en el detalle. */
export interface GameRating {
    source: GameRatingSource;
    score: string;
    scale: number;
    count: number | null;
    label: string;
    url: string;
    fetched_at: string;
}

export interface PriceStatPoint {
    price: string;
    date: string;
    platform: string;
    seller: { id: number; name: string } | null;
}

export interface ConditionRange {
    min: string;
    max: string;
    offers: number;
}

/** Cifras deterministas del precio, calculadas por el backend (`price_stats`
 *  del detalle). Las fechas son ISO `YYYY-MM-DD` y `platform` es un slug. */
export interface PriceStats {
    all_time_min: PriceStatPoint | null;
    avg_180d: string | null;
    price_30d_ago: string | null;
    change_30d: { abs: string; pct: number } | null;
    is_all_time_low: boolean;
    days_since_last_change: number | null;
    in_stock_offers: number;
    in_stock_sellers: number;
    platforms_in_stock: string[];
    by_condition: Partial<Record<'new' | 'used' | 'digital', ConditionRange>>;
}

export interface Game {
    id: number;
    name: string;
    /** Trozo legible de la URL de la ficha (`/juego/<slug>-<id>`). Lo deriva el
     *  backend del nombre; el id sigue mandando y un slug viejo redirige. */
    slug: string;
    description: string | null;
    developer: string;
    release_date: string | null;
    platforms: Platform[];
    genres?: Genre[];
    image: string | null;
    /** true = portada fija puesta a mano; false = derivada del producto más
     *  barato (y por tanto recalculable en cliente al cambiar de filtro).
     *  Solo lo envía el detalle: la galería resuelve la portada en el servidor. */
    image_is_custom?: boolean;
    rating: string | null;
    /** Desglose por fuente; cada valor conserva su escala original. */
    ratings?: GameRating[];
    /** Precio EFECTIVO de la mejor oferta: lista + envío de su tienda. */
    min_price: string | null;
    /** Desglose de min_price. Viaja en la galería porque la tarjeta se
     *  renderiza sin los productos del juego: sin esto no tendría cómo saber
     *  que la cifra lleva despacho incluido. */
    min_price_base: string | null;
    min_price_shipping: string | null;
    /** Tienda que tiene esa mejor oferta. Sale del MISMO producto que fija
     *  min_price, así que el precio y el "dónde se consigue" no pueden
     *  discrepar. null cuando el juego no tiene ninguna oferta con precio.
     *  Trae también sus campos de cupón (min_price ya viene descontado si
     *  aplica; estos son para que la tarjeta pueda mostrar el ícono/desglose
     *  sin cargar el producto completo). */
    min_price_seller?: Pick<
        Seller, 'id' | 'name' | 'has_agreement' | 'coupon_code' | 'coupon_discount_percent'
    > | null;
    /** Condición de la MISMA oferta que fija `min_price`, en el vocabulario de
     *  almacenamiento. Opcional: un backend anterior no lo manda y la tarjeta
     *  simplemente no pinta el 💾. */
    min_price_condition?: Product['condition'] | null;
    /** Slug de la consola de esa MISMA oferta. La tarjeta abre la ficha en
     *  ella, para que la ficha muestre primero el precio de la tarjeta. */
    min_price_platform?: string | null;
    /** Si esa MISMA oferta es de una tienda afiliada (ver `isAffiliateOffer`).
     *  Solo lo pinta la marca 💸 de admin. Opcional: un backend anterior no lo
     *  manda. */
    min_price_is_affiliate?: boolean;
    /** Cuándo se registró por última vez ese precio. Es la señal de frescura:
     *  alimenta el priceValidUntil del dato estructurado y el "precio
     *  actualizado el …" que se muestra y se cita. */
    price_updated_at?: string | null;
    /** Historial del precio mínimo por consola y condición. Solo lo envía el
     *  detalle, acotado a los últimos meses. */
    min_price_history?: MinPriceHistory;
    /** Aggregate series remain in SSR; fetch full graph dimensions separately. */
    history_deferred?: boolean;
    /** Resumen numérico del precio. `null` si el juego no tiene ofertas ni historial. */
    price_stats?: PriceStats | null;
    /** El backend decide si la ficha se indexa; el cliente solo lo respeta. */
    seo_index?: boolean;
    /** La misma serie excluyendo las tiendas internacionales. Viene vacía
     *  cuando el juego no tiene ninguna oferta importada: ahí sería idéntica a
     *  la agregada y el backend no la guarda. */
    min_price_history_national?: MinPriceHistory;
    /** «En oferta»: el juego lleva la etiqueta de rebaja «↓N% (i)», o sea
     *  tiene una oferta del día (`DailyDeal`, última fecha) que pasa los
     *  filtros de la consulta; en la ficha, cualquiera del juego. No es «bajó
     *  respecto del precio anterior», que era casi todo el catálogo. */
    on_sale: boolean;
    /** La mejor oferta del día del juego entre las que pasan los filtros de la
     *  consulta (consola, condición, ubicación de la tienda). Solo viaja con
     *  `?deals=1` (/ofertas) u `?on_sale=1` («En oferta» de las galerías): sin
     *  ellos la clave no existe y no cuesta consultas. */
    deal?: DealOffer | null;
    products?: Product[];
    /** Texto de la tarjeta si el juego sale en "Juegos Destacados". Qué
     *  juegos salen lo decide el ranking del backend, no un flag editable. */
    featured_description?: string | null;
    /** Sagas del juego y si está destacado en cada una. Solo en el detalle.
     *  `logo`/`logo_width` alcanzan para pintar `SagaLogo` sin pedir la saga
     *  aparte. */
    sagas?: {
        id: number; slug: string; name: string;
        logo: string; logo_width?: number;
        is_featured: boolean;
    }[];
}

export interface Post {
    id: number;
    title: string;
    category: 'news' | 'update' | 'deals' | 'community' | 'gaming';
    description: string;
    image: string;
    published_date: string;
    /** Opcionales para tolerar un backend anterior al campo: sin `slug` la URL
     *  cae a `/blog/<id>` y sin `updated_at` se usa `published_date`. */
    slug?: string;
    updated_at?: string;
}

export type PostPayload = Pick<Post, 'title' | 'category' | 'description' | 'image'>;

export interface Contact {
    id: number;
    name: string;
    email: string;
    message: string;
    created_at: string;
}

/* ── Analítica (solo staff) ──
   Espejo de analytics/serializers.py. Todas las cifras vienen de las tablas de
   agregado diario, nunca de los eventos en crudo. */

export interface DailyTraffic {
    date: string;
    /**
     * Navegadores distintos ese día. NO son personas: agrupa por sesión, así
     * que el mismo humano en el móvil y en el escritorio cuenta dos veces, y
     * quien navega sin aceptar la cookie solo se distingue por IP + navegador.
     */
    sessions: number;
    /** Los que sí aceptaron la cookie: personas, y se sabe si vuelven. */
    visitors_known: number;
    visitors_new: number;
    visitors_returning: number;
    visits: number;
    page_views: number;
    events: number;
    bounces: number;
    bounce_rate: number;
    avg_visit_seconds: number;
    desktop_visits: number;
    mobile_visits: number;
    tablet_visits: number;
}

export interface DailyFunnel {
    date: string;
    game_clicks: number;
    game_views: number;
    offer_clicks: number;
    searches: number;
    game_saves: number;
    view_to_offer_rate: number;
}

export interface GameStat {
    game: number | null;
    name: string;
    views: number;
    clicks: number;
    offer_clicks: number;
    saves: number;
}

export interface SellerStat {
    seller: number | null;
    name: string;
    offer_clicks: number;
}

export interface GameClickWindow {
    game_clicks: number;
    offer_clicks: number;
    conversion_rate: number;
}

export interface ProductClickCounts {
    today: number;
    last_7d: number;
    last_30d: number;
}

export interface GameClickStats {
    game_id: number;
    today: GameClickWindow;
    last_7d: GameClickWindow;
    last_30d: GameClickWindow;
    products: Record<string, ProductClickCounts>;
}

export interface SearchStat {
    query: string;
    searches: number;
    avg_results: number | null;
}

export interface RetentionCohortRow {
    cohort_week: string;
    week_offset: number;
    visitors: number;
    cohort_size: number;
    rate: number;
}

export interface AnalyticsPeriod {
    sessions: number;
    visitors_known: number;
    visitors_new: number;
    visits: number;
    page_views: number;
    events: number;
    included_scraper_events: number;
    scraper_details_missing: number;
    /** Salidas automatizadas que el filtro dejó fuera; 0 con los scrapers incluidos. */
    excluded_scraper_events?: number;
    bounces: number;
    bounce_rate: number;
    avg_visit_seconds: number;
    game_views: number;
    offer_clicks: number;
    searches: number;
    view_to_offer_rate: number;
}

export interface AnalyticsSummary {
    start: string;
    end: string;
    current: AnalyticsPeriod;
    previous: AnalyticsPeriod;
    /** Siempre `true`: el backend reagrega el día en curso al servir el panel. */
    rollup_ran_today: boolean;
    /**
     * Qué % de la audiencia cubren las métricas de comportamiento. `visits`,
     * rebote, duración, dispositivo y retención solo existen para quien aceptó
     * la cookie; el resto de cifras cubre a todo el mundo. Sin esto el panel
     * ponía un rebote calculado sobre un cuarto de la gente al lado de un
     * total calculado sobre toda.
     */
    known_coverage: number;
}

export interface TrafficReport {
    start: string;
    end: string;
    series: DailyTraffic[];
    totals: {
        sessions: number;
        visitors_new: number;
        visits: number;
        page_views: number;
        events: number;
        avg_visit_seconds: number;
    };
}

export interface FunnelReport {
    start: string;
    end: string;
    series: DailyFunnel[];
    totals: {
        game_clicks: number;
        game_views: number;
        offer_clicks: number;
        searches: number;
        game_saves: number;
        view_to_offer_rate: number;
    };
    top_games: GameStat[];
    top_sellers: SellerStat[];
    /** Salidas a redes sociales desde el footer, de más a menos clicada. */
    socials: SocialStat[];
}

export interface SocialStat {
    /** Clave de `siteConfig.social`: instagram, tiktok, twitter… */
    network: string;
    clicks: number;
}

/** Canal de llegada. Espejo de `analytics.attribution.Channel`; `''` son las
    sesiones anteriores a que se midiera el origen. */
export type TrafficChannel =
    | 'google_ads' | 'meta_ads' | 'tiktok_ads' | 'other_paid'
    | 'google_organic' | 'search_other'
    | 'instagram' | 'facebook' | 'tiktok' | 'youtube' | 'x' | 'whatsapp'
    | 'ai' | 'email' | 'referral' | 'direct' | '';

export interface SourceMetrics {
    sessions: number;
    page_views: number;
    game_views: number;
    offer_clicks: number;
    store_clicks: number;
    /** (offer_clicks + store_clicks) / sessions, en %. */
    conversion_rate: number;
    sessions_with_game_view: number | null;
    sessions_with_exit: number | null;
    session_game_view_rate: number | null;
    session_exit_rate: number | null;
    /** False when any historical row has not been backfilled. */
    funnel_complete: boolean;
}

export interface ChannelStat extends SourceMetrics {
    channel: TrafficChannel;
    label: string;
}

export interface SourceStat extends SourceMetrics {
    channel: TrafficChannel;
    /** `utm_source` o, sin etiqueta, el host del referrer. */
    source: string;
}

export interface CampaignStat extends SourceStat {
    medium: string;
    campaign: string;
}

export interface SourcesReport {
    start: string;
    end: string;
    totals: SourceMetrics;
    channels: ChannelStat[];
    top_sources: SourceStat[];
    campaigns: CampaignStat[];
    series: { date: string; channel: TrafficChannel; sessions: number }[];
    automation?: {
        total: number;
        offer_clicks: number;
        store_clicks: number;
        missing_detail: number;
    } | null;
}

export interface SearchReport {
    start: string;
    end: string;
    top_queries: SearchStat[];
    /** Lo que se buscó y no se encontró: la lista de la compra del catálogo. */
    zero_results: SearchStat[];
}

export interface ActivityCell {
    /** 0 = lunes, 6 = domingo (como `date.weekday()` de Python). */
    weekday: number;
    /** Hora local del sitio (ver `ActivityReport.timezone`), 0-23. */
    hour: number;
    events: number;
    sessions: number;
    /** Media por ocurrencia de ese día en el rango: hace comparables los días. */
    avg_events: number;
}

export interface ActivityReport {
    start: string;
    end: string;
    /** Zona en la que están expresadas las horas. Sin rotularla, un «pico a las
     *  21» no significa nada. */
    timezone: string;
    /** Siempre 7×24 celdas, incluidas las vacías. */
    matrix: ActivityCell[];
    max_events: number;
    by_hour: { hour: number; events: number }[];
    by_weekday: { weekday: number; events: number }[];
    /** `null` cuando no hay actividad: no se anuncia una hora punta inventada. */
    peak: ActivityCell | null;
}

export interface RetentionReport {
    first_cohort: string;
    cohorts: RetentionCohortRow[];
}

/* ── Rendimiento percibido (RUM) ── */

/** Percentiles de un día, o de un rango. `page_path: ""` = todo el sitio. */
export interface PagePerfRow {
    page_path: string;
    samples: number;
    date?: string;
    lcp_p50: number | null;
    lcp_p75: number | null;
    lcp_p95: number | null;
    ttfb_p50: number | null;
    ttfb_p75: number | null;
    ttfb_p95: number | null;
    load_p50: number | null;
    load_p75: number | null;
    load_p95: number | null;
    server_p50: number | null;
    server_p75: number | null;
    server_p95: number | null;
    inp_p75: number | null;
    fcp_p75: number | null;
    cls_p75: number | null;
    good_lcp: number;
    poor_lcp: number;
    good_lcp_rate?: number;
    poor_lcp_rate?: number;
}

export interface PerformanceReport {
    start: string;
    end: string;
    /** Solo la fila global de cada día: es el único p75 componible en el tiempo. */
    series: PagePerfRow[];
    totals: PagePerfRow | { samples: number };
    /** Excluye la fila global; ordenado de peor a mejor. */
    by_path: PagePerfRow[];
    /** Días de historial en crudo que hay realmente. */
    raw_window_days: number;
    /** `true` si se pidió un rango mayor del que existe en crudo. */
    truncated: boolean;
}

export interface CatalogFilterPerformanceReport {
    days: number;
    rows: {
        surface: 'search' | 'landing' | 'deals';
        phase: 'results' | 'facets';
        samples: number;
        failures: number;
        p50: number | null;
        p75: number | null;
        p95: number | null;
    }[];
}

/** Una carga concreta, con todo su detalle. Lo que se mira para un caso suelto. */
export interface PageLoadDetail {
    id: number;
    created_at: string;
    page_path: string;
    request_id: string;
    nav_type: string;
    cache_state: string;
    dns_ms: number | null;
    tcp_ms: number | null;
    tls_ms: number | null;
    request_ms: number | null;
    response_ms: number | null;
    ttfb_ms: number | null;
    dom_interactive_ms: number | null;
    dom_content_loaded_ms: number | null;
    load_event_ms: number | null;
    fcp_ms: number | null;
    lcp_ms: number | null;
    inp_ms: number | null;
    cls: number | null;
    server_ms: number | null;
    server_db_ms: number | null;
    server_slowest_ms?: number | null;
    server_queries: number | null;
    api_calls: number | null;
    server_view: string;
    device_type: string;
    connection_type: string;
    country: string;
    session_id: string;
    lcp_rating: string;
    network_ms: number | null;
    /** TTFB menos lo que fue Django: el render de Next. Derivado. */
    frontend_ms: number | null;
    client_render_ms: number | null;
}

export interface SlowestReport {
    start: string;
    end: string;
    metric: string;
    results: PageLoadDetail[];
}

/* ── Paginated response wrapper ── */
export interface PaginatedResponse<T> {
    count: number;
    next: string | null;
    previous: string | null;
    results: T[];
}

/* ── Estadísticas públicas (página /scrap) ── */
export interface PlatformMatrixRow {
    slug: string;
    long_name: string;
    family: string;
    new: number;
    used: number;
    store: number;
    key: number;
    /** Contrato anterior de `/stats/`; solo se tolera durante despliegues escalonados. */
    digital?: number;
}

export interface LastScrapeRun {
    finished_at: string;
    products_created: number;
    products_updated: number;
    products_skipped: number;
    products_price_decreased: number;
}

export interface Stats {
    generated_at?: string;
    sellers: number;
    games: number;
    products: number;
    platform_matrix: PlatformMatrixRow[];
    last_run: LastScrapeRun | null;
    /** Juegos distintos en oferta en la fecha más reciente de `DailyDeal`.
     *  Opcional: un backend anterior a las ofertas no lo publica. */
    deals_today?: number;
}

/* ── Ofertas del día (`GET /api/deals/`) ── */

/**
 * Una oferta del día: el mínimo de hoy de un juego en una consola está al
 * menos 15% bajo su precio típico (mediana de 90 días). La calcula cada noche
 * `build_daily_deals` sobre el catálogo ENTERO —todas las tiendas y
 * condiciones—, así que es un hecho del catálogo y no depende de los filtros
 * globales del visitante.
 */
export interface Deal {
    /** Misma forma que la galería, con `min_price` del catálogo completo: puede
     *  ser de otra consola u otra condición que la de la oferta. */
    game: Game;
    /** Slug de la consola de la oferta. */
    platform: string;
    /** Precio EFECTIVO (lista + envío − cupón) del producto más barato. */
    current_price: string;
    /** Mediana ponderada por tiempo de los últimos 90 días. */
    typical_price: string;
    /** Con un decimal (33.3); se muestra redondeado a entero. */
    discount_pct: number;
    savings: string;
    is_all_time_low: boolean;
    /** 1 el día en que entra; cuenta días seguidos en oferta. */
    days_on_deal: number;
    is_new: boolean;
    seller: { id: number; name: string } | null;
    /** Condición del producto mínimo (nunca `store`/`key` crudos). El típico
     *  considera el historial mínimo del juego entre todas las condiciones. */
    condition: 'new' | 'used' | 'digital';
}

/** Una oferta sin su juego: lo que trae cada juego de `/api/games/?deals=1`
 *  en `deal`. Misma forma que una fila de `/api/deals/` menos `game`, así que
 *  se deriva de `Deal` en vez de repetirla: si cambia una, cambia la otra. */
export type DealOffer = Omit<Deal, 'game'>;

export interface DealsResponse {
    /** Fecha local (ISO) de la tanda más reciente, o null si la tabla está vacía. */
    date: string | null;
    /** Fin del último scrapeo finalizado: la frescura real de los precios. */
    last_scrape_at: string | null;
    /** Juegos distintos en oferta (con `platform`: filas de esa consola),
     *  contados ANTES del tope de 60 resultados. */
    count: number;
    /** Todas las consolas con alguna oferta en `date` (con o sin `platform`),
     *  en el orden del catálogo, con los juegos distintos de cada una. De aquí
     *  salen los chips de /ofertas y el sitemap, no de los 60 resultados.
     *  Opcional: un backend anterior no lo envía (ver `dealConsoleChips`). */
    platforms?: DealPlatformCount[];
    results: Deal[];
}

export interface DealPlatformCount {
    slug: string;
    count: number;
}

/* ── Encuestas ── */
export type SurveyQuestionKind = 'single' | 'multiple' | 'slider' | 'text';
export type SurveyStatus = 'draft' | 'open' | 'quiet' | 'closed';

export interface SurveyChoice {
    id: number;
    label: string;
}

export interface SurveyQuestion {
    id: number;
    kind: SurveyQuestionKind;
    prompt: string;
    help_text: string;
    required: boolean;
    slider_min: number;
    slider_max: number;
    slider_step: number;
    slider_min_label: string;
    slider_max_label: string;
    text_max_length: number;
    choices: SurveyChoice[];
}

export interface Survey {
    id: number;
    title: string;
    description: string;
    invitation_message?: string;
    allow_comment: boolean;
    comment_prompt: string;
    published_at: string;
    /** Abierta pero nunca pendiente: no enciende el botón, solo sale en /encuestas. */
    is_quiet: boolean;
    questions: SurveyQuestion[];
}

export interface StaffSurvey {
    id: number;
    title: string;
    status: SurveyStatus;
    published_at: string | null;
    created_at: string;
    allow_comment: boolean;
    response_count: number;
    click_count: number;
}

export interface SurveyTextEntry {
    text: string;
    created_at: string;
}

export interface SurveyQuestionResult {
    id: number;
    prompt: string;
    kind: SurveyQuestionKind;
    answered: number;
    choices?: { id: number; label: string; count: number }[];
    slider?: {
        min: number;
        max: number;
        step: number;
        min_label: string;
        max_label: string;
        average: number | null;
        histogram: { value: number; count: number }[];
    };
    texts?: SurveyTextEntry[];
}

export interface SurveyResults {
    survey: StaffSurvey;
    questions: SurveyQuestionResult[];
    comments: SurveyTextEntry[];
    metrics: SurveyMetrics;
}

export interface SurveyMetrics {
    click_count: number;
    started_count: number;
    completed_count: number;
    abandoned_count: number;
    active_count: number;
    abandonment_rate: number | null;
    average_completion_seconds: number | null;
    abandonment_by_question: { question: number | null; prompt: string; count: number }[];
}

export interface ProductPreview {
    product_id: number;
    image: string | null;
}

export interface ProductPreviewFilters {
    platforms?: number[];
    platform?: string;
    condition?: string;
    seller?: number;
    seller_locations?: string;
}
