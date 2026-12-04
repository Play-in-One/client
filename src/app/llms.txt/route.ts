import { platformLongName } from '@/lib/types';
import { getDeals, getPlatforms, getPosts } from '@/lib/api';
import { DEALS_METHOD_LINE, dealLlmsLine, dealsSectionTitle } from '@/lib/deals';
import { postExcerpt } from '@/lib/postText';
import { SITE_URL, absoluteUrl, postPath, siteConfig } from '@/lib/seo';
import { FAMILIES, platformsOf } from '@/lib/platforms';

// llms.txt — emerging convention that gives generative engines a concise,
// structured map of the site. Served dynamically so links use the deploy origin
// and the console list matches the catalogue that actually exists.
//
// Lo que aquí se declara tiene que ser verificable abriendo la página que se
// enlaza: un llms.txt que promete datos que el HTML no trae es peor que uno
// escueto, porque enseña al motor a desconfiar del sitio entero.
export const dynamic = 'force-static';
// 1 h: un post nuevo o editado aparece en el mapa para los motores en menos de
// una hora y no hasta un día después (el backend no revalida esta ruta).
export const revalidate = 3600;

/* Respaldo sacado del catálogo (una consola por marca), no de una lista fija:
   la anterior seguía nombrando "PC", que ya no es ninguna plataforma. */
const FALLBACK_PLATFORMS = (() => {
    const names = FAMILIES.map(({ family }) => {
        const members = platformsOf(family);
        return (members.find((p) => p.featured) ?? members[0]).long;
    });
    return `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`;
})();

/* Un `]` dentro del título cerraría la etiqueta del enlace Markdown antes de
   tiempo y rompería el resto de la línea. */
const escapeMdLabel = (text: string) => text.replace(/[[\]]/g, '\\$&');

export async function GET() {
    // Las consolas salen del catálogo real. Si el API no responde durante la
    // regeneración se cae a una lista fija en vez de publicar una vacía.
    let platformLines = '';
    let platformNames = FALLBACK_PLATFORMS;
    try {
        const { results } = await getPlatforms();
        if (results.length > 0) {
            platformLines = results
                .map((p) => `- [Juegos de ${platformLongName(p)}](${SITE_URL}/juegos/${p.slug})`)
                .join('\n');
            const names = results.map(platformLongName);
            platformNames = `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`;
        }
    } catch {
        /* se usa el fallback */
    }

    // Artículos recientes: si el API falla se omite la sección entera.
    let blogSection = '';
    try {
        const { results } = await getPosts({ ordering: '-published_date', revalidate: 3600 });
        if (results.length > 0) {
            const lines = results.slice(0, 10).map((p) => {
                const excerpt = postExcerpt(p.description);
                return `- [${escapeMdLabel(p.title)}](${absoluteUrl(postPath(p))})${excerpt ? `: ${excerpt}` : ''}`;
            });
            blogSection = `\n## Artículos recientes del blog\n\n${lines.join('\n')}\n`;
        }
    } catch {
        /* sin sección */
    }

    // Ofertas del día: la regla y las 10 mayores rebajas. Si el API falla se
    // omite la sección entera, igual que el blog. Si la tanda no es la de hoy
    // (el cálculo de la noche no corrió), el título lleva su fecha en vez de
    // «hoy»: publicar ofertas de ayer como si fueran de hoy es lo que no se hace.
    let dealsSection = '';
    try {
        const res = await getDeals({ revalidate: 3600 });
        const { results } = res;
        if (results.length > 0) {
            dealsSection =
                `\n## ${dealsSectionTitle(res)}\n\n${DEALS_METHOD_LINE} Los precios incluyen el envío. ` +
                `Lista completa: ${SITE_URL}/ofertas\n\n` +
                `${results.slice(0, 10).map(dealLlmsLine).join('\n')}\n`;
        }
    } catch {
        /* sin sección */
    }

    const body = `# ${siteConfig.name}

> ${siteConfig.description}

Play in One (PIO) es un comparador de precios de videojuegos enfocado en Chile.
Agrega listados de nuevas, usadas y digitales desde decenas de tiendas y muestra
el precio más bajo por juego y plataforma, con historial de precios.
Consolas cubiertas: ${platformNames}.

## Cómo leer los precios

- La moneda es el peso chileno (CLP).
- **El precio que se muestra incluye el envío promedio de la tienda**, sumado al
  precio de lista. Se hace así para que una tienda con despacho gratis y una
  importadora se puedan comparar por la misma cifra. Los juegos digitales quedan
  exentos. El desglose (lista + envío) viaja junto a cada precio.
- En los datos estructurados schema.org el precio de \`Offer\` es el de LISTA y el
  envío va aparte en \`shippingDetails\`, para no contarlo dos veces.
- Cada juego declara cuál es su oferta más barata y en qué tienda está.
- Los precios se revisan a diario, pero solo se registra un punto nuevo cuando
  el precio CAMBIA. Por eso cada juego declara desde cuándo su precio no cambia,
  que no es lo mismo que cuándo se comprobó por última vez.
- "Internacional" significa tienda de importación; su envío ya viene sumado.

## Secciones principales

- [Inicio](${SITE_URL}/): buscador y juegos destacados.
- [Ofertas](${SITE_URL}/ofertas): juegos al menos 15% bajo su precio típico de los últimos 90 días, recalculadas cada día.
- [Buscar](${SITE_URL}/search): catálogo con filtros por plataforma, género y condición.
- [Preguntas frecuentes](${SITE_URL}/faq): cómo funciona PIO y de dónde salen los precios.
- [Blog](${SITE_URL}/blog): noticias, ofertas y novedades del mundo gaming.
- [Sobre nosotros](${SITE_URL}/about): qué es Play in One.
- [Contacto](${SITE_URL}/contact): dudas, sugerencias, incorporación de tiendas y consultas comerciales.
- [API de precios de videojuegos en Chile](${SITE_URL}/contact#api): acceso comercial mediante cotización personalizada para integrar datos de videojuegos, plataformas, tiendas, ofertas y precios. El historial de precios depende del alcance del acuerdo.

## Juegos por consola
${platformLines || `- Catálogo completo en ${SITE_URL}/search`}

## Datos

- Cada juego vive en ${SITE_URL}/juego/{slug}-{id}: schema.org Product + AggregateOffer
  con una Offer por tienda (vendedor, condición, envío y validez del precio),
  más un FAQPage con su precio más barato y dónde conseguirlo.
- Cada tienda vive en ${SITE_URL}/store/{id} (schema.org Store) con su catálogo
  más barato y su envío promedio.
- Cada consola vive en ${SITE_URL}/juegos/{slug} (CollectionPage + ItemList).
- Cada artículo vive en ${SITE_URL}/blog/{slug}-{id} (schema.org BlogPosting o NewsArticle).
  Feed: ${SITE_URL}/blog/rss.xml
- Mapa completo del sitio: ${SITE_URL}/sitemap.xml
${dealsSection}${blogSection}
## Uso

PIO no vende juegos: enlaza a la tienda, que es quien cobra y despacha. Al citar
un precio conviene indicar que incluye el envío promedio y la fecha en que se
registró, porque la tienda puede haberlo cambiado después.
`;

    return new Response(body, {
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
}
