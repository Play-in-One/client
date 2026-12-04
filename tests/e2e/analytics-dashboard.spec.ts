import { test, expect } from '@playwright/test';

/**
 * Dashboard interno de analítica.
 *
 * Sin sesión staff no hay nada que ver, así que estos tests cubren la barrera y
 * el render con datos simulados. Los mocks de `/api/analytics/*` sí funcionan
 * aquí (a diferencia de los del catálogo): la página es cliente puro y pide sus
 * datos desde el navegador, no por SSR.
 */

const TODAY = '2026-08-27';

/* El fixture tiene que hablar el idioma de `AnalyticsSummary` (`lib/types.ts`),
   no uno parecido: `sessions` se llamaba `visitors` y `known_coverage` no
   existía. Con el nombre viejo, `AnalyticsClient` hacía
   `current.sessions.toLocaleString()` sobre `undefined` y la página entera
   reventaba — por eso caían los seis tests de este archivo, no solo el del KPI. */
const SUMMARY = {
    start: '2026-07-29',
    end: TODAY,
    rollup_ran_today: true,
    known_coverage: 62.5,
    current: {
        sessions: 1500, visitors_known: 900, visitors_new: 400, visits: 1800,
        page_views: 5200, events: 7000, included_scraper_events: 0, scraper_details_missing: 0, excluded_scraper_events: 75,
        bounces: 500, bounce_rate: 27.8, avg_visit_seconds: 195,
        game_views: 900, offer_clicks: 180, searches: 640, view_to_offer_rate: 20,
    },
    previous: {
        sessions: 1000, visitors_known: 600, visitors_new: 300, visits: 1200,
        page_views: 3900, events: 5000, included_scraper_events: 0, scraper_details_missing: 0,
        bounces: 400, bounce_rate: 33.3, avg_visit_seconds: 150,
        game_views: 700, offer_clicks: 100, searches: 500, view_to_offer_rate: 14.3,
    },
};

const TRAFFIC = {
    start: '2026-07-29', end: TODAY,
    series: [{
        date: TODAY, sessions: 120, visitors_known: 60, visitors_new: 30, visitors_returning: 30,
        visits: 140, page_views: 420, events: 700, bounces: 40, bounce_rate: 28.6,
        avg_visit_seconds: 190, desktop_visits: 90, mobile_visits: 45, tablet_visits: 5,
    }],
    totals: { sessions: 1500, visitors_new: 400, visits: 1800, page_views: 5200, events: 7000, avg_visit_seconds: 195 },
};

const FUNNEL = {
    start: '2026-07-29', end: TODAY,
    series: [{
        date: TODAY, game_clicks: 200, game_views: 150, offer_clicks: 30,
        searches: 90, game_saves: 12, view_to_offer_rate: 20,
    }],
    totals: {
        game_clicks: 1200, game_views: 900, offer_clicks: 180,
        searches: 640, game_saves: 70, view_to_offer_rate: 20,
    },
    top_games: [{ game: 42, name: 'Hollow Knight', views: 300, clicks: 400, offer_clicks: 90, saves: 20 }],
    top_sellers: [{ seller: 7, name: 'Tienda Ejemplo', offer_clicks: 120 }],
    // `socials` es obligatorio en `FunnelReport`: el panel hace
    // `reports.funnel.socials.length` sin protección, así que omitirlo tumbaba
    // la página entera y no solo su bloque.
    socials: [{ network: 'instagram', clicks: 45 }, { network: 'tiktok', clicks: 12 }],
};

const SEARCH = {
    start: '2026-07-29', end: TODAY,
    top_queries: [{ query: 'zelda', searches: 220, avg_results: 12 }],
    zero_results: [{ query: 'silksong', searches: 44, avg_results: 0 }],
};

/* Matriz de actividad: madrugada vacía y pico el martes a las 21, para que el
   test compruebe que la hora punta sale del dato y no de un valor por defecto. */
const ACTIVITY = {
    start: '2026-07-29', end: TODAY,
    timezone: 'America/Santiago',
    matrix: Array.from({ length: 7 * 24 }, (_, index) => {
        const weekday = Math.floor(index / 24);
        const hour = index % 24;
        const events = hour < 7 ? 0 : (weekday === 1 && hour === 21 ? 90 : hour * 2);
        return { weekday, hour, events, sessions: Math.round(events / 3), avg_events: events / 4 };
    }),
    max_events: 90,
    by_hour: Array.from({ length: 24 }, (_, hour) => ({ hour, events: hour * 14 })),
    by_weekday: Array.from({ length: 7 }, (_, weekday) => ({ weekday, events: 300 })),
    peak: { weekday: 1, hour: 21, events: 90, sessions: 30, avg_events: 22.5 },
};

const RETENTION = {
    first_cohort: '2026-06-01',
    cohorts: [
        { cohort_week: '2026-08-17', week_offset: 0, visitors: 200, cohort_size: 200, rate: 100 },
        { cohort_week: '2026-08-17', week_offset: 1, visitors: 60, cohort_size: 200, rate: 30 },
    ],
};

/* `PerformancePanel` vive dentro del mismo panel y pide sus dos endpoints por
   su cuenta. Sin mockearlos, el token falso de `signInAsStaff` recibe un 403 del
   backend real y la excepción tumba TODA la página de analítica, no solo su
   pestaña: de ahí que fallaran los seis tests de este archivo. */
const PERFORMANCE = {
    start: '2026-07-29', end: TODAY,
    series: [],
    totals: { samples: 0 },
    by_path: [],
    raw_window_days: 45,
    truncated: false,
};

const SLOWEST = {
    start: '2026-07-29', end: TODAY,
    metric: 'lcp_ms',
    results: [],
};

// Los patrones son RegExp y no globs, y esa es la diferencia entre mockear y
// no mockear nada: un glob como "api/analytics/summary/" seguido de dos
// asteriscos NO casa "/api/analytics/summary/?days=30", porque los comodines de
// un glob recorren segmentos de ruta y la query string no lo es. Todas estas
// llamadas llevan "?days=", así que el mock entero era letra muerta: las
// peticiones salían al backend real, recibían un 403 —el token de
// signInAsStaff es de mentira— y la excepción tumbaba la página. Comprobado con
// una sonda: de tres patrones, sólo interceptó el que contemplaba la "?".
async function mockAnalytics(page: import('@playwright/test').Page) {
    const measured = {
        sessions: 10, page_views: 20, game_views: 8, offer_clicks: 24, store_clicks: 1,
        conversion_rate: 250, sessions_with_game_view: 4, sessions_with_exit: 2,
        session_game_view_rate: 40, session_exit_rate: 20, funnel_complete: true,
    };
    const sourceReport = {
        start: '2026-07-29', end: TODAY, totals: measured,
        channels: [{ channel: 'google_organic', label: 'Google orgánico', ...measured }],
        top_sources: [], campaigns: [{ channel: 'google_organic', source: 'google', medium: 'organic', campaign: 'ofertas', ...measured }],
        series: [{ date: TODAY, channel: 'google_organic', sessions: 10 }],
    };
    const routes: [RegExp, unknown][] = [
        [/\/api\/analytics\/sources\//, sourceReport],
        [/\/api\/analytics\/summary\//, SUMMARY],
        [/\/api\/analytics\/traffic\//, TRAFFIC],
        [/\/api\/analytics\/funnel\//, FUNNEL],
        [/\/api\/analytics\/search\//, SEARCH],
        [/\/api\/analytics\/retention\//, RETENTION],
        [/\/api\/analytics\/activity\//, ACTIVITY],
        // El lookahead evita que `performance/` se coma a `performance/slowest/`,
        // así el orden de registro deja de importar.
        [/\/api\/analytics\/performance\/(?!slowest|catalog-filter)/, PERFORMANCE],
        [/\/api\/analytics\/performance\/catalog-filter\//, { days: 7, rows: [] }],
        [/\/api\/analytics\/performance\/slowest\//, SLOWEST],
    ];
    for (const [pattern, body] of routes) {
        await page.route(pattern, (route) =>
            route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) }),
        );
    }
}

test('el embudo por campaña distingue sesiones convertidas de clics repetidos', async ({ page }) => {
    await signInAsStaff(page);
    await mockAnalytics(page);
    await page.goto('/staff/analytics');
    const table = page.getByRole('table', { name: 'Embudo por canal' });
    await expect(table).toBeVisible();
    const row = table.getByRole('row').filter({ hasText: 'Google' });
    await expect(row).toContainText('20%');
    await expect(row).not.toContainText('250%');
    await expect(row).toContainText('25');
    await expect(page.getByRole('table', { name: 'Embudo por campaña' })).toContainText('20%');
});

test('la historia sin recalcular se muestra como no disponible', async ({ page }) => {
    await signInAsStaff(page);
    await mockAnalytics(page);
    const missing = { sessions: 10, page_views: 20, game_views: 8, offer_clicks: 24, store_clicks: 1, conversion_rate: 250,
        sessions_with_game_view: null, sessions_with_exit: null, session_game_view_rate: null, session_exit_rate: null, funnel_complete: false };
    await page.route(/\/api\/analytics\/sources\//, route => route.fulfill({ json: {
        start: TODAY, end: TODAY, totals: missing, channels: [{ channel: 'tiktok_ads', label: 'Anuncios TikTok', ...missing }],
        top_sources: [], campaigns: [], series: [],
    } }));
    await page.goto('/staff/analytics');
    await expect(page.getByText('El embudo no está disponible para todo el periodo.')).toBeVisible();
    const row = page.getByRole('table', { name: 'Embudo por canal' }).getByRole('row').filter({ hasText: 'Anuncios TikTok' });
    await expect(row).toContainText('—');
    await expect(row.getByRole('cell').nth(5)).toHaveText('—');
});

/** Simula una sesión staff sembrando el token que lee AdminContext. */
async function signInAsStaff(page: import('@playwright/test').Page) {
    await page.addInitScript(() => {
        window.localStorage.setItem('pio_admin_token', 'token-de-prueba');
        window.localStorage.setItem('pio_admin_user', 'tester');
    });
}

test('sin sesión staff el panel no muestra ninguna métrica', async ({ page }) => {
    await mockAnalytics(page);
    await page.goto('/staff/analytics');

    await expect(page.getByText('Necesitas iniciar sesión')).toBeVisible();
    // Un KPI que sí existe en el panel: el assert anterior buscaba
    // "Visitantes únicos", un rótulo que no está en ninguna parte del código,
    // así que pasaba dijera lo que dijera la página.
    await expect(page.getByText('Sesiones')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Mostrar scrapers' })).toHaveCount(0);
});

/** El Card del KPI con ese rótulo. Los porcentajes se repiten por la página,
 *  así que cada aserción se ancla a su tarjeta. */
function kpi(page: import('@playwright/test').Page, label: string) {
    return page.locator('.mantine-Card-root').filter({ hasText: label }).first();
}

test('con sesión staff muestra los KPIs y sus variaciones', async ({ page }) => {
    await signInAsStaff(page);
    await mockAnalytics(page);
    await page.goto('/staff/analytics');

    await expect(page.getByRole('heading', { name: 'Analítica', level: 1 })).toBeVisible();

    // "Sesiones", no "Visitantes": son navegadores distintos por día, no
    // personas, y el panel se renombró para dejar de mentir.
    const sessions = kpi(page, 'Sesiones');
    await expect(sessions).toContainText('1.500');
    // 1500 frente a 1000 en el periodo anterior.
    await expect(sessions).toContainText('50%');

    await expect(kpi(page, 'Ficha → tienda')).toContainText('20%');
    await expect(kpi(page, 'Duración media')).toContainText('3m 15s');
    await expect(kpi(page, 'Clics a tienda')).toContainText('180');
});

test('el filtro de scrapers cambia las solicitudes y las salidas de los KPIs y gráficos', async ({ page }) => {
    await signInAsStaff(page);
    await mockAnalytics(page);
    const requests: string[] = [];
    page.on('request', request => {
        const url = new URL(request.url());
        if (/\/api\/analytics\/(summary|traffic|funnel|sources)\/$/.test(url.pathname)) {
            requests.push(`${url.pathname}:${url.searchParams.get('days')}:${url.searchParams.get('include_scrapers')}`);
        }
    });
    await page.route(/\/api\/analytics\/summary\//, (route) => {
        const params = new URL(route.request().url()).searchParams;
        if (params.get('include_scrapers') !== '1') return route.fulfill({ json: SUMMARY });
        const extra = params.get('days') === '90' ? 700 : 75;
        return route.fulfill({ json: { ...SUMMARY, current: {
            ...SUMMARY.current, events: 7000 + extra, included_scraper_events: extra, excluded_scraper_events: 0,
            scraper_details_missing: params.get('days') === '90' ? 10 : 0,
            offer_clicks: 250, view_to_offer_rate: 27.8,
        } } });
    });
    await page.route(/\/api\/analytics\/traffic\//, (route) => {
        const included = new URL(route.request().url()).searchParams.get('include_scrapers') === '1';
        return route.fulfill({ json: included ? { ...TRAFFIC, series: TRAFFIC.series.map(row => ({ ...row, events: row.events + 75 })) } : TRAFFIC });
    });
    await page.route(/\/api\/analytics\/funnel\//, (route) => {
        const included = new URL(route.request().url()).searchParams.get('include_scrapers') === '1';
        return route.fulfill({ json: included ? { ...FUNNEL,
            top_games: [{ ...FUNNEL.top_games[0], offer_clicks: 160 }],
            series: FUNNEL.series.map(row => ({ ...row, offer_clicks: row.offer_clicks + 70 })),
            totals: { ...FUNNEL.totals, offer_clicks: 250 },
        } : FUNNEL });
    });
    await page.goto('/staff/analytics');
    await expect(kpi(page, 'Solicitudes registradas')).toContainText('7.000');
    await expect(kpi(page, 'Sesiones')).toContainText('1.500');
    await expect(kpi(page, 'Clics a tienda')).toContainText('180');
    // Con el filtro activo el panel dice cuánto dejó fuera: sin la cifra, el
    // botón parecía no hacer nada.
    await expect(kpi(page, 'Solicitudes registradas')).toContainText('75 de posible scraping excluidas');
    await expect(page.getByText('Filtro activo: 75 salidas a tienda de posible scraping', { exact: false })).toBeVisible();
    // La serie de solicitudes es la que cambia con el filtro. Dentro de un
    // AreaChart, Recharts no dibujaba ningún <Line> y la leyenda solo decía
    // «Sesiones», así que el gráfico se veía igual en los dos modos.
    await expect(page.locator('.recharts-legend-item', { hasText: 'Solicitudes (eje derecho)' })).toBeVisible();
    const show = page.getByRole('button', { name: 'Mostrar scrapers' });
    await expect(show).toHaveAttribute('aria-pressed', 'false');

    await show.click();
    const hide = page.getByRole('button', { name: 'Ocultar scrapers' });
    await expect(hide).toHaveAttribute('aria-pressed', 'true');
    await expect(kpi(page, 'Solicitudes registradas')).toContainText('7.075');
    await expect(kpi(page, 'Solicitudes registradas')).toContainText('75 de posible scraping incluidas');
    await expect(kpi(page, 'Sesiones')).toContainText('1.500');
    await expect(kpi(page, 'Clics a tienda')).toContainText('250');
    await expect(page.getByRole('row').filter({ hasText: 'Hollow Knight' })).toContainText('160');
    for (const endpoint of ['summary', 'traffic', 'funnel', 'sources']) {
        expect(requests).toContain(`/api/analytics/${endpoint}/:30:1`);
    }

    await page.getByText('90 días', { exact: true }).click();
    await expect(kpi(page, 'Solicitudes registradas')).toContainText('7.700');
    await expect(page.getByText('Se incluyen los totales históricos disponibles', { exact: false })).toBeVisible();

    await hide.click();
    await expect(show).toHaveAttribute('aria-pressed', 'false');
    await expect(kpi(page, 'Solicitudes registradas')).toContainText('7.000');
    await expect(kpi(page, 'Clics a tienda')).toContainText('180');
    await expect(page.getByRole('row').filter({ hasText: 'Hollow Knight' })).toContainText('90');
});

test('un fallo al cambiar el filtro no presenta cifras del modo anterior como si fueran nuevas', async ({ page }) => {
    await signInAsStaff(page);
    await mockAnalytics(page);
    await page.route(/\/api\/analytics\/summary\//, (route) => {
        const included = new URL(route.request().url()).searchParams.get('include_scrapers') === '1';
        return included ? route.fulfill({ status: 503, json: {} }) : route.fulfill({ json: SUMMARY });
    });
    await page.goto('/staff/analytics');
    await expect(kpi(page, 'Solicitudes registradas')).toContainText('7.000');
    await page.getByRole('button', { name: 'Mostrar scrapers' }).click();
    await expect(page.getByText('No se pudieron cargar las métricas.', { exact: false })).toBeVisible();
    await expect(kpi(page, 'Solicitudes registradas')).toHaveCount(0);
    await page.getByRole('button', { name: 'Ocultar scrapers' }).click();
    await expect(kpi(page, 'Solicitudes registradas')).toContainText('7.000');
});

test('los paneles de detalle se rellenan', async ({ page }) => {
    await signInAsStaff(page);
    await mockAnalytics(page);
    await page.goto('/staff/analytics');

    await expect(page.getByRole('link', { name: 'Hollow Knight' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'zelda' })).toHaveCount(0);
    // La búsqueda sin resultados es la señal más accionable del panel.
    await expect(page.getByRole('link', { name: 'silksong' })).toBeVisible();
    // Celda de la matriz: 60 de 200 volvieron una semana después. Se ancla al
    // panel porque la tabla de juegos también tiene una conversión del 30%.
    const retention = page.locator('.mantine-Card-root').filter({ hasText: 'Retención por cohorte' });
    await expect(retention.getByRole('cell', { name: '100%' })).toBeVisible();
    await expect(retention.getByRole('cell', { name: '30%' })).toBeVisible();
});

test('agrupa buscadores, promueve Reddit a redes sociales y separa asistentes IA por proveedor', async ({ page }) => {
    await signInAsStaff(page);
    await mockAnalytics(page);
    const metrics = (sessions: number) => ({
        sessions, page_views: sessions * 2, game_views: Math.round(sessions * 0.6),
        offer_clicks: Math.round(sessions * 0.3), store_clicks: 0, conversion_rate: 30,
        sessions_with_game_view: Math.round(sessions * 0.5), sessions_with_exit: Math.round(sessions * 0.2),
        session_game_view_rate: 50, session_exit_rate: 20, funnel_complete: true,
    });
    await page.route(/\/api\/analytics\/sources\//, (route) =>
        route.fulfill({
            json: {
                start: '2026-07-29',
                end: TODAY,
                totals: metrics(100),
                channels: [
                    { channel: 'google_organic', label: 'Google orgánico', ...metrics(40) },
                    { channel: 'search_other', label: 'Otros buscadores', ...metrics(10) },
                    { channel: 'referral', label: 'Otros sitios', ...metrics(20) },
                    { channel: 'ai', label: 'Asistentes IA', ...metrics(30) },
                ],
                top_sources: [
                    { channel: 'google_organic', source: 'google.com', ...metrics(40) },
                    { channel: 'search_other', source: 'bing.com', ...metrics(10) },
                    { channel: 'referral', source: 'reddit.com', ...metrics(20) },
                    { channel: 'ai', source: 'chatgpt.com', ...metrics(20) },
                    { channel: 'ai', source: 'claude.ai', ...metrics(10) },
                ],
                campaigns: [],
                series: [{ date: TODAY, channel: 'google_organic', sessions: 40 }],
            },
        }),
    );

    await page.goto('/staff/analytics');
    const table = page.getByRole('table', { name: 'Embudo por canal' });
    await expect(table).toBeVisible();

    await expect(table.getByText('Buscadores', { exact: true })).toBeVisible();
    await expect(table.getByText('Google', { exact: true })).toBeVisible();
    await expect(table.getByText('Bing', { exact: true })).toBeVisible();

    await expect(table.getByText('Redes sociales', { exact: true })).toBeVisible();
    await expect(table.getByText('Reddit', { exact: true })).toBeVisible();

    await expect(table.getByText('Asistentes IA', { exact: true })).toBeVisible();
    await expect(table.getByText('ChatGPT', { exact: true })).toBeVisible();
    await expect(table.getByText('Claude', { exact: true })).toBeVisible();
});

test('permite alternar vista por plataforma y filtrar tráfico pagado u orgánico', async ({ page }) => {
    await signInAsStaff(page);
    await mockAnalytics(page);
    const metrics = (sessions: number) => ({
        sessions, page_views: sessions * 2, game_views: Math.round(sessions * 0.6),
        offer_clicks: Math.round(sessions * 0.2), store_clicks: 0, conversion_rate: 20,
        sessions_with_game_view: Math.round(sessions * 0.5), sessions_with_exit: Math.round(sessions * 0.2),
        session_game_view_rate: 50, session_exit_rate: 20, funnel_complete: true,
    });
    await page.route(/\/api\/analytics\/sources\//, (route) =>
        route.fulfill({
            json: {
                start: '2026-07-29',
                end: TODAY,
                totals: metrics(130),
                channels: [
                    { channel: 'meta_ads', label: 'Anuncios Meta', ...metrics(80) },
                    { channel: 'instagram', label: 'Instagram', ...metrics(50) },
                ],
                top_sources: [
                    { channel: 'meta_ads', source: 'instagram', ...metrics(80) },
                    { channel: 'instagram', source: 'instagram.com', ...metrics(50) },
                ],
                campaigns: [],
                series: [{ date: TODAY, channel: 'meta_ads', sessions: 80 }],
            },
        }),
    );

    await page.goto('/staff/analytics');
    const table = page.getByRole('table', { name: 'Embudo por canal' });
    await expect(table).toBeVisible();

    const viewControl = page.getByRole('radiogroup', { name: 'Agrupación de origen' });
    await viewControl.getByText('Por plataforma', { exact: true }).click();

    const igRow = table.getByRole('row').filter({ hasText: 'Instagram' });
    await expect(igRow).toContainText('Pagado + Orgánico');
    await expect(igRow).toContainText('130');

    const filterControl = page.getByRole('radiogroup', { name: 'Filtro de tráfico' });
    await filterControl.getByText('Pagado', { exact: true }).click();
    await expect(igRow).toContainText('Pagado');
    await expect(igRow).not.toContainText('Pagado + Orgánico');
    await expect(igRow).toContainText('80');

    await filterControl.getByText('Orgánico', { exact: true }).click();
    await expect(igRow).toContainText('Orgánico');
    await expect(igRow).toContainText('50');
});

test('avisa cuando el agregado diario no ha corrido', async ({ page }) => {
    await signInAsStaff(page);
    await mockAnalytics(page);
    // RegExp, por lo mismo que arriba: el glob no cubre la query string. Va
    // después de mockAnalytics a propósito — Playwright evalúa las rutas en
    // orden inverso al de registro, así que la última gana.
    await page.route(/\/api\/analytics\/summary\//, (route) =>
        route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ ...SUMMARY, rollup_ran_today: false }),
        }),
    );

    await page.goto('/staff/analytics');

    // Sin este aviso, un rollup caído se lee como "hoy no hubo tráfico".
    await expect(page.getByText('Faltan los datos de hoy')).toBeVisible();
});

test('cambiar el rango vuelve a consultar', async ({ page }) => {
    await signInAsStaff(page);
    await mockAnalytics(page);
    const requested: string[] = [];
    page.on('request', (request) => {
        if (request.url().includes('/api/analytics/summary/')) requested.push(request.url());
    });

    await page.goto('/staff/analytics');
    await expect(page.getByRole('heading', { name: 'Analítica', level: 1 })).toBeVisible();
    await page.getByText('90 días').click();

    await expect.poll(() => requested.some((url) => url.includes('days=90'))).toBe(true);
});
