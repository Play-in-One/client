import { test, expect, type Page } from '@playwright/test';
import { buildConsent, CONSENT_COOKIE } from '../../src/lib/consent';
import { robotsOf, serverHtml } from './helpers';

const API_TITLE = 'API de precios de videojuegos en Chile';
const CTA = 'Solicitar acceso a la API';
const CORS = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'content-type, authorization',
    'access-control-allow-methods': 'POST, OPTIONS',
};

test('Contacto ofrece la API en el HTML del servidor y publica metadatos y datos estructurados coherentes', async ({ request }) => {
    const response = await request.get('/contact', { headers: { 'User-Agent': 'GPTBot' } });
    expect(response.ok()).toBe(true);
    const raw = await response.text();
    const html = raw.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');

    expect(html).toContain(API_TITLE);
    expect(html).toContain('Catálogo de videojuegos y plataformas');
    expect(html).toContain('Historial de precios, según el alcance del acuerdo');
    expect(html).toContain('se revisa a diario y sus precios se expresan en pesos chilenos (CLP)');
    expect(html).toContain('cotización personalizada');
    expect(html).toContain(CTA);
    expect(html).toContain('href="#formulario-contacto"');
    expect(html).toContain('id="formulario-contacto"');
    expect(html).toMatch(/<title>Contacto y API de precios de videojuegos en Chile \| Play in One<\/title>/);
    expect(html).toMatch(/<meta name="description" content="Solicita acceso comercial a la API de Play in One/);
    expect(html).toMatch(/<meta property="og:title" content="Contacto y API de precios de videojuegos en Chile"/);
    const canonical = html.match(/<link rel="canonical" href="([^"]+)"/)?.[1];
    expect(canonical).toMatch(/^https?:\/\/[^/]+\/contact$/);
    expect(robotsOf(html)).not.toContain('noindex');

    const schemas = [...raw.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
        .map((match) => JSON.parse(match[1]));
    const service = schemas.find((block) => block['@type'] === 'Service');
    const contact = schemas.find((block) => block['@type'] === 'ContactPage');
    expect(service).toMatchObject({
        '@id': `${canonical}#api`,
        name: API_TITLE,
        url: `${canonical}#api`,
        provider: { '@type': 'Organization', name: 'Play in One' },
    });
    expect(service).not.toHaveProperty('offers');
    expect(html).toContain(service.description);
    expect(contact).toMatchObject({ url: canonical, inLanguage: 'es-CL', about: { '@id': service['@id'] } });
});

test('la oferta se descubre desde Sobre Nosotros, llms.txt y sitemap sin abrir los endpoints API a rastreadores', async ({ request }) => {
    const about = await serverHtml(request, '/about');
    expect(about).toMatch(/href="\/contact#api"[^>]*>API de precios de videojuegos en Chile<\/a>/);
    const llms = await request.get('/llms.txt');
    expect(llms.ok()).toBe(true);
    expect(await llms.text()).toMatch(/\[API de precios de videojuegos en Chile\]\(https?:\/\/[^/]+\/contact#api\): acceso comercial mediante cotización personalizada/);
    const sitemap = await request.get('/sitemap.xml');
    expect(sitemap.ok()).toBe(true);
    expect(await sitemap.text()).toMatch(/<loc>https?:\/\/[^/]+\/contact<\/loc>/);
    const robots = await request.get('/robots.txt');
    expect(robots.ok()).toBe(true);
    const rules = await robots.text();
    expect(rules).toContain('Disallow: /api/');
    expect(rules).not.toMatch(/^Disallow: \/contact/m);
});

async function mockContact(page: Page, statuses: number[]) {
    const submissions: Record<string, unknown>[] = [];
    await page.route('**/api/contact/', (route) => {
        if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
        submissions.push(route.request().postDataJSON());
        const status = statuses[submissions.length - 1] ?? 201;
        return route.fulfill({ status, headers: CORS, json: status === 201 ? { id: 1 } : { message: ['Intenta nuevamente.'] } });
    });
    return submissions;
}

test.describe('formulario de contacto', () => {
    test.beforeEach(async ({ context, baseURL }) => {
        await context.addCookies([{
            name: CONSENT_COOKIE, value: encodeURIComponent(JSON.stringify(buildConsent('essential'))), url: baseURL!,
        }]);
    });

    for (const { scheme, viewport } of [
        { scheme: 'light' as const, viewport: { width: 1440, height: 900 } },
        { scheme: 'dark' as const, viewport: { width: 1440, height: 900 } },
        { scheme: 'light' as const, viewport: { width: 375, height: 667 } },
        { scheme: 'dark' as const, viewport: { width: 375, height: 667 } },
    ]) {
        test(`la oferta y su formulario son accesibles en ${scheme}, ${viewport.width}px`, async ({ page }, testInfo) => {
            await page.setViewportSize(viewport);
            await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
            const submissions = await mockContact(page, [201]);
            await page.goto('/contact');
            await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', scheme);
            const offer = page.getByRole('region', { name: API_TITLE });
            await expect(offer).toBeVisible();
            await expect(offer.getByRole('list')).toHaveCount(2);
            await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
            await offer.screenshot({ path: testInfo.outputPath(`api-${scheme}.png`), caret: 'initial' });

            await offer.getByRole('link', { name: CTA }).click();
            await expect(page).toHaveURL(/\/contact#formulario-contacto$/);
            const form = page.getByRole('region', { name: 'Escríbenos' });
            await expect(form.getByRole('heading', { name: 'Escríbenos' })).toBeInViewport();
            await expect(form.getByText(/volumen aproximado de consultas/)).toBeVisible();
            await expect(form.getByLabel('Mensaje')).toHaveAccessibleDescription(/volumen aproximado de consultas/);
            const payload = { name: 'Ana Pérez', email: 'ana@example.com', message: 'Me interesa la API para un proyecto de análisis de precios.' };
            await form.getByLabel('Nombre').fill(payload.name);
            await form.getByLabel('Correo electrónico').fill(payload.email);
            await form.getByLabel('Mensaje').fill(payload.message);
            await form.getByRole('button', { name: 'Enviar mensaje' }).click();
            await expect(form.getByRole('status')).toContainText('Mensaje enviado');
            expect(submissions).toEqual([payload]);
            await expect(form.getByLabel('Mensaje')).toHaveValue('');
        });
    }

    test('las consultas generales conservan el mensaje si falla el envío y permiten reintentar', async ({ page }) => {
        const submissions = await mockContact(page, [400, 201]);
        await page.goto('/contact#formulario-contacto');
        const form = page.getByRole('region', { name: 'Escríbenos' });
        const payload = { name: 'Ana Pérez', email: 'ana@example.com', message: 'Quiero sugerir una nueva tienda.' };
        await form.getByLabel('Nombre').fill(payload.name);
        await form.getByLabel('Correo electrónico').fill(payload.email);
        await form.getByLabel('Mensaje').fill(payload.message);
        const submit = form.getByRole('button', { name: 'Enviar mensaje' });
        await submit.click();
        await expect(form.getByRole('alert')).toContainText('Intenta nuevamente.');
        await expect(form.getByLabel('Mensaje')).toHaveValue(payload.message);
        await submit.click();
        await expect(form.getByRole('status')).toContainText('Mensaje enviado');
        expect(submissions).toEqual([payload, payload]);
    });
});
