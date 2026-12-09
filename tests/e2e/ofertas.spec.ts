import { test, expect, type APIRequestContext, type Page, type Request } from '@playwright/test';
import { SEEDED, robotsOf, serverHtml } from './helpers';

test('la medición de filtros identifica la superficie de ofertas', async ({ page }) => {
    const events: string[] = [];
    page.on('request', (request) => {
        if (request.url().includes('/api/rum/catalog-filter/') && request.method() === 'POST') {
            events.push(request.postData() ?? '');
        }
    });
    await page.goto('/ofertas');
    await expect.poll(() => events.some((body) => body.includes('deals') && body.includes('facets'))).toBe(true);
    expect(events.some((body) => body.includes('search'))).toBe(false);
});
import {
    dealBadgeLine,
    dealConsoleLinkLabel,
    dealConsoleChips,
    dealConsoleSlugs,
    dealFromGame,
    dealsHeading,
    dealsSectionTitle,
    dealsSummarySentence,
    DEALS_PAGE_SIZE,
    dealsPagePath,
} from '../../src/lib/deals';
import { gamePath } from '../../src/lib/seo';
import { formatCLP } from '../../src/lib/utils';
import type { DealsResponse, Game, PaginatedResponse, Platform } from '../../src/lib/types';

/**
 * `/ofertas` se resuelve ENTERA en el servidor (`DealsLanding`), así que estos
 * tests van contra el backend de dev: nada se puede mockear con `page.route`,
 * porque el fetch sale del contenedor de Next hacia `backend:8001`.
 *
 * La base de dev trae el catálogo real además de `seed_e2e`, con cientos de
 * ofertas: el juego sembrado a −33% puede quedar fuera del tope de 60. Por eso
 * lo que se exige es que la página publique EXACTAMENTE lo que responde la API
 * (frase, tarjetas y líneas de rebaja, calculadas con las mismas funciones), y
 * el juego sembrado se comprueba solo cuando la API lo incluye.
 */

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://pio.localhost:8080/api';
const DEAL = SEEDED.deal;

/** Lo que hace React con el texto al serializarlo: un nombre con `'` o `&`
 *  no aparece literal en el HTML. */
const escapeHtml = (text: string) =>
    text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#x27;');

async function apiDeals(request: APIRequestContext, platform?: string): Promise<DealsResponse> {
    const res = await request.get(`${API}/deals/${platform ? `?platform=${platform}` : ''}`);
    if (!res.ok()) {
        throw new Error(`/api/deals/ respondió ${res.status()}: ¿backend sin la API de ofertas?`);
    }
    return res.json();
}

/** Bloques JSON-LD del HTML CRUDO (`serverHtml` quita los <script>). */
async function jsonLdBlocks(request: APIRequestContext, path: string): Promise<Record<string, unknown>[]> {
    const html = await (await request.get(path, { headers: { 'User-Agent': 'GPTBot' } })).text();
    return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((m) => {
        const data = JSON.parse(m[1]);
        return Array.isArray(data) ? data : [data];
    });
}

/** Una consola del catálogo sin ninguna oferta hoy, preguntándole a la API
 *  por cada una: el listado global va capado y deduplicado por juego. */
async function consoleWithoutDeals(request: APIRequestContext): Promise<Platform | null> {
    const { results } = await (await request.get(`${API}/platforms/`)).json();
    for (const p of results as Platform[]) {
        if ((await apiDeals(request, p.slug)).count === 0) return p;
    }
    return null;
}

/** El HTML de cada tarjeta de oferta, en orden: del marcador `data-deal-card`
 *  hasta el siguiente. La última se corta al cerrar el enlace de la tarjeta
 *  (el primer `</a>` tras su línea de rebaja `data-deal-line`: la tarjeta
 *  entera es un enlace y no anida otros), para no arrastrar el resto de la
 *  página. Ojo: la etiqueta va SOBRE el precio, así que cortar en la propia
 *  línea dejaba el precio fuera. */
function dealCardsHtml(html: string): string[] {
    return html.split('data-deal-card').slice(1).map((chunk) => {
        const line = chunk.indexOf('data-deal-line');
        const end = line > -1 ? chunk.indexOf('</a>', line) : -1;
        return end > -1 ? chunk.slice(0, end) : chunk;
    });
}

/** La página publica la frase y una tarjeta con su línea por cada oferta de
 *  la API, y los dos juegos sembrados que NO califican no salen. */
function expectListsDeals(html: string, res: DealsResponse, platform?: Platform) {
    expect(res.results.length).toBeGreaterThan(0);
    expect(html).toContain(escapeHtml(dealsSummarySentence(res, platform)));
    const visible = res.results.slice(0, DEALS_PAGE_SIZE);
    const cards = dealCardsHtml(html);
    expect(cards).toHaveLength(visible.length);
    visible.forEach((deal, i) => {
        // Cada aserción sobre SU tarjeta y no sobre la página entera: el precio
        // de una oferta suele aparecer en otra parte (la frase, otra tarjeta),
        // y así se colaba una tarjeta que pintaba el mínimo del catálogo.
        const card = cards[i];
        expect(card).toContain(escapeHtml(deal.game.name));
        expect(card).toContain(escapeHtml(dealBadgeLine(deal)));
        // La tarjeta abre la ficha en la consola de la OFERTA y muestra SU
        // precio, no el mínimo del catálogo (Taxi Chaos: oferta en PS4 a
        // $7.900, mínimo del juego $4.585 en Windows).
        expect(card).toContain(`href="${gamePath(deal.game, deal.platform)}"`);
        expect(card).toContain(formatCLP(deal.current_price));
        if (!platform || deal.game.min_price_platform === deal.platform) {
            // A ranked expensive variant must never replace the game's actual
            // minimum (Pokopia: used $110.824 versus new $66.990).
            expect(Math.round(Number(deal.current_price))).toBe(Math.round(Number(deal.game.min_price)));
        }
        if (deal.game.min_price && Number(deal.game.min_price) !== Number(deal.current_price)) {
            // El mínimo del catálogo es otra oferta: no puede ser la cifra de la tarjeta.
            expect(card).not.toContain(`>${formatCLP(deal.game.min_price)}<`);
        }
    });
    expect(html).not.toContain(DEAL.shallowGame);
    expect(html).not.toContain(DEAL.shortHistoryGame);
    const seeded = visible.find((d) => d.game.id === DEAL.gameId);
    if (seeded) {
        expect(dealBadgeLine(seeded)).toBe(DEAL.line);
        expect(html).toContain(DEAL.line);
    }
}

test.describe('HTML del servidor', () => {
    test('los juegos sembrados que no califican no son ofertas en la API', async ({ request }) => {
        for (const platform of [undefined, DEAL.platform]) {
            const ids = (await apiDeals(request, platform)).results.map((d) => d.game.id);
            expect(ids).not.toContain(DEAL.shallowGameId);
            expect(ids).not.toContain(DEAL.shortHistoryGameId);
        }
    });

    test('/ofertas publica la frase, la regla y cada oferta con su rebaja', async ({ request }) => {
        const res = await request.get('/ofertas', { headers: { 'User-Agent': 'GPTBot' } });
        expect(res.status()).toBe(200);

        const html = await serverHtml(request, '/ofertas');
        const api = await apiDeals(request);
        // «hoy» o «del <fecha>» según la fecha de la tanda (`dealsHeading`):
        // la base de dev puede no haber recalculado hoy.
        expect(html).toContain(`>${dealsHeading(undefined, api)}</h1>`);
        expect(html).toContain('El precio típico considera el historial del mínimo del juego en esa consola, entre todas las tiendas y condiciones.');
        // La aclaración de los totales va dentro de la (i), junto a ellos.
        const disclosure = html.slice(html.indexOf('pio-info-heading'), html.indexOf('</details>', html.indexOf('pio-info-heading')));
        expect(disclosure).toContain('Estos totales son del catálogo completo; la grilla de abajo sigue tus filtros y preferencias.');
        expect(html).toContain('Solo aparece como oferta el producto más barato disponible del juego en esa consola');
        expect(html).toMatch(/\d+ juegos? (están|está|estaban|estaba) al menos 15% bajo su precio típico de los últimos 90 días\./);
        expect(html).toMatch(/href="\/juego\/[a-z0-9-]+-\d+\?platform=[a-z0-9-]+"/);
        expectListsDeals(html, api);
        // «Registrado», no «histórico»: la serie empieza cuando PIO empezó a medir.
        expect(html).not.toContain('Mínimo histórico');
        if (api.results.some((d) => d.is_all_time_low)) expect(html).toContain('Mínimo registrado');
        const [top] = api.results;
        expect(html).toContain(`−${Math.round(top.discount_pct)}%`);
        // La lista «Ofertas por consola» (tras la (i)) enlaza cada página de ofertas.
        expect(html).toMatch(/href="\/ofertas\/[a-z0-9-]+"/);
        // El layout emite «index, follow» por defecto; lo que no puede haber es noindex.
        expect(robotsOf(html) ?? '').not.toMatch(/noindex/);
    });

    test('los enlaces por consola van tras la (i), son TODAS las consolas con ofertas y llevan su conteo', async ({ request }) => {
        const api = await apiDeals(request);
        // `platforms` es la lista completa del día: puede traer consolas que no
        // llegan a las 60 tarjetas, y esas también necesitan su enlace. Son el
        // único enlace interno a `/ofertas/<consola>`: quitarlos dejaría esas
        // páginas solo en el sitemap.
        expect(api.platforms?.length).toBeGreaterThan(0);
        const catalog = (await (await request.get(`${API}/platforms/`)).json()).results as Platform[];
        const chips = dealConsoleChips(api, catalog);
        expect(chips.map((c) => c.platform.slug)).toEqual(api.platforms!.map((p) => p.slug));

        for (const path of ['/ofertas', `/ofertas/${DEAL.platform}`]) {
            const html = await serverHtml(request, path);
            // Dentro del <details> de la (i) del título, no en un selector suelto.
            const disclosure = html.slice(
                html.indexOf('pio-info-heading'),
                html.indexOf('</details>', html.indexOf('pio-info-heading')),
            );
            expect(disclosure).toContain('aria-label="Ofertas por consola"');
            // Mismo orden que la API, con o sin consola en la URL.
            expect([...disclosure.matchAll(/data-deal-chip="([^"]+)"/g)].map((m) => m[1])).toEqual(
                chips.map((c) => c.platform.slug),
            );
            for (const chip of chips) {
                // «PlayStation 5 (389)»
                expect(html).toContain(escapeHtml(dealConsoleLinkLabel(chip)));
                expect(html).toContain(`href="/ofertas/${chip.platform.slug}"`);
            }
        }
    });

    test('/ofertas publica CollectionPage, ItemList de las tarjetas y BreadcrumbList', async ({ request }) => {
        const blocks = await jsonLdBlocks(request, '/ofertas');
        expect(blocks.map((b) => b['@type'])).toEqual(
            expect.arrayContaining(['CollectionPage', 'ItemList', 'BreadcrumbList']),
        );
        const list = blocks.find((b) => b['@type'] === 'ItemList') as {
            itemListElement: Record<string, unknown>[];
        };
        const api = await apiDeals(request);
        expect(list.itemListElement.map((e) => e.name)).toEqual(api.results.slice(0, DEALS_PAGE_SIZE).map((d) => d.game.name));
        // Coherente para todas las tarjetas: posición, nombre y URL, sin precios
        // (la tarjeta no siempre conoce el desglose de la oferta).
        list.itemListElement.forEach((e, i) => {
            expect(Object.keys(e).sort()).toEqual(['@type', 'name', 'position', 'url']);
            expect(e.position).toBe(i + 1);
        });
    });

    test('/ofertas/<consola de una recomendación> filtra por consola y se indexa', async ({ request }) => {
        const [top] = (await apiDeals(request)).results;
        const platforms = (await (await request.get(`${API}/platforms/`)).json()).results as Platform[];
        const platform = platforms.find((p) => p.slug === top.platform)!;
        const path = `/ofertas/${platform.slug}`;

        const res = await request.get(path, { headers: { 'User-Agent': 'GPTBot' } });
        expect(res.status()).toBe(200);
        const html = await serverHtml(request, path);
        const name = escapeHtml(platform.long_name || platform.display_name);
        const api = await apiDeals(request, platform.slug);
        expect(html).toContain(`>${escapeHtml(dealsHeading(platform, api))}</h1>`);
        expect(html).toContain(`de ${name}`);

        expect(api.results.every((d) => d.platform === platform.slug)).toBe(true);
        expectListsDeals(html, api, platform);
        // El subconjunto por consola vuelve a calcular sus percentiles.
        // Las tarjetas deben coincidir con su propia respuesta de la API.
        expect(html).toContain(`href="${gamePath(api.results[0].game, platform.slug)}"`);
        // Cada tarjeta abre la ficha en esa consola.
        const others = new RegExp(`href="/juego/[a-z0-9-]+-\\d+\\?platform=(?!${platform.slug}")[a-z0-9-]+"`);
        expect(html).not.toMatch(others);
        // El layout emite «index, follow» por defecto; lo que no puede haber es noindex.
        expect(robotsOf(html) ?? '').not.toMatch(/noindex/);
    });

    test('una consola sin ofertas responde 200 con el estado vacío y noindex', async ({ request }) => {
        const platform = await consoleWithoutDeals(request);
        test.skip(!platform, 'Todas las consolas tienen ofertas hoy: no hay con qué probar el estado vacío');
        if (!platform) return;
        const res = await request.get(`/ofertas/${platform.slug}`, { headers: { 'User-Agent': 'GPTBot' } });
        expect(res.status()).toBe(200);
        const html = await serverHtml(request, `/ofertas/${platform.slug}`);
        expect(html).toContain('Hoy no hay juegos de');
        expect(html).toContain('15% bajo su precio típico.');
        expect(html).toContain('href="/search"');
        expect(html).not.toContain('data-deal-card');
        expect(robotsOf(html)).toMatch(/noindex/);
    });

    test('una consola que no existe es un 404 de verdad', async ({ request }) => {
        const res = await request.get('/ofertas/consola-que-no-existe');
        expect(res.status()).toBe(404);
    });
});

/* ── El explorador: mismos filtros que las galerías de consola ──────────────
 * Esto sí corre en el navegador: el sidebar y las peticiones con `deals=1` los
 * monta `GameExplorer` al hidratar. Se miran las peticiones reales (no mocks)
 * porque lo que se prueba es justamente que salgan con `deals=1`.
 */

/** Títulos de las secciones del sidebar de escritorio, en orden. */
async function sidebarSections(page: Page): Promise<string[]> {
    const sections = page.locator('[data-explorer-sidebar] [data-filter-section]');
    await expect(sections.first()).toBeVisible();
    return sections.evaluateAll((els) => els.map((el) => el.getAttribute('data-filter-section') ?? ''));
}

/** ¿Es una petición del listado de juegos (no de facets) con `deals=1`? */
const isDealsListing = (req: Request, extra: (params: URLSearchParams) => boolean = () => true) => {
    const url = new URL(req.url());
    return /\/api\/games\/$/.test(url.pathname) && url.searchParams.get('deals') === '1' && extra(url.searchParams);
};

/** Cambia el orden a «Menor precio» (saca al explorador del modo estático) y
 *  devuelve la respuesta de la petición que eso dispara. */
async function orderByLowestPrice(page: Page): Promise<{ req: Request; body: PaginatedResponse<Game> }> {
    const requestPromise = page.waitForRequest((r) =>
        isDealsListing(r, (p) => p.get('ordering') === 'min_price'));
    await page.getByRole('textbox', { name: 'Ordenar por' }).click();
    await page.getByRole('option', { name: 'Menor precio' }).click();
    const req = await requestPromise;
    const res = await req.response();
    expect(res?.ok()).toBe(true);
    return { req, body: await res!.json() };
}

test.describe('/ofertas en el navegador: GameExplorer acotado a ofertas', () => {
    test.beforeEach(async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 900 });
    });

    test('el sidebar ofrece los mismos filtros que la galería de una consola, sin «En oferta»', async ({ page }) => {
        // Los títulos se leen de la landing en vez de escribirlos aquí: si las
        // galerías ganan o pierden un filtro, /ofertas tiene que seguirlas.
        await page.goto(`/juegos/${DEAL.platform}`);
        const landing = await sidebarSections(page);
        expect(landing).toContain('Ofertas');

        await page.goto('/ofertas');
        const deals = await sidebarSections(page);
        // «En oferta» (`on_sale`) es el mismo filtro que la página ya aplica
        // (`deals=1`): aquí sería redundante y no se ofrece.
        expect(deals).not.toContain('Ofertas');
        const shared = landing.filter((t) => t !== 'Ofertas');
        expect(shared.length).toBeGreaterThanOrEqual(2);
        for (const title of shared) expect(deals).toContain(title);
        // Los controles de esas secciones, no solo sus títulos.
        await expect(page.locator('[data-explorer-sidebar]').getByPlaceholder('Mín')).toBeVisible();
        await expect(page.locator('[data-explorer-sidebar]').getByRole('slider')).toBeVisible();
    });

    test('el orden por defecto es «Recomendados» y los facets se piden con deals=1', async ({ page }) => {
        const facets = page.waitForRequest((r) => {
            const url = new URL(r.url());
            return url.pathname.endsWith('/api/games/facets/') && url.searchParams.get('deals') === '1';
        });
        await page.goto('/ofertas');
        await facets;
        await expect(page.getByRole('textbox', { name: 'Ordenar por' })).toHaveValue('Recomendados');
        await page.getByRole('textbox', { name: 'Ordenar por' }).click();
        // Los demás órdenes siguen ahí.
        const discountOptions = page.getByRole('option').filter({ hasText: /^Mayor descuento/ });
        await expect(discountOptions).toHaveText(['Mayor descuento bruto', 'Mayor descuento porcentual']);
        await expect(page.getByRole('option', { name: 'Menor precio' })).toBeVisible();
        await expect(page.getByRole('option', { name: 'Más populares' })).toBeVisible();
    });

    test('al cambiar el orden pide /api/games/ con deals=1 y las tarjetas siguen siendo de oferta', async ({ page }) => {
        await page.goto('/ofertas');
        const { body } = await orderByLowestPrice(page);
        expect(body.results.length).toBeGreaterThan(0);
        const first = dealFromGame(body.results[0]);
        expect(first, '¿backend sin `deal` en /api/games/?deals=1?').not.toBeNull();

        // La grilla interactiva reemplazó a la del servidor: la primera tarjeta
        // es la primera de la respuesta, con la línea de rebaja de SU oferta.
        const card = page.locator('[data-deal-card]').first();
        await expect(card).toContainText(first!.game.name);
        await expect(card.locator('[data-deal-line]')).toHaveText(` · ${dealBadgeLine(first!)}`);
        await expect(page.locator('[data-deal-card]')).toHaveCount(body.results.length);
        await expect(page.locator('[data-deal-line]')).toHaveCount(body.results.length);
    });

    test('permite alternar descuento bruto, porcentual y Recomendados conservando las tarjetas de la API', async ({ page, request }) => {
        await page.goto('/ofertas');
        await orderByLowestPrice(page);
        for (const [label, ordering] of [
            ['Mayor descuento bruto', '-deal_savings'],
            ['Mayor descuento porcentual', '-deal_discount'],
            ['Recomendados', 'recommended'],
        ]) {
            const pending = page.waitForResponse((res) =>
                isDealsListing(res.request(), (p) => p.get('ordering') === ordering));
            await page.getByRole('textbox', { name: 'Ordenar por' }).click();
            await page.getByRole('option', { name: label, exact: true }).click();
            const response = await pending;
            expect(response.ok()).toBe(true);
            expect(new URL(response.url()).searchParams.get('page')).toBe('1');
            const body = await response.json() as PaginatedResponse<Game>;
            await expect(page.locator('[data-deal-card]').first()).toContainText(body.results[0].name);
            if (ordering !== 'recommended') {
                const values = body.results.map((g) => Number(ordering === '-deal_savings' ? g.deal?.savings : g.deal?.discount_pct));
                expect(values).toEqual([...values].sort((a, b) => b - a));
                expect(body.count).toBeGreaterThan(DEALS_PAGE_SIZE);
                const next = page.waitForResponse((res) => isDealsListing(res.request(), (p) =>
                    p.get('ordering') === ordering && p.get('page') === '2'));
                await page.getByRole('button', { name: '2', exact: true }).click();
                const secondPage = await (await next).json() as PaginatedResponse<Game>;
                const secondValues = secondPage.results.map((g) => Number(ordering === '-deal_savings' ? g.deal?.savings : g.deal?.discount_pct));
                expect([...values, ...secondValues]).toEqual([...values, ...secondValues].sort((a, b) => b - a));
                expect(secondPage.results.every((g) => !body.results.some((first) => first.id === g.id))).toBe(true);
                await expect(page.locator('[data-deal-card]').first()).toContainText(secondPage.results[0].name);
            } else {
                const api = await apiDeals(request);
                expect(body.results.map((g) => g.id)).toEqual(api.results.slice(0, body.results.length).map((d) => d.game.id));
                expect(body.results.map((g) => [g.deal?.platform, g.deal?.condition, g.deal?.current_price]))
                    .toEqual(api.results.slice(0, body.results.length).map((d) => [d.platform, d.condition, d.current_price]));
            }
        }
    });

    test('la etiqueta «↓N%» junto al precio abre el detalle sin navegar a la ficha', async ({ page, request }) => {
        const api = await apiDeals(request);
        const [top] = api.results;
        await page.goto('/ofertas');
        const label = page.locator('[data-deal-card]').first().locator('[data-deal-label]');
        await expect(label).toContainText(`${Math.round(top.discount_pct)}%`);
        // A su izquierda, la consola del precio: logo + nombre corto (el
        // `display_name` de la API es el mismo abreviado del catálogo).
        const catalog = (await (await request.get(`${API}/platforms/`)).json()).results as Platform[];
        const short = catalog.find((p) => p.slug === top.platform)?.display_name;
        const consoleTag = page.locator('[data-deal-card]').first().locator(`[data-deal-console="${top.platform}"]`);
        await expect(consoleTag).toHaveText(short!);
        // Un click antes de hidratar puede perderse: se reintenta hasta que abra.
        // El aviso de cookies también es un `dialog`: se acota al del detalle.
        const dialog = page.getByRole('dialog').filter({ hasText: 'Precio típico' });
        await expect(async () => {
            if ((await label.getAttribute('aria-expanded')) !== 'true') await label.click();
            await expect(dialog).toBeVisible({ timeout: 1000 });
        }).toPass();
        await expect(dialog).toContainText(formatCLP(top.typical_price));
        await expect(dialog).toContainText(formatCLP(top.savings));
        // La tarjeta es un enlace a la ficha: abrir la (i) no puede navegar.
        await expect(page).toHaveURL(/\/ofertas$/);
    });

    test('elegir un género pide /api/games/ con deals=1 y ese género', async ({ page }) => {
        await page.goto('/ofertas');
        const genres = page.locator('[data-explorer-sidebar] [data-filter-section="Género"]').getByRole('checkbox');
        // «Todos» + los géneros, que llegan de /api/genres/ al hidratar.
        await expect.poll(() => genres.count()).toBeGreaterThan(1);
        const request = page.waitForRequest((r) => isDealsListing(r, (p) => !!p.get('genres')));
        await genres.nth(1).check();
        const req = await request;
        expect((await req.response())?.ok()).toBe(true);
    });

    test('/ofertas/<consola> acota el explorador a esa consola además de a las ofertas', async ({ page, request }) => {
        const platforms = (await (await request.get(`${API}/platforms/`)).json()).results as Platform[];
        const platform = platforms.find((p) => p.slug === DEAL.platform)!;
        await page.goto(`/ofertas/${platform.slug}`);
        // Sin selector de consola: la fija la URL, como en /juegos/<consola>.
        expect(await sidebarSections(page)).not.toContain('Plataforma');
        const { req, body } = await orderByLowestPrice(page);
        expect(new URL(req.url()).searchParams.get('platforms')).toBe(String(platform.id));
        for (const game of body.results) expect(game.deal?.platform).toBe(platform.slug);
    });
});

test.describe('enlaces hacia /ofertas', () => {
    test('la portada renueva su selección y caché de preferencias al cambiar el día', async ({ page, request }) => {
        const source = await apiDeals(request);
        const start = new Date();
        await page.clock.install({ time: start });
        let calls = 0;
        await page.route('**/api/deals/**', async (route) => {
            calls += 1;
            await route.fulfill({ json: {
                ...source, count: 1,
                results: [{ ...source.results[0], game: { ...source.results[0].game, name: `Selección diaria ${calls}` } }],
            } });
        });
        await page.goto('/');
        const section = page.locator('[data-home-deals]');
        await page.getByRole('radiogroup', { name: 'Formato' }).first().getByText('Físico', { exact: true }).click();
        await expect(section).toContainText('Selección diaria 1');
        await page.clock.setSystemTime(new Date(start.getTime() + 86_400_000));
        await page.clock.fastForward(60_001);
        await expect(section).toContainText('Selección diaria 2');
        await page.getByRole('radiogroup', { name: 'Formato' }).first().getByText('Todo', { exact: true }).click();
        await expect(section).toContainText('Selección diaria 3');
        expect(calls).toBe(3);
    });

    test('Ofertas de hoy responde al formato, estado y ubicación de la página', async ({ page }) => {
        await page.goto('/');
        const section = page.locator('[data-home-deals]');
        const checkUpdate = async (condition: string, locations: string | null, action: () => Promise<void>) => {
            const pending = page.waitForResponse((response) => {
                const url = new URL(response.url());
                return url.pathname === '/api/deals/' && url.searchParams.get('homepage') === '1'
                    && url.searchParams.get('condition') === condition
                    && url.searchParams.get('seller_locations') === locations;
            });
            await action();
            const response = await pending;
            expect(response.ok()).toBe(true);
            const body = await response.json() as DealsResponse;
            await expect(section.locator('[data-deal-card]')).toHaveCount(Math.min(8, body.results.length));
            for (const [i, deal] of body.results.slice(0, 8).entries()) {
                await expect(section.locator('[data-deal-card]').nth(i)).toContainText(deal.game.name);
            }
            if (!body.results.length) await expect(section).toContainText('No hay ofertas con los filtros seleccionados.');
        };
        await checkUpdate('physical', null, () => page.getByRole('radiogroup', { name: 'Formato' }).first().getByText('Físico', { exact: true }).click());
        await page.getByRole('button', { name: 'Solo esenciales' }).click({ timeout: 1000 }).catch(() => {});
        await page.getByRole('button', { name: 'Preferencias' }).click();
        await checkUpdate('used', null, () => page.getByRole('radiogroup', { name: 'Estado del juego' }).getByText('Usados', { exact: true }).click());
        await checkUpdate('used', 'national,digital,regions', () => page.getByRole('button', { name: 'Tiendas internacionales', exact: true }).click());
        await page.keyboard.press('Escape');
        await checkUpdate('digital', 'national,digital,regions', () => page.getByRole('radiogroup', { name: 'Formato' }).first().getByText('Digital', { exact: true }).click());
    });

    test('Ofertas de hoy ignora respuestas antiguas y restaura los datos al quitar filtros', async ({ page, request }) => {
        const source = await apiDeals(request);
        let releaseOld!: () => void;
        let oldFinished!: () => void;
        const oldGate = new Promise<void>((resolve) => { releaseOld = resolve; });
        const oldSettled = new Promise<void>((resolve) => { oldFinished = resolve; });
        const calls: string[] = [];
        await page.route('**/api/deals/**', async (route) => {
            const condition = new URL(route.request().url()).searchParams.get('condition')!;
            calls.push(condition);
            if (condition === 'physical') await oldGate;
            const name = condition === 'physical' ? 'Oferta física antigua' : 'Oferta digital actual';
            await route.fulfill({ json: { ...source, count: 1, results: [{ ...source.results[0], game: { ...source.results[0].game, name } }] } }).catch(() => {});
            if (condition === 'physical') oldFinished();
        });
        await page.goto('/');
        const section = page.locator('[data-home-deals]');
        const initialLinks = await section.locator('[data-deal-card] > a').evaluateAll((links) => links.map((link) => link.getAttribute('href') ?? ''));
        expect(initialLinks.length).toBeGreaterThan(0);
        const format = page.getByRole('radiogroup', { name: 'Formato' }).first();
        const oldRequest = page.waitForRequest((r) => r.url().includes('/api/deals/') && r.url().includes('condition=physical'));
        await format.getByText('Físico', { exact: true }).click();
        await oldRequest;
        await expect(page.getByTestId('home-deals-loading')).toBeVisible();
        await format.getByText('Digital', { exact: true }).click();
        await expect(section.locator('[data-deal-card]')).toHaveCount(1);
        await expect(section).toContainText('Oferta digital actual');
        releaseOld();
        await oldSettled;
        await expect(section).not.toContainText('Oferta física antigua');
        await format.getByText('Todo', { exact: true }).click();
        await expect(section.locator('[data-deal-card]')).toHaveCount(initialLinks.length);
        for (const [i, href] of initialLinks.entries()) {
            await expect(section.locator('[data-deal-card] > a').nth(i)).toHaveAttribute('href', href);
        }
        await format.getByText('Digital', { exact: true }).click();
        await expect(section).toContainText('Oferta digital actual');
        expect(calls).toEqual(['physical', 'digital']);
    });

    test('Ofertas de hoy aplica preferencias guardadas y muestra el fallo sin ofertas ajenas al filtro', async ({ page }) => {
        await page.addInitScript(() => {
            localStorage.setItem('pio_format', 'digital');
            localStorage.setItem('pio_international', 'false');
        });
        const calls: URL[] = [];
        await page.route('**/api/deals/**', async (route) => {
            calls.push(new URL(route.request().url()));
            await route.fulfill({ status: 500, json: { detail: 'offline' } });
        });
        await page.goto('/');
        const section = page.locator('[data-home-deals]');
        await expect(section).toContainText('No se pudieron cargar las ofertas.');
        await expect(section.locator('[data-deal-card]')).toHaveCount(0);
        expect(calls).toHaveLength(1);
        expect(calls[0].searchParams.get('condition')).toBe('digital');
        expect(calls[0].searchParams.get('seller_locations')).toBe('national,digital,regions');
    });

    test('el Navbar de escritorio enlaza Ofertas', async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 800 });
        await page.goto('/search');
        // `nav.navbar-bg` y no `getByRole('navigation')`: /ofertas tiene además
        // su propio <nav> de chips por consola.
        const link = page.locator('nav.navbar-bg').getByRole('link', { name: 'Ofertas', exact: true });
        await expect(link).toBeVisible();
        await link.click();
        // La navegación de cliente espera el payload de /ofertas (60 tarjetas, y en
        // dev además la compilación de la ruta): más que los 5 s por defecto.
        await expect(page).toHaveURL(/\/ofertas$/, { timeout: 30_000 });
        await expect(
            page.getByRole('heading', { level: 1, name: /^Ofertas de videojuegos en Chile (hoy|del )/ }),
        ).toBeVisible();
    });

    test('el menú móvil enlaza Ofertas', async ({ page }) => {
        await page.setViewportSize({ width: 375, height: 800 });
        await page.goto('/search');
        // En móvil el único botón de la barra es el burger (ver navigation.spec).
        await page.locator('nav.navbar-bg').getByRole('button').last().click();
        const link = page.getByRole('dialog').getByRole('link', { name: 'Ofertas' });
        await expect(link).toBeVisible();
        await link.click();
        // La navegación de cliente espera el payload de /ofertas (60 tarjetas, y en
        // dev además la compilación de la ruta): más que los 5 s por defecto.
        await expect(page).toHaveURL(/\/ofertas$/, { timeout: 30_000 });
    });

    test('el Footer enlaza Ofertas en «Información»', async ({ request }) => {
        const html = await serverHtml(request, '/about');
        const footer = html.slice(html.lastIndexOf('<footer'));
        expect(footer).toContain('href="/ofertas"');
    });

    test('la home tiene «Ofertas de hoy» con las primeras ofertas y «Ver todas»', async ({ request }) => {
        const html = await serverHtml(request, '/');
        const api = await (await request.get(`${API}/deals/?homepage=1`)).json() as DealsResponse;
        // «Ofertas de hoy», u «Ofertas del <fecha>» si la tanda no es de hoy.
        const start = html.indexOf(`>${dealsSectionTitle(api)}<`);
        expect(start).toBeGreaterThan(-1);
        const end = html.indexOf('Populares esta semana', start);
        const section = html.slice(start, end > -1 ? end : undefined);
        const top = api.results.slice(0, 8);
        for (const deal of top) {
            expect(section).toContain(escapeHtml(dealBadgeLine(deal)));
            expect(section).toContain(escapeHtml(deal.game.name));
        }
        expect(section.match(/data-deal-card/g)?.length).toBe(top.length);
        expect(section).toContain('href="/ofertas"');
        const all = await apiDeals(request);
        expect(all.results.some((d) => d.game.name === 'E2E Oferta Paginada 01')).toBe(true);
        expect(section).not.toContain('E2E Oferta Paginada 01');
    });

    test('el sitemap incluye /ofertas y las consolas con ofertas', async ({ request }) => {
        const xml = await (await request.get('/sitemap.xml')).text();
        expect(xml).toMatch(/<loc>[^<]*\/ofertas<\/loc>/);
        // Todas las consolas del día (`platforms`), no solo las de las tarjetas.
        const slugs = dealConsoleSlugs(await apiDeals(request));
        expect(slugs.length).toBeGreaterThan(0);
        for (const slug of slugs) {
            expect(xml).toMatch(new RegExp(`<loc>[^<]*/ofertas/${slug}</loc>`));
        }
    });

    test('llms.txt resume las ofertas del día', async ({ request }) => {
        const text = await (await request.get('/llms.txt')).text();
        const api = await apiDeals(request);
        // llms.txt cachea su fetch de ofertas 1 h y el cálculo no lo revalida:
        // justo después de un `build_daily_deals` puede citar la tanda
        // anterior. Lo que no puede es llamarla «de hoy»: o el título coincide
        // con el de la API, o lleva la fecha de su propia tanda.
        const heading = text.match(/^## (Ofertas (?:de hoy|del \d{1,2} de [a-z]+ de \d{4}))$/m)?.[1];
        expect(heading).toBeTruthy();
        expect(text).toContain('al menos 15% bajo su precio mínimo típico de los últimos 90 días');
        if (heading === dealsSectionTitle(api)) {
            const [first] = api.results;
            expect(text).toContain(first.game.name.replace(/[[\]]/g, '\\$&'));
        }
    });
});

test.describe('«En oferta» en la galería de una consola', () => {
    test.beforeEach(async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 900 });
    });

    test('filtra exactamente los juegos con la etiqueta de rebaja', async ({ page, request }) => {
        // «En oferta» ya no es «bajó respecto del precio anterior»: es lo mismo
        // que /ofertas. La consola sale de la API (la sembrada si tiene ofertas).
        const withDeals = (await apiDeals(request)).platforms ?? [];
        expect(withDeals.length, '¿sin ofertas calculadas? correr seed_e2e').toBeGreaterThan(0);
        const slug = withDeals.some((p) => p.slug === DEAL.platform)
            ? DEAL.platform
            : withDeals[0].slug;
        const platforms = (await (await request.get(`${API}/platforms/`)).json()).results as Platform[];
        const platform = platforms.find((p) => p.slug === slug)!;

        await page.goto(`/juegos/${slug}`);
        const listing = page.waitForRequest((r) => {
            const url = new URL(r.url());
            return /\/api\/games\/$/.test(url.pathname) && url.searchParams.get('on_sale') === '1';
        });
        const checkbox = page.locator('[data-explorer-sidebar] [data-filter-section="Ofertas"]')
            .getByRole('checkbox', { name: 'En oferta' });
        // Un click antes de hidratar puede perderse: se reintenta hasta que quede.
        await expect(async () => {
            await checkbox.check();
            await expect(checkbox).toBeChecked({ timeout: 1000 });
        }).toPass();
        const req = await listing;
        const res = await req.response();
        expect(res?.ok()).toBe(true);
        const body: PaginatedResponse<Game> = await res!.json();
        const params = new URL(req.url()).searchParams;
        expect(params.get('platforms')).toBe(String(platform.id));
        expect(params.get('deals')).toBeNull();

        // Todas las tarjetas son de oferta y llevan «↓N% (i)».
        expect(body.results.length).toBeGreaterThan(0);
        expect(body.results.every((g) => g.deal)).toBe(true);
        await expect(page.locator('[data-deal-card]')).toHaveCount(body.results.length);
        await expect(page.locator('[data-deal-label]')).toHaveCount(body.results.length);
        // Fuera de /ofertas no hay fecha de la tanda que diga si es de hoy.
        await expect(page.locator('[data-deal-age]', { hasText: 'Nueva hoy' })).toHaveCount(0);

        // El conteo es el de la API con `on_sale=1`, y el de `deals=1` (mismo
        // filtro), con los mismos filtros globales que mandó el explorador.
        const count = async (swap: Record<string, string | null>) => {
            const q = new URLSearchParams(params);
            for (const [k, v] of Object.entries(swap)) {
                if (v === null) q.delete(k); else q.set(k, v);
            }
            return ((await (await request.get(`${API}/games/?${q}`)).json()) as PaginatedResponse<Game>).count;
        };
        expect(body.count).toBe(await count({}));
        expect(body.count).toBe(await count({ on_sale: null, deals: '1' }));
    });
});

/* Fuera de /ofertas la tarjeta muestra su `min_price` (el más barato bajo los
   filtros) y la API le añade `deal` SOLO si esa cifra ES la oferta del día
   (misma consola, condición y precio). La regla vive en el backend; aquí se
   exige que cada tarjeta lleve la etiqueta exactamente cuando su resultado de
   la API trae `deal`, con el mismo porcentaje. Sin suponer datos: se lee la
   API primero. */
test.describe('La rebaja en toda tarjeta cuyo precio es la oferta', () => {
    const LANDING_ORDERING = '-traffic_score,name';

    /** Una consola cuya página 1 de la landing tiene alguna tarjeta con `deal`,
     *  probando primero las que más ofertas tienen. */
    async function landingWithDeals(request: APIRequestContext) {
        const deals = await apiDeals(request);
        const { results: platforms } = (await (await request.get(`${API}/platforms/`)).json()) as { results: Platform[] };
        const bySlug = new Map(platforms.map((p) => [p.slug, p]));
        const slugs = [...(deals.platforms ?? [])].sort((a, b) => b.count - a.count).map((p) => p.slug);
        for (const slug of slugs) {
            const platform = bySlug.get(slug);
            if (!platform) continue;
            const page: PaginatedResponse<Game> = await (await request.get(
                `${API}/games/?platforms=${platform.id}&ordering=${encodeURIComponent(LANDING_ORDERING)}&page=1&page_size=24`,
            )).json();
            if (page.results.some((g) => g.deal)) return { platform, games: page.results };
        }
        return null;
    }

    async function expectLabelsMatchApi(cards: (game: Game) => ReturnType<Page['locator']>, games: Game[]) {
        for (const game of games) {
            const card = cards(game);
            const n = await card.count();
            expect(n, `tarjeta de ${game.name}`).toBeGreaterThan(0);
            for (let i = 0; i < n; i++) {
                const label = card.nth(i).locator('[data-deal-label]');
                if (game.deal) {
                    await expect(label, `rebaja de ${game.name}`).toHaveCount(1);
                    await expect(label).toContainText(`${Math.round(game.deal.discount_pct)}%`);
                    await expect(label.locator('[data-deal-age]', { hasText: 'Nueva hoy' })).toHaveCount(0);
                } else {
                    await expect(label, `${game.name} no es la oferta`).toHaveCount(0);
                }
            }
        }
    }

    test('la landing de una consola etiqueta exactamente las tarjetas con `deal`', async ({ page, request }) => {
        const found = await landingWithDeals(request);
        test.skip(!found, 'Ninguna landing tiene en su página 1 una tarjeta cuyo precio sea la oferta.');
        const { platform, games } = found!;

        await page.goto(`/juegos/${platform.slug}`);
        // La landing solo lista la grilla: ninguna otra rebaja en la página.
        const grid = page.locator('main');
        await expectLabelsMatchApi(
            (g) => grid.locator(`a[href="${gamePath(g, g.min_price_platform ?? platform.slug)}"]`),
            games,
        );
        await expect(grid.locator('[data-deal-label]')).toHaveCount(games.filter((g) => g.deal).length);
    });

    test('el HTML del servidor de la landing trae el detalle de cada rebaja (crawlers)', async ({ request }) => {
        const found = await landingWithDeals(request);
        test.skip(!found, 'Ninguna landing tiene en su página 1 una tarjeta cuyo precio sea la oferta.');
        const { platform, games } = found!;

        const html = await serverHtml(request, `/juegos/${platform.slug}`);
        const withDeal = games.filter((g) => g.deal);
        expect(html.match(/data-deal-line/g)?.length ?? 0).toBe(withDeal.length);
        for (const game of withDeal) {
            expect(html).toContain(escapeHtml(dealBadgeLine({ ...game.deal!, game })));
        }
    });

    test('la home etiqueta Destacados y Populares según su `deal`', async ({ page, request }) => {
        const trending: Game[] = (await (await request.get(`${API}/games/trending/`)).json()).results;
        const featured: Game[] = (await (await request.get(`${API}/games/featured/`)).json()).results;

        await page.goto('/');
        const populares = page.locator('.mantine-Container-root', {
            has: page.getByRole('heading', { name: 'Populares esta semana' }),
        });
        await expectLabelsMatchApi(
            (g) => populares.locator(`a[href="${gamePath(g, g.min_price_platform)}"]`),
            trending.slice(0, 8),
        );
        if (featured.length > 0) {
            const destacados = page.locator('.mantine-Container-root', {
                has: page.getByRole('heading', { name: 'Juegos Destacados' }),
            });
            // El carrusel clona tarjetas para el bucle: cada copia cumple igual.
            await expectLabelsMatchApi(
                (g) => destacados.locator(`a[href="${gamePath(g, g.min_price_platform)}"]`),
                featured,
            );
        }
    });
});

test.describe('Paginación de ofertas', () => {
    async function offerPage(request: APIRequestContext, page: number, platform?: number) {
        const params = new URLSearchParams({ deals: '1', ordering: 'recommended', page: String(page), page_size: '24' });
        if (platform) params.set('platforms', String(platform));
        const response = await request.get(`${API}/games/?${params}`);
        expect(response.ok()).toBe(true);
        return response.json() as Promise<PaginatedResponse<Game>>;
    }

    function expectPage(html: string, games: Game[]) {
        const cards = dealCardsHtml(html);
        expect(cards).toHaveLength(games.length);
        games.forEach((game, index) => {
            expect(cards[index]).toContain(escapeHtml(game.name));
            expect(cards[index]).toContain(escapeHtml(dealBadgeLine(dealFromGame(game)!)));
        });
    }

    test('HTML paginado, última página y JSON-LD coinciden con la API y superan el tope de 60', async ({ request }) => {
        const first = await offerPage(request, 1);
        expect(first.count, 'seed_e2e debe aportar varias páginas de ofertas').toBeGreaterThan(60);
        const second = await offerPage(request, 2);
        const lastNumber = Math.ceil(first.count / DEALS_PAGE_SIZE);
        const last = await offerPage(request, lastNumber);
        expect(new Set([...first.results, ...second.results].map((g) => g.id)).size).toBe(48);
        for (const [page, body] of [[1, first], [2, second], [lastNumber, last]] as const) {
            const path = dealsPagePath(undefined, page);
            const html = await serverHtml(request, path);
            expectPage(html, body.results);
            expect(html).toContain('aria-label="Paginación"');
            if (page > 1) {
                expect(robotsOf(html)).toMatch(/noindex/);
                expect(html).toContain(`rel="canonical" href=`);
                expect(html).toContain(`${path}"`);
            }
        }
        expect(last.results.length).toBe(first.count - (lastNumber - 1) * DEALS_PAGE_SIZE);
        const showcase = new Set((await apiDeals(request)).results.map((d) => d.game.id));
        expect(last.results.some((g) => !showcase.has(g.id))).toBe(true);
        const blocks = await jsonLdBlocks(request, '/ofertas/pagina/2');
        const list = blocks.find((b) => b['@type'] === 'ItemList') as { itemListElement: { name: string }[] };
        expect(list.itemListElement.map((e) => e.name)).toEqual(second.results.map((g) => g.name));
    });

    test('la página por consola tiene sus propios enlaces y resultados', async ({ request }) => {
        const { results } = await (await request.get(`${API}/platforms/`)).json() as { results: Platform[] };
        const platform = results.find((p) => p.slug === DEAL.platform)!;
        const second = await offerPage(request, 2, platform.id);
        const path = dealsPagePath(platform.slug, 2);
        const html = await serverHtml(request, path);
        expectPage(html, second.results);
        expect(html).toContain(`href="${dealsPagePath(platform.slug)}"`);
        expect(html).toContain(`href="${dealsPagePath(platform.slug, 3)}"`);
        expect(html).toContain('página 2');
        expect(robotsOf(html)).toMatch(/noindex/);
    });

    test('los enlaces funcionan sin JavaScript y la página se conserva al recargar', async ({ browser, baseURL }) => {
        const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
        try {
            const page = await context.newPage();
            await page.goto('/ofertas');
            await expect(page.locator('[data-deal-card]')).toHaveCount(24);
            await page.getByRole('navigation', { name: 'Paginación', exact: true }).getByRole('link', { name: 'Página siguiente' }).click();
            await expect(page).toHaveURL(/\/ofertas\/pagina\/2$/);
            await expect(page.locator('[data-deals-range]')).toContainText('25–48');
            await page.reload();
            await expect(page.locator('[data-deal-card]')).toHaveCount(24);
            await expect(page.locator('[data-deals-range]')).toContainText('25–48');
            await page.getByRole('navigation', { name: 'Paginación', exact: true }).getByRole('link', { name: 'Página anterior' }).click();
            await expect(page).toHaveURL(/\/ofertas$/);
        } finally {
            await context.close();
        }
    });

    test('las preferencias globales siguen aplicadas al entrar directamente a una página interior', async ({ page }) => {
        await page.context().addCookies([{
            name: 'pio_prefs', value: JSON.stringify({ condition: 'new', format: 'physical', digital: 'all', international: true, national: true, region: null }),
            domain: new URL(test.info().project.use.baseURL!).hostname, path: '/',
        }]);
        const filtered = page.waitForResponse((res) => isDealsListing(res.request(), (p) => p.get('condition') === 'new' && p.get('page') === '1'));
        await page.goto('/ofertas/pagina/2');
        expect((await filtered).ok()).toBe(true);
        await expect(page.locator('[data-deal-card]')).toHaveCount(24);
        await expect(page.locator('[data-deals-range]')).toContainText('1–24');
    });

    test('redirige la primera página y devuelve 404 para páginas inválidas o inexistentes', async ({ request }) => {
        for (const path of ['/ofertas/pagina/1', `/ofertas/${DEAL.platform}/pagina/1`]) {
            const response = await request.get(path, { maxRedirects: 0 });
            expect(response.status()).toBe(308);
            expect(response.headers().location).toBe(path.replace('/pagina/1', ''));
        }
        for (const suffix of ['0', '-1', 'abc', '99999999', '9007199254740992']) {
            expect((await request.get(`/ofertas/pagina/${suffix}`)).status()).toBe(404);
        }
        expect((await request.get('/ofertas/no-existe/pagina/2')).status()).toBe(404);
    });

    test('el modo interactivo conserva orden y filtros al avanzar y los cambios vuelven a página 1', async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 900 });
        await page.goto('/ofertas/pagina/2');
        await orderByLowestPrice(page);
        const changed = page.waitForResponse((res) => isDealsListing(res.request(), (p) => p.get('price_min') === '1' && p.get('page') === '1'));
        await page.locator('[data-explorer-sidebar]').getByPlaceholder('Mín').fill('1');
        await page.locator('[data-explorer-sidebar]').getByPlaceholder('Mín').press('Tab');
        expect((await changed).ok()).toBe(true);
        const next = page.waitForResponse((res) => isDealsListing(res.request(), (p) => p.get('page') === '2'));
        await page.getByRole('button', { name: '2', exact: true }).click();
        const response = await next;
        const url = new URL(response.url());
        expect(url.searchParams.get('page_size')).toBe('24');
        expect(url.searchParams.get('price_min')).toBe('1');
        expect(url.searchParams.get('ordering')).toBe('min_price');
        const body = await response.json() as PaginatedResponse<Game>;
        await expect(page.locator('[data-deal-card]')).toHaveCount(24);
        await expect(page.locator('[data-deal-card]').first()).toContainText(body.results[0].name);
        await expect(page.locator('[data-deals-range]')).toContainText('25–48');
    });
});
