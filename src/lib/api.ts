import { publicBrowserGet } from './sharedGet';
import type {
    Game, Genre, Saga, SagaDetail, Seller, Platform, PaginatedResponse, Post, PostPayload, Contact, GameFacets,
    Product, PriceHistory, MinPriceHistory, ProductPreview, ProductPreviewFilters,
    AnalyticsSummary, TrafficReport, FunnelReport, SearchReport, RetentionReport, ActivityReport,
    SourcesReport,
    PerformanceReport, CatalogFilterPerformanceReport, SlowestReport, GameClickStats, Stats,
    DealsResponse,
    Survey, StaffSurvey, SurveyResults, IssueReport, ReportTargetType, ReportReason, ReportDisplayContext,
} from './types';
import { appendAttribution } from './attribution';
import { tryServerPerf } from './serverPerf';
import type { ConsoleDealsResponse, ConsoleDetail, ConsoleModel, ConsoleQuery } from './consoles';

const API_BASE = typeof window === 'undefined'
    ? (process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8001/api')
    : (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8001/api');

/* ── Admin auth token (single injection point) ──
 * Set by AdminContext on login/logout. Only present in the browser; SSR reads
 * stay anonymous (all read endpoints are public). Kept as a module-level var so
 * every request through fetcher() picks it up without threading it as an arg. */
let adminToken: string | null = null;
export function getProductPreviews(ids: number[], filters: ProductPreviewFilters, signal?: AbortSignal) {
    return fetcher<Record<string, ProductPreview[]>>(`/games/product-previews/${qs({ ids, ...filters })}`, {
        admin: true, cache: 'no-store', signal,
    });
}

export function setAdminToken(token: string | null) {
    adminToken = token;
    failedRequestsCache.clear();
}

/* Callback que AdminContext registra para reaccionar cuando el token deja de ser
 * válido (expirado/revocado): una petición AUTENTICADA que es denegada (401/403)
 * significa que la sesión ya no sirve, así que se limpia. Un staff válido nunca
 * recibe 401/403 en una escritura, de modo que esto no desloguea por accidente. */
let onAuthError: (() => void) | null = null;
export function setOnAuthError(fn: (() => void) | null) {
    onAuthError = fn;
}

/* ── Rate-limit failed requests ── */
const failedRequestsCache = new Map<string, { error: Error; expireAt: number }>();
const FAILED_REQUEST_COOLDOWN_MS = 10_000; // 10 seconds

export class ApiError extends Error {
    status: number;
    data?: unknown;

    constructor(message: string, status: number, data?: unknown) {
        super(message);
        this.status = status;
        this.data = data;
    }
}

/* ── helpers ── */
const CLOSED_CONNECTION_CODES = new Set(['UND_ERR_SOCKET', 'UND_ERR_CLOSED', 'ECONNRESET', 'EPIPE']);

function isClosedConnection(error: unknown): boolean {
    const code = (error as { cause?: { code?: unknown } } | null)?.cause?.code;
    return typeof code === 'string' && CLOSED_CONNECTION_CODES.has(code);
}

async function fetcher<T>(path: string, init?: RequestInit & { admin?: boolean }): Promise<T> {
    // Mutations (POST/PUT/PATCH/DELETE) carry request-specific outcomes (e.g. validation
    // errors tied to the submitted data) — never cache/replay those by path like GETs.
    const isMutation = !!init?.method && init.method.toUpperCase() !== 'GET';
    const { admin, ...requestInit } = init ?? {};

    const failureKey = `${admin && adminToken ? 'staff' : 'public'}:${path}`;
    for (const [key, value] of failedRequestsCache) {
        if (value.expireAt <= Date.now()) failedRequestsCache.delete(key);
    }
    if (!isMutation) {
        const cached = failedRequestsCache.get(failureKey);
        if (cached && Date.now() < cached.expireAt) {
            failedRequestsCache.delete(failureKey);
            failedRequestsCache.set(failureKey, cached);
            throw cached.error;
        }
    }

    // El backend usa "¿el request está autenticado como staff?" para decidir si
    // muestra catálogo oculto (juegos sin productos visibles) en list/trending/
    // featured/facets. Adjuntar el token siempre —incluso en GETs públicos—
    // filtraba ese catálogo oculto a cualquier visitante con sesión admin
    // abierta en el buscador normal. Las mutaciones SIEMPRE lo llevan (las
    // requiere el permiso de escritura); un GET solo lo lleva si el llamador
    // pide explícitamente `admin: true` (p. ej. el buscador de duplicados al
    // fusionar juegos, que sí necesita ver ocultos).
    //
    // La cookie de sesión del admin de Django es la misma fuga por otra vía:
    // cuando el sitio y la API comparten origen (el stack dev en
    // `pio.localhost:8080`), el navegador la manda sola y SessionAuthentication
    // autentica al visitante como staff. Por eso esos GETs van sin credenciales.
    // En producción los orígenes difieren y no se mandaba igual.
    const attachToken = isMutation || admin;
    const omitCredentials = !attachToken && typeof window !== 'undefined';

    // Solo en SSR. `X-Request-Id` etiqueta esta llamada con la navegación que
    // la provocó, para que el beacon del navegador pueda preguntarle a Django
    // cuánto tardó en atenderla. En el navegador no se adjunta: sería una
    // cabecera no safelisted en una petición cross-origin y forzaría un
    // preflight en cada GET del catálogo.
    //
    // Nunca en un fetch cacheable (`next.revalidate`): Next mete las cabeceras
    // en la clave del Data Cache, y un id distinto por render hacía que esa
    // llamada no acertara jamás. Un acierto tampoco llega a Django, así que no
    // hay tiempo que atribuirle.
    const cacheable = requestInit.next?.revalidate !== undefined;
    const perf = cacheable ? null : tryServerPerf();
    const startedAt = perf ? performance.now() : 0;

    let res: Response;
    try {
        const transport = omitCredentials && !isMutation
            ? publicBrowserGet.request.bind(publicBrowserGet) : fetch;
        const send = (signal?: AbortSignal) => transport(`${API_BASE}${path}`, {
            ...(omitCredentials ? { credentials: 'omit' as const } : {}),
            ...requestInit,
            ...(signal ? { signal } : {}),
            headers: {
                // Solo en mutaciones: un GET con Content-Type deja de ser "simple
                // request" y fuerza un preflight CORS (OPTIONS) por cada llamada.
                // Omitirlo en GETs anónimos evita ese round-trip extra.
                ...(isMutation ? { 'Content-Type': 'application/json' } : {}),
                ...(attachToken && adminToken ? { Authorization: `Token ${adminToken}` } : {}),
                ...(perf ? { 'X-Request-Id': perf.navId } : {}),
                ...requestInit.headers,
            },
        });
        try {
            res = await send();
        } catch (error) {
            // En el servidor, la API a veces cierra una conexión reutilizada
            // justo cuando Next le escribe (`other side closed`; visto en
            // producción el 2026-11-02 en fichas). Sin reintento, la ficha
            // respondía 500 al visitante. Un GET es idempotente: se repite una
            // vez, por una conexión nueva. Las mutaciones no se repiten nunca.
            //
            // El reintento lleva su propio `signal`. Next memoiza los GET
            // idénticos de un mismo render (`dedupe-fetch`), incluida la promesa
            // rechazada; sin un signal, que es lo que lo excluye, el reintento
            // recibía el mismo error sin salir a la red (visto en producción el
            // 2026-11-03, con el primer intento de este arreglo).
            if (isMutation || typeof window !== 'undefined' || requestInit.signal?.aborted
                || !isClosedConnection(error)) throw error;
            res = await send(requestInit.signal ?? new AbortController().signal);
        }
    } finally {
        // En `finally` para que una llamada que revienta también cuente: una
        // petición que tarda 30 s y muere por timeout es justo la que explica
        // una página lenta, y omitirla dejaría el hueco sin explicación.
        if (perf) {
            perf.apiMs += performance.now() - startedAt;
            perf.apiCalls += 1;
        }
    }
    if (!res.ok) {
        // Sesión admin inválida: si habíamos adjuntado un token y nos deniegan
        // (401/403), el token expiró o fue revocado → limpiar y avisar.
        if (attachToken && adminToken && (res.status === 401 || res.status === 403)) {
            adminToken = null;
            onAuthError?.();
        }
        let body = '';
        try { body = await res.text(); } catch { /* ignore */ }
        let data: unknown;
        try { data = body ? JSON.parse(body) : undefined; } catch { /* not JSON */ }
        const error = new ApiError(`API ${res.status}: ${res.statusText}${body ? ` — ${body}` : ''}`, res.status, data);
        // Only cache stable failures (404s). Transient errors (5xx, rate limits) would
        // otherwise get replayed to every other visitor hitting this path for 10s, turning
        // a momentary backend hiccup into a shared outage across unrelated requests.
        if (!isMutation && res.status === 404) {
            failedRequestsCache.set(failureKey, {
                error,
                expireAt: Date.now() + FAILED_REQUEST_COOLDOWN_MS,
            });
            while (failedRequestsCache.size > 512) {
                failedRequestsCache.delete(failedRequestsCache.keys().next().value!);
            }
        }
        throw error;
    }
    // Clear any cached failure for this path on success
    failedRequestsCache.delete(failureKey);
    if (res.status === 204) return undefined as T;
    return res.json() as Promise<T>;
}

function qs(params: Record<string, string | number | boolean | number[] | undefined>): string {
    const usp = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
        if (v === undefined) continue;
        if (Array.isArray(v)) {
            v.forEach((val) => usp.append(k, String(val)));
        } else {
            usp.set(k, String(v));
        }
    }
    const s = usp.toString();
    return s ? `?${s}` : '';
}

export async function getConsoles(params: ConsoleQuery = {}, options?: { revalidate?: number; signal?: AbortSignal; admin?: boolean }) {
    return fetcher<PaginatedResponse<ConsoleModel>>(`/consoles/${qs({ ...params })}`, {
        signal: options?.signal, admin: options?.admin,
        ...(options?.admin ? { cache: 'no-store' as const } : {}),
        ...(options?.revalidate !== undefined ? { next: { revalidate: options.revalidate } } : {}),
    });
}

export async function getConsole(id: number | string, params: ConsoleQuery = {}, options?: { revalidate?: number; signal?: AbortSignal; admin?: boolean }) {
    return fetcher<ConsoleDetail>(`/consoles/${id}/${qs({ ...params })}`, {
        signal: options?.signal, admin: options?.admin,
        ...(options?.admin ? { cache: 'no-store' as const } : {}),
        ...(options?.revalidate !== undefined ? { next: { revalidate: options.revalidate } } : {}),
    });
}

/* ── Popularity tracking (fire-and-forget) ── */
export type EventType =
    | 'game_click'
    | 'game_view'
    | 'search'
    | 'platform_select'
    | 'game_save'
    | 'post_click'
    | 'post_view'
    | 'page_view'
    | 'store_view'
    | 'social_click';

/** Las redes del footer. Espejo de `Event.SocialNetwork` en el backend, que
    rechaza cualquier valor fuera de esta lista. */
export type SocialNetwork =
    | 'instagram' | 'linkedin' | 'facebook' | 'twitter' | 'youtube'
    | 'reddit' | 'tiktok' | 'pinterest' | 'gmail' | 'discord'
    | 'spotify' | 'whatsapp' | 'threads' | 'tumblr' | 'telegram'
    | 'mastodon' | 'bluesky';

interface EventPayload {
    event_type: EventType;
    game?: number;
    product?: number;
    platform?: number;
    post?: number;
    seller?: number;
    /** Solo en `social_click`: la clave de `siteConfig.social`. */
    social_network?: SocialNetwork;
    page_path?: string;
    search_query?: string;
    result_count?: number;
}

/* Identidad del visitante y permiso para medir, ambos inyectados por
   ConsentContext al montar y en cada cambio de preferencia.

   El identificador ya no lo genera el navegador: lo emite y lo firma el
   servidor (src/app/api/consent/route.ts) y solo existe si la persona aceptó
   la cookie de analítica. Sin él, el backend agrupa el evento bajo un hash
   diario que no se guarda en el dispositivo y no permite seguir a nadie de un
   día para otro. */
let visitorToken: string | null = null;
/* Arranca apagado a proposito. Con el valor permisivo, cualquier tracker que
   se dispare antes del primer efecto de `ConsentProvider` emitia el evento sin
   token y saltandose el opt-out: React corre los efectos de los hijos antes que
   los del padre, asi que la ventana existe en toda carga en frio. Los trackers
   esperan a `ready` del contexto; esto es el cinturon por si alguno se olvida. */
let measurementEnabled = false;

export function setVisitorToken(token: string | null): void {
    visitorToken = token;
}

/** `false` = opt-out total desde /cookies: no se envía ni un evento anónimo. */
export function setMeasurementEnabled(enabled: boolean): void {
    measurementEnabled = enabled;
}

/**
 * Records an anonymous interaction for popularity analytics. Fire-and-forget:
 * survives navigation (outbound offer clicks), never throws, never blocks the UI.
 *
 * Sends multipart/form-data (via FormData), NOT JSON. This is deliberate: the
 * frontend and API live on different origins, and `application/json` is not a
 * CORS-safelisted content type, so a cross-origin JSON body forces a preflight —
 * which navigator.sendBeacon cannot perform, silently dropping every event.
 * multipart/form-data IS safelisted, so the beacon is delivered without preflight.
 * Deliberately bypasses fetcher() to avoid its failure-cache and error propagation.
 */
export function trackEvent(payload: EventPayload): void {
    if (typeof window === 'undefined' || !measurementEnabled) return;
    try {
        const fd = new FormData();
        fd.append('event_type', payload.event_type);
        if (payload.game != null) fd.append('game', String(payload.game));
        if (payload.product != null) fd.append('product', String(payload.product));
        if (payload.platform != null) fd.append('platform', String(payload.platform));
        if (payload.post != null) fd.append('post', String(payload.post));
        if (payload.seller != null) fd.append('seller', String(payload.seller));
        if (payload.social_network) fd.append('social_network', payload.social_network);
        if (payload.page_path) fd.append('page_path', payload.page_path);
        if (payload.search_query) fd.append('search_query', payload.search_query);
        if (payload.result_count != null) fd.append('result_count', String(payload.result_count));
        if (visitorToken) fd.append('visitor_id', visitorToken);
        appendAttribution(fd);

        const url = `${API_BASE}/events/`;
        // sendBeacon returns false if it couldn't queue the request → fall back to fetch.
        if (navigator.sendBeacon?.(url, fd)) return;
        // No explicit Content-Type: the browser sets multipart/form-data + boundary.
        fetch(url, { method: 'POST', body: fd, keepalive: true }).catch(() => {});
    } catch { /* never break the UI for analytics */ }
}

/** Lo que el navegador midió de una carga de página.

    Todo opcional salvo la ruta: un beacon lleva lo que ese navegador supo
    medir. Safari no da INP, una pestaña cerrada pronto no da LCP, y una página
    servida desde la caché de ISR no tiene tiempo de render. El backend acepta
    los huecos; exigirlos convertiría cada laguna en una medición perdida. */
export interface PageLoadPayload {
    page_path: string;
    request_id?: string;
    nav_type?: string;
    cache_state?: 'hit' | 'miss' | 'dynamic';
    connection_type?: string;
    dns_ms?: number | null;
    tcp_ms?: number | null;
    tls_ms?: number | null;
    request_ms?: number | null;
    response_ms?: number | null;
    ttfb_ms?: number | null;
    dom_interactive_ms?: number | null;
    dom_content_loaded_ms?: number | null;
    load_event_ms?: number | null;
    fcp_ms?: number | null;
    lcp_ms?: number | null;
    inp_ms?: number | null;
    cls?: number | null;
}

/**
 * Envía los tiempos de UNA carga de página. Fire-and-forget, como `trackEvent`.
 *
 * Vive aquí y no en un módulo aparte para compartir `measurementEnabled` y
 * `visitorToken` en vez de duplicarlos: dos guardas de consentimiento que
 * pueden divergir es exactamente la forma de acabar midiendo a quien pidió no
 * ser medido, sin que nada falle.
 *
 * Mismo multipart deliberado que `trackEvent`: `application/json` no es
 * CORS-safelisted, forzaría un preflight, y `sendBeacon` no puede hacerlo.
 */
export function sendPageLoad(payload: PageLoadPayload): void {
    if (typeof window === 'undefined' || !measurementEnabled) return;
    try {
        const fd = new FormData();
        fd.append('page_path', payload.page_path);

        for (const [key, value] of Object.entries(payload)) {
            if (key === 'page_path') continue;
            // `null` y `undefined` se omiten en vez de mandarse como cadena:
            // el backend los toleraría, pero no hay razón para pagar los bytes.
            if (value === null || value === undefined || value === '') continue;
            fd.append(key, String(value));
        }
        if (visitorToken) fd.append('visitor_id', visitorToken);

        const url = `${API_BASE}/rum/`;
        if (navigator.sendBeacon?.(url, fd)) return;
        fetch(url, { method: 'POST', body: fd, keepalive: true }).catch(() => {});
    } catch { /* never break the UI for analytics */ }
}

export function sendCatalogFilterLoad(payload: {
    phase: 'results' | 'facets';
    surface: 'search' | 'landing' | 'deals';
    duration_ms: number;
    success: boolean;
}): void {
    if (typeof window === 'undefined' || !measurementEnabled) return;
    if (!Number.isFinite(payload.duration_ms) || payload.duration_ms < 0 || payload.duration_ms > 120_000) return;
    try {
        const fd = new FormData();
        fd.append('phase', payload.phase);
        fd.append('surface', payload.surface);
        fd.append('duration_ms', String(Math.round(payload.duration_ms)));
        fd.append('success', String(payload.success));
        const url = `${API_BASE}/rum/catalog-filter/`;
        if (navigator.sendBeacon?.(url, fd)) return;
        fetch(url, { method: 'POST', body: fd, keepalive: true }).catch(() => {});
    } catch { /* measurement must never interrupt the catalog */ }
}

/* ── Games ── */
export async function getGames(params?: {
    search?: string;
    platforms?: number[];
    genres?: number | string;
    /** Slug de una saga (`Saga.slug`): acota a sus juegos. */
    saga?: string;
    seller?: number;
    condition?: string;
    price_min?: number;
    price_max?: number;
    /** «En oferta»: el mismo filtro que `deals` (los juegos con la etiqueta de
     *  rebaja), con el nombre de la galería. También trae `deal`. */
    on_sale?: 1;
    /** Solo juegos con alguna oferta del día (`DailyDeal`) que pase los demás
     *  filtros de la consulta; cada resultado trae su mejor oferta en `deal`. */
    deals?: 1;
    /** Solo juegos con rating estrictamente mayor a este valor. */
    rating_min?: number;
    /** Lista blanca de ubicaciones de tienda (`international,national,CL-RM`):
     *  acota juegos y ofertas a esas tiendas. Ver `sellerLocationsFor`. */
    seller_locations?: string;
    ordering?: string;
    page?: number;
    /** Tamaño explícito de la página de juegos (máximo 60). */
    page_size?: number;
    signal?: AbortSignal;
    /** Solo para herramientas de admin (buscador de duplicados al fusionar):
     * incluye juegos sin productos visibles, ocultos al público. */
    admin?: boolean;
    /** Segundos de Data Cache de Next. Solo tiene efecto en SSR. */
    revalidate?: number;
}) {
    const { signal, admin, revalidate, ...qsParams } = params ?? {};
    return fetcher<PaginatedResponse<Game>>(`/games/${qs(qsParams)}`, {
        signal,
        admin,
        ...(revalidate !== undefined ? { next: { revalidate } } : {}),
    });
}

/** Destacados y populares con una sola consulta por combinación de filtros globales. */
export async function getHomeGames(params?: {
    condition?: string;
    seller_locations?: string;
    signal?: AbortSignal;
}) {
    const { signal, ...qsParams } = params ?? {};
    return fetcher<{ featured: Game[]; trending: Game[] }>(`/games/home/${qs(qsParams)}`, { signal });
}

/** Juegos con más tráfico en los últimos 7 días (con relleno por rating). */
export async function getTrendingGames(params?: {
    condition?: string;
    seller_locations?: string;
    signal?: AbortSignal;
}) {
    const { signal, ...qsParams } = params ?? {};
    return fetcher<PaginatedResponse<Game>>(`/games/trending/${qs(qsParams)}`, { signal });
}

/** Juegos destacados: afiliados primero; ahorro, valoración y clics. */
export async function getFeaturedGames(params?: {
    condition?: string;
    seller_locations?: string;
    signal?: AbortSignal;
}) {
    const { signal, ...qsParams } = params ?? {};
    return fetcher<PaginatedResponse<Game>>(`/games/featured/${qs(qsParams)}`, { signal });
}

/**
 * Top de una consola por tráfico (máx. 40), como LISTA estable.
 *
 * Con `platform`, es el pool NOCTURNO de esa consola (afiliados, sin los que
 * ya salen en el Home — ver `refresh_popular_pools` en el backend); sin él,
 * el comportamiento histórico de siempre. La misma URL sirve a todas las
 * fichas de una misma consola, y ahí está la gracia: la respuesta se cachea
 * en Redis (backend), en el Data Cache de Next (`revalidate`) y en el
 * navegador (`Cache-Control` del endpoint). Quien la consume descarta por su
 * cuenta el juego propio; pasarle al backend el id a excluir rompería los
 * tres niveles.
 */
export async function getPopularGames(params?: {
    /** Cuántos devolver. El backend lo acota a 40. */
    limit?: number;
    condition?: string;
    seller_locations?: string;
    /** Slug de la consola vista en la ficha. */
    platform?: string;
    signal?: AbortSignal;
    /** Segundos de Data Cache de Next. Solo tiene efecto en SSR. */
    revalidate?: number;
}) {
    const { signal, revalidate, ...qsParams } = params ?? {};
    return fetcher<PaginatedResponse<Game>>(`/games/popular/${qs(qsParams)}`, {
        signal,
        ...(revalidate !== undefined ? { next: { revalidate } } : {}),
    });
}

/** Serie del precio mínimo de un juego usando solo las tiendas que pasan el filtro
 *  global de ubicación (`seller_locations`). Es el único camino a series que el
 *  detalle no trae embebidas. */
export async function getMinPriceHistory(
    gameId: number,
    sellerLocations: string | undefined,
    signal?: AbortSignal,
    published = false,
    dimensions?: { platform?: string; condition?: string },
) {
    return fetcher<{ min_price_history: MinPriceHistory }>(
        `/games/${gameId}/min-price-history/${qs({ seller_locations: sellerLocations, source: published ? 'published' : undefined, ...dimensions })}`,
        { signal },
    );
}

export async function getGameFacets(params?: {
    search?: string;
    platforms?: number[];
    genres?: number;
    saga?: string;
    seller?: number;
    condition?: string;
    price_min?: number;
    price_max?: number;
    /** «En oferta»: el mismo filtro que `deals` (los juegos con la etiqueta de
     *  rebaja), con el nombre de la galería. También trae `deal`. */
    on_sale?: 1;
    /** Solo juegos con alguna oferta del día (`DailyDeal`) que pase los demás
     *  filtros de la consulta; cada resultado trae su mejor oferta en `deal`. */
    deals?: 1;
    /** Solo juegos con rating estrictamente mayor a este valor. */
    rating_min?: number;
    /** Lista blanca de ubicaciones de tienda (`international,national,CL-RM`):
     *  acota juegos y ofertas a esas tiendas. Ver `sellerLocationsFor`. */
    seller_locations?: string;
    include_sellers?: 0 | 1;
    signal?: AbortSignal;
}) {
    const { signal, ...qsParams } = params ?? {};
    return fetcher<GameFacets>(`/games/facets/${qs(qsParams)}`, { signal });
}

export async function getGame(id: number | string, options?: { summary?: boolean }) {
    return fetcher<Game>(`/games/${id}/${options?.summary ? '?view=summary' : ''}`);
}

export type GamePreview = Pick<Game, 'id' | 'name' | 'slug' | 'image' | 'platforms' | 'description' | 'seo_index' | 'min_price' | 'min_price_shipping' | 'min_price_condition'> & {
    selected_platform: string | null;
    canonical_min_price: string | null;
    min_price_seller: { id: number; name: string } | null;
};

export function getGamePreview(id: string, filters: { platform?: string; condition?: string; seller_locations?: string } = {}) {
    return fetcher<GamePreview>(`/games/${id}/preview/${qs(filters)}`, { cache: 'no-store' });
}

/** Entrada del catálogo indexable: lo mínimo que necesita un `<url>` del sitemap. */
export interface GameSitemapEntry {
    id: number;
    /** Ausente solo si el backend es anterior al slug; `gamePath` lo tolera. */
    slug?: string;
    /** Ausente si el juego todavía no tiene serie de precios. */
    lastmod?: string;
}

/**
 * El catálogo indexable entero en UNA petición, para `app/sitemap.ts`.
 *
 * No es `getGames()` con un page_size grande: el máximo es 60, y recorrer el
 * catálogo aún requiere cientos de peticiones que además pagarían las
 * subconsultas de precio para usar solo el id. El endpoint devuelve id + fecha
 * y nada más.
 */
export async function getGamesForSitemap() {
    return fetcher<{ results: GameSitemapEntry[] }>('/games/sitemap/');
}

/* ── Platforms ── */
export async function getPlatforms(options?: { revalidate?: number }) {
    return fetcher<PaginatedResponse<Platform>>('/platforms/', {
        ...(options?.revalidate !== undefined ? { next: { revalidate: options.revalidate } } : {}),
    });
}

/* ── Genres ── */
export async function getGenres() {
    return fetcher<PaginatedResponse<Genre>>('/genres/');
}

/* ── Sagas ── */
/** Sagas curadas a mano por el admin para el banner del home (máx. 5). */
export async function getFeaturedSagas() {
    return fetcher<PaginatedResponse<Saga>>('/sagas/featured/');
}

/** Todas las sagas, para la grilla de `/sagas`. */
export async function getSagas() {
    return fetcher<PaginatedResponse<Saga>>('/sagas/');
}

export async function getSaga(slug: string) {
    return fetcher<SagaDetail>(`/sagas/${slug}/`);
}

/* ── Sellers ── */
// `page` existe para que el sitemap pueda recorrer las 76 tiendas: sin él se
// quedaba en la primera página de 24 y publicaba un tercio de las fichas.
export async function getSellers(params?: { page?: number }) {
    return fetcher<PaginatedResponse<Seller>>(`/sellers/${qs(params ?? {})}`);
}

/** Estadísticas públicas (contador, matriz plataforma×formato, último scrapeo) para `/scrap`. */
export async function getStats() {
    return fetcher<Stats>('/stats/', { signal: AbortSignal.timeout(3000) });
}

/** Complete commercial fields only when a staff member opens the editor. */
export async function getStaffProduct(id: number, signal?: AbortSignal) {
    return fetcher<Product>(`/products/${id}/`, { admin: true, cache: 'no-store', signal });
}

/** Ofertas del día (`/ofertas`, la home, el sitemap y `llms.txt`). Sin
 *  `platform`, una fila por juego; con él, solo esa consola (un slug
 *  desconocido es un 400: el llamador valida antes contra `getPlatforms`). */
export async function getDeals(params?: {
    platform?: string;
    ordering?: 'recommended' | '-deal_savings' | '-deal_discount';
    condition?: string;
    seller_locations?: string;
    signal?: AbortSignal;
    /** Portada: hasta ocho juegos, con un máximo de tres días seguidos por juego. */
    homepage?: 1;
    /** Segundos de Data Cache de Next. Solo tiene efecto en SSR. */
    revalidate?: number;
}) {
    const { revalidate, signal, ...qsParams } = params ?? {};
    return fetcher<DealsResponse>(`/deals/${qs(qsParams)}`, {
        signal,
        ...(revalidate !== undefined || params?.homepage
            ? { next: { revalidate: revalidate ?? 300 } } : {}),
    });
}

/** Consolas en oferta para la portada: casi siempre vacío fuera de Black
 *  Friday o Cyber. Acepta los mismos filtros globales que `getDeals`. */
export async function getConsoleDeals(params?: {
    condition?: string;
    seller_locations?: string;
    limit?: number;
    signal?: AbortSignal;
}) {
    const { signal, ...qsParams } = params ?? {};
    return fetcher<ConsoleDealsResponse>(`/consoles/deals/${qs(qsParams)}`, {
        signal,
        ...(typeof window === 'undefined' ? { next: { revalidate: 300 } } : {}),
    });
}

export async function getSeller(id: number | string) {
    return fetcher<Seller>(`/sellers/${id}/`);
}

/* ── Posts ── */
export async function getPosts(params?: {
    category?: string;
    search?: string;
    ordering?: string;
    page?: number;
    /** Segundos de Data Cache de Next. Solo tiene efecto en SSR. */
    revalidate?: number;
}) {
    const { revalidate, ...qsParams } = params ?? {};
    return fetcher<PaginatedResponse<Post>>(`/posts/${qs(qsParams)}`, {
        ...(revalidate !== undefined ? { next: { revalidate } } : {}),
    });
}

export async function getPost(id: number | string) {
    return fetcher<Post>(`/posts/${id}/`);
}

export async function createPost(payload: PostPayload) {
    return fetcher<Post>('/posts/', {
        method: 'POST',
        body: JSON.stringify(payload),
    });
}

export async function updatePost(id: number, patch: Partial<PostPayload>) {
    return fetcher<Post>(`/posts/${id}/`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
    });
}

/* ── Contact ── */
export interface ContactPayload {
    name: string;
    email: string;
    message: string;
}

export async function submitContact(data: ContactPayload) {
    return fetcher<Contact>('/contact/', {
        method: 'POST',
        body: JSON.stringify(data),
    });
}

export async function submitIssueReport(payload: {
    target_type: ReportTargetType; target_id: number; reason: ReportReason; context: ReportDisplayContext;
}) {
    return fetcher<{ id: number; date: string }>('/reports/', {
        method: 'POST', credentials: 'omit', body: JSON.stringify(payload),
    });
}

export async function getStaffReports(filters: {
    page: number; target_type?: string; reason?: string; reviewed?: string; search?: string;
}) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) {
        if (value !== '') params.set(key, String(value));
    }
    return fetcher<PaginatedResponse<IssueReport>>(`/reports/staff/?${params}`, { admin: true });
}

export async function reviewIssueReport(id: number, reviewed: boolean) {
    return fetcher<IssueReport>(`/reports/staff/${id}/`, {
        method: 'PATCH', body: JSON.stringify({ reviewed }),
    });
}

/* ── Encuestas ──
   El POST viaja como JSON igual que el contacto (lleva preflight CORS, pero se
   hace una vez por encuesta). Adjunta el token de visitante si existe: el
   backend lo usa para no aceptar dos respuestas de la misma persona. */
export interface SurveyAnswerPayload {
    question: number;
    choices?: number[];
    value?: number;
    text?: string;
}

export interface SurveyResponsePayload {
    answers: SurveyAnswerPayload[];
    comment?: string;
    page_path?: string;
    draft_token?: string;
    open_event_id?: string;
    duration_ms?: number;
}

export interface SurveyDraftPayload extends SurveyResponsePayload {
    draft_token: string;
    open_event_id: string;
    revision: number;
    current_question: number | null;
    duration_ms: number;
    paused: boolean;
    inactive_ms: number;
}

export async function saveSurveyDraft(id: number, payload: SurveyDraftPayload) {
    const body = JSON.stringify(visitorToken ? { ...payload, visitor_id: visitorToken } : payload);
    return fetcher<{ id?: number; revision?: number }>(`/surveys/${id}/draft/`, {
        method: 'POST', credentials: 'omit', body,
        keepalive: new TextEncoder().encode(body).length < 60_000,
    });
}

export async function getSurveys() {
    return fetcher<Survey[]>('/surveys/');
}

export async function submitSurveyResponse(id: number, payload: SurveyResponsePayload) {
    return fetcher<{ id?: number; detail?: string }>(`/surveys/${id}/responses/`, {
        method: 'POST',
        body: JSON.stringify(visitorToken ? { ...payload, visitor_id: visitorToken } : payload),
    });
}

/* ── Admin auth + edición (requieren token de staff, ver AdminContext) ── */
export interface LoginResponse {
    token: string;
    username: string;
    is_staff: boolean;
}

export async function login(username: string, password: string) {
    return fetcher<LoginResponse>('/auth/login/', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
    });
}

export async function logout() {
    return fetcher<void>('/auth/logout/', { method: 'POST' });
}

/** Edita campos del juego (nombre, imagen, etc.). PATCH /api/games/{id}/ */
export async function updateGame(
    id: number,
    patch: Partial<Pick<Game, 'name' | 'image' | 'description' | 'developer' | 'rating' | 'featured_description'>> & {
        /** Ids de las sagas en las que va destacado (lista completa). */
        featured_in_sagas?: number[];
    },
) {
    return fetcher<Game>(`/games/${id}/`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
    });
}

/** Edita un producto: plataforma (consola), url (link), imagen, condición o
 * reasignar a otro juego (game). PATCH /api/products/{id}/ */
export interface ProductPatch {
    title?: string;
    platform?: number;   // Platform id
    url?: string;
    affiliate_url?: string;
    image?: string;
    condition?: Product['condition'];
    game?: number;       // reasignar a otro juego
}

export async function updateProduct(id: number, patch: ProductPatch) {
    return fetcher<Product>(`/products/${id}/`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
    });
}

export async function deleteGame(id: number): Promise<void> {
    return fetcher<void>(`/games/${id}/`, { method: 'DELETE' });
}

export async function deleteProduct(id: number): Promise<void> {
    return fetcher<void>(`/products/${id}/`, { method: 'DELETE' });
}

/** Agrega un punto de precio (append-only). POST /api/products/{id}/prices/ */
export async function addProductPrice(productId: number, price: number | string) {
    return fetcher<PriceHistory>(`/products/${productId}/prices/`, {
        method: 'POST',
        body: JSON.stringify({ price }),
    });
}

export interface MergeResponse {
    target: number;
    products_moved: number;
    games_deleted: number;
}

/** Fusiona `sourceIds` dentro de `targetId`. POST /api/games/{id}/merge/ */
export async function mergeGames(targetId: number, sourceIds: number[]) {
    return fetcher<MergeResponse>(`/games/${targetId}/merge/`, {
        method: 'POST',
        body: JSON.stringify({ sources: sourceIds }),
    });
}

/* ── Analítica (solo staff) ──
   Todas pasan `admin: true` para que fetcher adjunte el token también en GET:
   los endpoints exigen is_staff y sin él responden 403. */

export async function getAnalyticsSummary(days = 30, includeScrapers = false, signal?: AbortSignal) {
    return fetcher<AnalyticsSummary>(`/analytics/summary/?days=${days}&include_scrapers=${Number(includeScrapers)}`, { admin: true, signal });
}

export async function getAnalyticsTraffic(days = 30, includeScrapers = false, signal?: AbortSignal) {
    return fetcher<TrafficReport>(`/analytics/traffic/?days=${days}&include_scrapers=${Number(includeScrapers)}`, { admin: true, signal });
}

export async function getAnalyticsFunnel(days = 30, top = 10, includeScrapers = false, signal?: AbortSignal) {
    return fetcher<FunnelReport>(`/analytics/funnel/?days=${days}&top=${top}&include_scrapers=${Number(includeScrapers)}`, { admin: true, signal });
}

export async function getGameClickStats(gameId: number) {
    return fetcher<GameClickStats>(`/analytics/games/${gameId}/clicks/`, { admin: true });
}

export async function getAnalyticsSearch(days = 30, top = 20, signal?: AbortSignal) {
    return fetcher<SearchReport>(`/analytics/search/?days=${days}&top=${top}`, { admin: true, signal });
}

export async function getAnalyticsSources(days = 30, top = 20, includeScrapers = false, signal?: AbortSignal) {
    return fetcher<SourcesReport>(`/analytics/sources/?days=${days}&top=${top}&include_scrapers=${Number(includeScrapers)}`, { admin: true, signal });
}

export async function getAnalyticsRetention(weeks = 12, signal?: AbortSignal) {
    return fetcher<RetentionReport>(`/analytics/retention/?weeks=${weeks}`, { admin: true, signal });
}

export async function getAnalyticsActivity(days = 30) {
    return fetcher<ActivityReport>(`/analytics/activity/?days=${days}`, { admin: true });
}

export async function getAnalyticsPerformance(days = 28, minSamples = 5) {
    return fetcher<PerformanceReport>(
        `/analytics/performance/?days=${days}&min_samples=${minSamples}&top=25`,
        { admin: true },
    );
}

export async function getCatalogFilterPerformance(days = 7) {
    return fetcher<CatalogFilterPerformanceReport>(
        `/analytics/performance/catalog-filter/?days=${days}`, { admin: true },
    );
}

export async function getAnalyticsSlowest(days = 7, metric = 'lcp', path = '') {
    const query = new URLSearchParams({ days: String(days), metric, limit: '50' });
    if (path) query.set('path', path);
    return fetcher<SlowestReport>(`/analytics/performance/slowest/?${query}`, { admin: true });
}

/* ── Encuestas (solo staff) ── */
export async function getStaffSurveys() {
    return fetcher<StaffSurvey[]>('/surveys/staff/', { admin: true });
}

export async function getSurveyResults(id: number) {
    return fetcher<SurveyResults>(`/surveys/${id}/results/`, { admin: true });
}

/** El CSV exige el token de staff, así que no sirve un <a href>: se baja como blob. */
export async function downloadSurveyCsv(id: number): Promise<Blob> {
    const res = await fetch(`${API_BASE}/surveys/${id}/export/`, {
        headers: adminToken ? { Authorization: `Token ${adminToken}` } : {},
    });
    if (!res.ok) throw new ApiError(`API ${res.status}: ${res.statusText}`, res.status);
    return res.blob();
}

/** Raíz del Django admin, para enlazar la creación/edición de encuestas. */
export const DJANGO_ADMIN_URL = `${API_BASE.replace(/\/api\/?$/, '')}/admin/`;


export async function getRelatedGames(id: number, platform?: string) {
    return fetcher<{ kind: 'saga' | 'genre' | 'popular'; results: Game[] }>(
        `/games/${id}/related/${qs({ platform })}`,
    );
}
