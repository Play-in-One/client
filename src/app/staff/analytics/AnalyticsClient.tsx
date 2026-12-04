'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import {
    Alert,
    Anchor,
    Badge,
    Box,
    Button,
    Card,
    Center,
    Container,
    Group,
    Loader,
    SegmentedControl,
    SimpleGrid,
    Stack,
    Table,
    Text,
    Title,
} from '@mantine/core';
import { IconAlertTriangle, IconArrowDownRight, IconArrowUpRight, IconEye, IconEyeOff, IconMinus } from '@tabler/icons-react';

import {
    getAnalyticsFunnel,
    getAnalyticsRetention,
    getAnalyticsSearch,
    getAnalyticsSources,
    getAnalyticsSummary,
    getAnalyticsTraffic,
    getSeller,
} from '@/lib/api';
import type {
    AnalyticsPeriod,
    AnalyticsSummary,
    FunnelReport,
    RetentionReport,
    SearchReport,
    SourcesReport,
    TrafficReport,
} from '@/lib/types';
import { useAdmin } from '@/context/AdminContext';
import type { SellerIconInfo } from './charts';
import { RetentionLegend, RetentionMatrix } from './RetentionMatrix';
import { PerformancePanel } from './PerformancePanel';
import { SourcesPanel } from './SourcesPanel';

// Recharts pesa: se carga aparte y solo en el cliente, igual que en el detalle
// de juego. El dashboard es interno y no necesita renderizarse en el servidor.
const VisitorsChart = dynamic(() => import('./charts').then((m) => m.VisitorsChart), { ssr: false });
const FunnelChart = dynamic(() => import('./charts').then((m) => m.FunnelChart), { ssr: false });
const SellersChart = dynamic(() => import('./charts').then((m) => m.SellersChart), { ssr: false });
const DevicesChart = dynamic(() => import('./charts').then((m) => m.DevicesChart), { ssr: false });
const SocialsPieChart = dynamic(() => import('./charts').then((m) => m.SocialsPieChart), { ssr: false });

const RANGES = [
    { label: '7 días', value: '7' },
    { label: '30 días', value: '30' },
    { label: '90 días', value: '90' },
    { label: '1 año', value: '365' },
];

function formatDuration(seconds: number): string {
    if (seconds < 60) return `${seconds}s`;
    return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, '0')}s`;
}

/** Variación porcentual frente al periodo anterior. `null` si no hay con qué comparar. */
function change(current: number, previous: number): number | null {
    if (!previous) return null;
    return Math.round(((current - previous) / previous) * 100);
}

function Kpi({
    label,
    value,
    delta,
    hint,
    /** true cuando bajar es bueno (rebote). */
    inverted = false,
}: {
    label: string;
    value: string;
    delta?: number | null;
    hint?: string;
    inverted?: boolean;
}) {
    const good = delta == null ? null : inverted ? delta < 0 : delta > 0;
    const Icon = delta == null || delta === 0 ? IconMinus : delta > 0 ? IconArrowUpRight : IconArrowDownRight;

    return (
        <Card radius="md" p="md">
            <Text fz="xs" tt="uppercase" c="dimmed" fw={700} style={{ letterSpacing: 0.5 }}>
                {label}
            </Text>
            <Group gap="xs" align="baseline" mt="2xs" wrap="nowrap">
                <Text fz="2xl" fw={700} lh={1.1}>{value}</Text>
                {delta != null && (
                    <Group gap={2} wrap="nowrap">
                        <Icon size={14} color={good === null ? undefined : `var(--mantine-color-${good ? 'teal' : 'red'}-6)`} />
                        <Text fz="xs" c={good === null ? 'dimmed' : good ? 'teal' : 'red'} fw={600}>
                            {Math.abs(delta)}%
                        </Text>
                    </Group>
                )}
            </Group>
            {hint && <Text fz="xs" c="dimmed" mt="2xs">{hint}</Text>}
        </Card>
    );
}

function Panel({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
    return (
        <Card radius="md" p="lg">
            <Title order={2} fz="md" fw={700}>{title}</Title>
            {subtitle && <Text fz="xs" c="dimmed" mt={2} mb="md">{subtitle}</Text>}
            <Box mt={subtitle ? 0 : 'md'}>{children}</Box>
        </Card>
    );
}

interface Reports {
    summary: AnalyticsSummary;
    traffic: TrafficReport;
    funnel: FunnelReport;
    search: SearchReport;
    retention: RetentionReport;
    sources: SourcesReport;
}

export function AnalyticsClient() {
    const { isAdmin } = useAdmin();
    const [days, setDays] = useState('30');
    const [showScrapers, setShowScrapers] = useState(false);
    const [loaded, setLoaded] = useState<{ range: number; includeScrapers: boolean; reports: Reports } | null>(null);
    const reports = loaded?.range === Number(days) && loaded.includeScrapers === showScrapers ? loaded.reports : null;
    const [sellerIcons, setSellerIcons] = useState<Record<number, SellerIconInfo>>({});
    const fetchedSellerIds = useRef<Set<number>>(new Set());
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const load = useCallback(async (range: number, includeScrapers: boolean, signal: AbortSignal) => {
        setLoading(true);
        setError(null);
        try {
            const [summary, traffic, funnel, search, retention, sources] = await Promise.all([
                getAnalyticsSummary(range, includeScrapers, signal),
                getAnalyticsTraffic(range, includeScrapers, signal),
                getAnalyticsFunnel(range, 10, includeScrapers, signal),
                getAnalyticsSearch(range, 10, signal),
                getAnalyticsRetention(12, signal),
                getAnalyticsSources(range, 100, includeScrapers, signal),
            ]);
            if (!signal.aborted) setLoaded({ range, includeScrapers, reports: { summary, traffic, funnel, search, retention, sources } });
        } catch {
            if (!signal.aborted) setError('No se pudieron cargar las métricas. Revisa que la sesión siga activa.');
        } finally {
            if (!signal.aborted) setLoading(false);
        }
    }, []);

    useEffect(() => {
        if (!isAdmin) return;
        const controller = new AbortController();
        load(Number(days), showScrapers, controller.signal);
        return () => controller.abort();
    }, [isAdmin, days, showScrapers, load]);

    useEffect(() => {
        if (!reports) return;
        const missing = [...new Set(
            reports.funnel.top_sellers
                .map((s) => s.seller)
                .filter((id): id is number => id != null && !fetchedSellerIds.current.has(id)),
        )];
        if (missing.length === 0) return;
        for (const id of missing) fetchedSellerIds.current.add(id);

        let cancelled = false;
        Promise.allSettled(missing.map((id) => getSeller(id))).then((results) => {
            if (cancelled) return;
            const updates: Record<number, SellerIconInfo> = {};
            results.forEach((res, idx) => {
                if (res.status === 'fulfilled') {
                    updates[missing[idx]] = {
                        favicon: res.value.favicon,
                        logo: res.value.logo,
                    };
                }
            });
            if (Object.keys(updates).length > 0) {
                setSellerIcons((prev) => ({ ...prev, ...updates }));
            }
        });
        return () => {
            cancelled = true;
        };
    }, [reports]);

    if (!isAdmin) {
        return (
            <Container size="sm" py="section">
                <Alert color="warning" title="Necesitas iniciar sesión">
                    Este panel es solo para administradores.{' '}
                    <Anchor component={Link} href="/staff">Ir al inicio de sesión</Anchor>.
                </Alert>
            </Container>
        );
    }

    const current: AnalyticsPeriod | undefined = reports?.summary.current;
    const previous: AnalyticsPeriod | undefined = reports?.summary.previous;
    const hasSocialClicks = (reports?.funnel.socials.some((row) => row.clicks > 0)) ?? false;

    return (
        <Container size="xl" py="xl">
            <Group justify="space-between" align="center" mb="lg" wrap="wrap">
                <Box>
                    <Title order={1} fz="h2">Analítica</Title>
                    <Text fz="sm" c="dimmed">
                        {reports ? `${reports.summary.start} → ${reports.summary.end}` : 'Cargando…'}
                    </Text>
                </Box>
                <Group gap="sm">
                    <Button
                        variant="light"
                        size="sm"
                        leftSection={showScrapers ? <IconEyeOff size={16} /> : <IconEye size={16} />}
                        aria-pressed={showScrapers}
                        onClick={() => setShowScrapers((value) => !value)}
                    >
                        {showScrapers ? 'Ocultar scrapers' : 'Mostrar scrapers'}
                    </Button>
                    <SegmentedControl data={RANGES} value={days} onChange={setDays} size="sm" />
                </Group>
            </Group>
            <Text fz="xs" c="dimmed" mb="md">
                {showScrapers
                    ? 'Las salidas a tienda clasificadas como posible scraping (sin origen o sin navegación previa en su sesión) están incluidas en las cifras de eventos y salidas; no equivalen a sesiones humanas.'
                    : current
                        ? `Filtro activo: ${(current.excluded_scraper_events ?? 0).toLocaleString('es-CL')} salidas a tienda de posible scraping (sin origen o sin navegación previa en su sesión) excluidas de las cifras.`
                        : 'Filtro activo: salidas a tienda de posible scraping (sin origen o sin navegación previa en su sesión) excluidas de las cifras.'}
            </Text>

            {showScrapers && current && (current.scraper_details_missing > 0 || (previous?.scraper_details_missing ?? 0) > 0) && (
                <Alert color="blue" mb="lg">
                    Se incluyen los totales históricos disponibles, pero parte del detalle por juego, tienda y tipo de salida ya no se conserva.
                </Alert>
            )}

            {error && <Alert color="danger" mb="lg">{error}</Alert>}

            {/* Un rollup caído no se distingue de un día tranquilo: las dos cosas
                se ven como cifras bajas. La API lo dice en `rollup_ran_today` y
                nadie lo estaba leyendo, así que el panel presentaba datos
                incompletos como si fueran completos. */}
            {reports && !reports.summary.rollup_ran_today && (
                <Alert
                    color="caution"
                    icon={<IconAlertTriangle size={18} />}
                    title="Faltan los datos de hoy"
                    mb="lg"
                >
                    El agregado diario no ha corrido, así que lo de hoy aparece
                    incompleto. No es que no haya habido tráfico:{' '}
                    <code>manage.py rollup_analytics</code> lo rellena.
                </Alert>
            )}

            {reports && reports.summary.known_coverage < 100 && (
                <Alert
                    color="blue"
                    icon={<IconAlertTriangle size={18} />}
                    title={`Las métricas de comportamiento cubren el ${reports.summary.known_coverage}% de la audiencia`}
                    mb="lg"
                >
                    «Visitas», «duración media», el rebote, el reparto por dispositivo y la
                    retención solo existen para quien aceptó la cookie de medición: sin ella
                    no hay noción de visita. El resto de cifras —sesiones, páginas vistas,
                    embudo, búsquedas— cubre a todo el mundo.
                </Alert>
            )}

            {loading && !reports && (
                <Center py={80}><Loader /></Center>
            )}

            {reports && current && previous && (
                <Stack gap="lg">
                    <SimpleGrid cols={{ base: 2, sm: 3, lg: 4 }} spacing="md">
                        <Kpi
                            label="Solicitudes registradas"
                            value={(current.events ?? 0).toLocaleString('es-CL')}
                            delta={change(current.events ?? 0, previous.events ?? 0)}
                            hint={showScrapers
                                ? `${(current.included_scraper_events ?? 0).toLocaleString('es-CL')} de posible scraping incluidas`
                                : `${(current.excluded_scraper_events ?? 0).toLocaleString('es-CL')} de posible scraping excluidas`}
                        />
                        <Kpi
                            label="Sesiones"
                            value={current.sessions.toLocaleString('es-CL')}
                            delta={change(current.sessions, previous.sessions)}
                            hint="Navegadores distintos por día, no personas"
                        />
                        <Kpi
                            label="Nuevos"
                            value={current.visitors_new.toLocaleString('es-CL')}
                            delta={change(current.visitors_new, previous.visitors_new)}
                            hint="Primera vez que aceptan"
                        />
                        <Kpi
                            label="Visitas"
                            value={current.visits.toLocaleString('es-CL')}
                            delta={change(current.visits, previous.visits)}
                            hint="Solo quienes aceptaron la cookie"
                        />
                        <Kpi
                            label="Clics a tienda"
                            value={current.offer_clicks.toLocaleString('es-CL')}
                            delta={change(current.offer_clicks, previous.offer_clicks)}
                            hint={showScrapers ? 'Incluye salidas clasificadas de ofertas' : 'La conversión real de PIO'}
                        />
                        <Kpi
                            label="Ficha → tienda"
                            value={`${current.view_to_offer_rate}%`}
                            delta={change(current.view_to_offer_rate, previous.view_to_offer_rate)}
                            hint={showScrapers ? 'Tasa bruta, no conversión humana' : undefined}
                        />
                        <Kpi
                            label="Duración media"
                            value={formatDuration(current.avg_visit_seconds)}
                            delta={change(current.avg_visit_seconds, previous.avg_visit_seconds)}
                            hint="Solo quienes aceptaron la cookie"
                        />
                    </SimpleGrid>

                    <Panel
                        title="Audiencia"
                        subtitle="Sesiones y solicitudes registradas por día. Los eventos automatizados no se convierten en sesiones humanas. «Identificados», «nuevos» y «recurrentes» solo cuentan a quien aceptó la cookie."
                    >
                        <VisitorsChart series={reports.traffic.series} />
                    </Panel>

                    <Panel
                        title="Origen del tráfico"
                        subtitle="De dónde llegó cada sesión y cuántas terminaron en una tienda. La sesión cuenta entera para el canal por el que entró."
                    >
                        <SourcesPanel report={reports.sources} />
                    </Panel>

                    <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="lg">
                        <Panel
                            title="Embudo hacia la tienda"
                            subtitle={showScrapers ? 'Clic en la tarjeta → ficha del juego → clic a la tienda, incluyendo solicitudes de ofertas clasificadas como scraping.' : 'Clic en la tarjeta → ficha del juego → clic a la tienda.'}
                        >
                            <FunnelChart series={reports.funnel.series} />
                        </Panel>
                        <Panel title="Dispositivos" subtitle="Visitas por tipo de dispositivo.">
                            <DevicesChart series={reports.traffic.series} />
                        </Panel>
                    </SimpleGrid>

                    <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="lg">
                        <Panel title="Juegos con más salida a tienda" subtitle="Ordenados por clics a la tienda en el periodo.">
                            {reports.funnel.top_games.length === 0 ? (
                                <Text c="dimmed" fz="sm">Sin datos en este periodo.</Text>
                            ) : (
                                <Table.ScrollContainer minWidth={420}>
                                    <Table striped verticalSpacing="xs" fz="sm">
                                        <Table.Thead>
                                            <Table.Tr>
                                                <Table.Th>Juego</Table.Th>
                                                <Table.Th ta="right">Fichas</Table.Th>
                                                <Table.Th ta="right">A tienda</Table.Th>
                                                <Table.Th ta="right">{showScrapers ? 'Tasa bruta' : 'Conversión'}</Table.Th>
                                            </Table.Tr>
                                        </Table.Thead>
                                        <Table.Tbody>
                                            {reports.funnel.top_games.map((game) => (
                                                <Table.Tr key={`${game.game}-${game.name}`}>
                                                    <Table.Td>
                                                        {game.game ? (
                                                            <Anchor component={Link} href={`/game/${game.game}`} fz="sm">
                                                                {game.name}
                                                            </Anchor>
                                                        ) : (
                                                            <Text fz="sm" c="dimmed">{game.name} (borrado)</Text>
                                                        )}
                                                    </Table.Td>
                                                    <Table.Td ta="right">{game.views}</Table.Td>
                                                    <Table.Td ta="right" fw={600}>{game.offer_clicks}</Table.Td>
                                                    <Table.Td ta="right" c="dimmed">
                                                        {game.views ? `${Math.round((game.offer_clicks / game.views) * 100)}%` : '—'}
                                                    </Table.Td>
                                                </Table.Tr>
                                            ))}
                                        </Table.Tbody>
                                    </Table>
                                </Table.ScrollContainer>
                            )}
                        </Panel>

                        <Panel title="Tráfico enviado a cada tienda" subtitle="Clics salientes por vendedor.">
                            {reports.funnel.top_sellers.length === 0 ? (
                                <Text c="dimmed" fz="sm">Sin datos en este periodo.</Text>
                            ) : (
                                <SellersChart sellers={reports.funnel.top_sellers} icons={sellerIcons} />
                            )}
                        </Panel>
                    </SimpleGrid>

                    <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="lg">
                        <Panel
                            title="Salidas a redes sociales"
                            subtitle="Los enlaces compiten por el mismo rincón del footer. Esto dice cuáles se ganan el sitio."
                        >
                            {!hasSocialClicks ? (
                                <Text c="dimmed" fz="sm">Nadie ha salido a una red en este periodo.</Text>
                            ) : (
                                <SocialsPieChart rows={reports.funnel.socials} />
                            )}
                        </Panel>

                        <Panel
                            title="Búsquedas sin resultados"
                            subtitle="Top 10 de lo que la gente buscó y no encontró: el hueco del catálogo, en sus propias palabras."
                        >
                            <SearchTable
                                rows={reports.search.zero_results.slice(0, 10)}
                                emptyLabel="Ninguna búsqueda se quedó sin resultados."
                                highlight
                            />
                        </Panel>
                    </SimpleGrid>

                    <Panel
                        title="Retención por cohorte"
                        subtitle="De la gente que llegó cada semana, cuántos seguían volviendo después."
                    >
                        <RetentionMatrix cohorts={reports.retention.cohorts} />
                        <RetentionLegend />
                    </Panel>

                    {/* Rendimiento aparte: tiene su propio rango (la ventana de
                        datos en crudo es más corta) y sus propias peticiones. */}
                    <PerformancePanel />
                </Stack>
            )}
        </Container>
    );
}

function SearchTable({
    rows,
    emptyLabel,
    highlight = false,
}: {
    rows: SearchReport['top_queries'];
    emptyLabel: string;
    highlight?: boolean;
}) {
    if (rows.length === 0) return <Text c="dimmed" fz="sm">{emptyLabel}</Text>;

    return (
        <Table.ScrollContainer minWidth={340}>
            <Table striped verticalSpacing="xs" fz="sm">
                <Table.Thead>
                    <Table.Tr>
                        <Table.Th>Búsqueda</Table.Th>
                        <Table.Th ta="right">Veces</Table.Th>
                        <Table.Th ta="right">Resultados</Table.Th>
                    </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                    {rows.map((row) => (
                        <Table.Tr key={row.query}>
                            <Table.Td>
                                <Anchor component={Link} href={`/search?q=${encodeURIComponent(row.query)}`} fz="sm">
                                    {row.query}
                                </Anchor>
                            </Table.Td>
                            <Table.Td ta="right" fw={600}>{row.searches}</Table.Td>
                            <Table.Td ta="right">
                                {row.avg_results == null ? (
                                    <Text fz="xs" c="dimmed">sin dato</Text>
                                ) : highlight ? (
                                    <Badge color="danger" variant="light" size="sm">0</Badge>
                                ) : (
                                    <Text fz="sm" c="dimmed">{Math.round(row.avg_results)}</Text>
                                )}
                            </Table.Td>
                        </Table.Tr>
                    ))}
                </Table.Tbody>
            </Table>
        </Table.ScrollContainer>
    );
}
