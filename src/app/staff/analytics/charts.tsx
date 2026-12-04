'use client';

import { useState } from 'react';
import { useComputedColorScheme } from '@mantine/core';
import {
    Area,
    Bar,
    BarChart,
    CartesianGrid,
    Cell,
    ComposedChart,
    Legend,
    Line,
    LineChart,
    Pie,
    PieChart,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis,
} from 'recharts';

import { chart, social } from '@/lib/colors';
import type { DailyFunnel, DailyTraffic, PagePerfRow, SellerStat, SocialStat, SourcesReport } from '@/lib/types';
import { CHANNEL_GROUPS, CHANNEL_GROUP_COLORS, channelGroup, type ChannelGroup } from './channels';

/* Gráficos del dashboard interno.
 *
 * Recharts se carga aquí y no en la página para que el `dynamic(...)` de
 * `AnalyticsClient` lo deje fuera del bundle inicial, igual que hace el detalle
 * de juego con `PriceHistoryChart`. */

const { series } = chart;

const COLORS = {
    sessions: series.violet,
    returning: series.sky,
    known: series.blue,
    fresh: series.green,
    views: series.indigo,
    clicks: series.orange,
    offers: series.red,
    lcp: series.purple,
    ttfb: series.cyan,
    server: series.amber,
};

/** Nombres legibles para redes sociales (la clave `twitter` se muestra como `X`). */
const SOCIAL_LABELS: Record<string, string> = {
    instagram: 'Instagram',
    linkedin: 'LinkedIn',
    facebook: 'Facebook',
    twitter: 'X',
    youtube: 'YouTube',
    reddit: 'Reddit',
    tiktok: 'TikTok',
    pinterest: 'Pinterest',
    gmail: 'Correo',
    discord: 'Discord',
    spotify: 'Spotify',
    whatsapp: 'WhatsApp',
    threads: 'Threads',
    tumblr: 'Tumblr',
    telegram: 'Telegram',
    mastodon: 'Mastodon',
    bluesky: 'Bluesky',
};

const SOCIAL_COLORS: Record<string, string> = social;

export interface SellerIconInfo {
    favicon?: string;
    logo?: string | null;
}

/** Etiqueta corta para el eje X: '2026-08-27' → '27/08'. */
function shortDate(value: string): string {
    const [, month, day] = value.split('-');
    return `${day}/${month}`;
}

export function useAxisColor(): string {
    // El dashboard se usa en ambos temas y los ejes en gris fijo desaparecían
    // sobre el fondo oscuro.
    const scheme = useComputedColorScheme('light', { getInitialValueInEffect: true });
    return scheme === 'dark' ? chart.axis.dark : chart.axis.light;
}

export const TOOLTIP_STYLE = {
    background: 'var(--mantine-color-body)',
    border: '1px solid var(--mantine-color-default-border)',
    borderRadius: 8,
    fontSize: 12,
    color: 'var(--mantine-color-text)',
};

export const TOOLTIP_LABEL_STYLE = {
    color: 'var(--mantine-color-text)',
};

export function VisitorsChart({ series }: { series: DailyTraffic[] }) {
    const axis = useAxisColor();
    return (
        <ResponsiveContainer width="100%" height={280}>
            {/* ComposedChart y no AreaChart: un AreaChart ignora en silencio los
                `<Line>` hijos, así que Identificados, Nuevos, Recurrentes y
                Solicitudes nunca se dibujaron, y con ellos el único trazo que
                cambia con «Mostrar/Ocultar scrapers». */}
            <ComposedChart data={series} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
                <defs>
                    <linearGradient id="sessionsFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={COLORS.sessions} stopOpacity={0.35} />
                        <stop offset="100%" stopColor={COLORS.sessions} stopOpacity={0} />
                    </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={axis} opacity={0.15} />
                <XAxis dataKey="date" tickFormatter={shortDate} stroke={axis} fontSize={11} />
                <YAxis yAxisId="audience" stroke={axis} fontSize={11} allowDecimals={false} />
                <YAxis yAxisId="requests" orientation="right" stroke={axis} fontSize={11} allowDecimals={false} />
                <Tooltip contentStyle={TOOLTIP_STYLE} labelStyle={TOOLTIP_LABEL_STYLE} labelFormatter={shortDate} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Area
                    yAxisId="audience" type="monotone" dataKey="sessions" name="Sesiones"
                    stroke={COLORS.sessions} fill="url(#sessionsFill)" strokeWidth={2}
                />
                <Line yAxisId="audience" type="monotone" dataKey="visitors_known" name="Identificados" stroke={COLORS.known} strokeWidth={2} dot={false} strokeDasharray="4 3" />
                <Line yAxisId="audience" type="monotone" dataKey="visitors_new" name="Nuevos" stroke={COLORS.fresh} strokeWidth={2} dot={false} />
                <Line yAxisId="audience" type="monotone" dataKey="visitors_returning" name="Recurrentes" stroke={COLORS.returning} strokeWidth={2} dot={false} />
                <Line yAxisId="requests" type="monotone" dataKey="events" name="Solicitudes (eje derecho)" stroke={COLORS.clicks} strokeWidth={2} dot={false} />
            </ComposedChart>
        </ResponsiveContainer>
    );
}

export function FunnelChart({ series }: { series: DailyFunnel[] }) {
    const axis = useAxisColor();
    return (
        <ResponsiveContainer width="100%" height={280}>
            <LineChart data={series} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={axis} opacity={0.15} />
                <XAxis dataKey="date" tickFormatter={shortDate} stroke={axis} fontSize={11} />
                <YAxis stroke={axis} fontSize={11} allowDecimals={false} />
                <Tooltip contentStyle={TOOLTIP_STYLE} labelStyle={TOOLTIP_LABEL_STYLE} labelFormatter={shortDate} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line type="monotone" dataKey="game_clicks" name="Clics en tarjeta" stroke={COLORS.clicks} strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="game_views" name="Fichas vistas" stroke={COLORS.views} strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="offer_clicks" name="Clics a tienda" stroke={COLORS.offers} strokeWidth={2} dot={false} />
            </LineChart>
        </ResponsiveContainer>
    );
}

function SellerFavicon({
    primarySrc,
    fallbackSrc,
    alt,
}: {
    primarySrc: string;
    fallbackSrc?: string | null;
    alt: string;
}) {
    const [src, setSrc] = useState(primarySrc);
    const [hidden, setHidden] = useState(false);

    if (hidden || !src) return null;

    return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
            src={src}
            alt={alt}
            style={{ width: 14, height: 14, objectFit: 'contain', borderRadius: 2, flexShrink: 0 }}
            onError={() => {
                if (fallbackSrc && src !== fallbackSrc) {
                    setSrc(fallbackSrc);
                } else {
                    setHidden(true);
                }
            }}
        />
    );
}

interface SellerTickProps {
    x?: number;
    y?: number;
    index?: number;
    payload?: { value?: string; index?: number };
    sellers: SellerStat[];
    icons?: Record<number, SellerIconInfo>;
    axisColor: string;
}

function SellerYAxisTick({ x = 0, y = 0, index, payload, sellers, icons, axisColor }: SellerTickProps) {
    const label = payload?.value ?? '';
    const rowIndex = index ?? payload?.index ?? -1;
    const seller = (rowIndex >= 0 ? sellers[rowIndex] : undefined) ?? sellers.find((s) => s.name === label);
    const iconInfo = seller?.seller != null ? icons?.[seller.seller] : undefined;
    const primarySrc = iconInfo?.favicon || iconInfo?.logo || '';
    const fallbackSrc = iconInfo?.favicon && iconInfo?.logo ? iconInfo.logo : undefined;
    const boxWidth = Math.max(0, Math.min(150, x));
    const boxX = Math.max(0, x - boxWidth);

    return (
        <foreignObject x={boxX} y={y - 11} width={boxWidth} height={22}>
            <div
                title={label}
                style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'flex-end',
                    gap: 6,
                    width: '100%',
                    height: '100%',
                    paddingRight: 2,
                    color: axisColor,
                    fontSize: 11,
                    lineHeight: 1.2,
                }}
            >
                {primarySrc && (
                    <SellerFavicon
                        key={primarySrc}
                        primarySrc={primarySrc}
                        fallbackSrc={fallbackSrc}
                        alt={label}
                    />
                )}
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>
                    {label}
                </span>
            </div>
        </foreignObject>
    );
}

export function SellersChart({
    sellers,
    icons,
}: {
    sellers: SellerStat[];
    icons?: Record<number, SellerIconInfo>;
}) {
    const axis = useAxisColor();
    const palette = chart.sequence;
    return (
        <ResponsiveContainer width="100%" height={Math.max(220, sellers.length * 34)}>
            <BarChart data={sellers} layout="vertical" margin={{ top: 8, right: 16, bottom: 0, left: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={axis} opacity={0.15} horizontal={false} />
                <XAxis type="number" stroke={axis} fontSize={11} allowDecimals={false} />
                <YAxis
                    type="category"
                    dataKey="name"
                    stroke={axis}
                    fontSize={11}
                    width={156}
                    interval={0}
                    tick={(tickProps) => (
                        <SellerYAxisTick
                            {...tickProps}
                            sellers={sellers}
                            icons={icons}
                            axisColor={axis}
                        />
                    )}
                />
                <Tooltip contentStyle={TOOLTIP_STYLE} labelStyle={TOOLTIP_LABEL_STYLE} />
                <Bar dataKey="offer_clicks" name="Clics a tienda" radius={[0, 4, 4, 0]}>
                    {sellers.map((seller, index) => (
                        <Cell key={seller.name} fill={palette[index % palette.length]} />
                    ))}
                </Bar>
            </BarChart>
        </ResponsiveContainer>
    );
}

export function SocialsPieChart({ rows }: { rows: SocialStat[] }) {
    const scheme = useComputedColorScheme('light', { getInitialValueInEffect: true });
    const active = rows.filter((row) => row.clicks > 0);
    const total = active.reduce((sum, row) => sum + row.clicks, 0);

    const data = active.map((row, index) => {
        // En modo oscuro, el negro puro de Threads se fundiría con la tarjeta.
        const rawColor = row.network === 'threads' && scheme === 'dark'
            ? chart.series.gray
            : SOCIAL_COLORS[row.network];
        return {
            network: row.network,
            name: SOCIAL_LABELS[row.network] ?? row.network,
            clicks: row.clicks,
            percent: total ? Math.round((row.clicks / total) * 1000) / 10 : 0,
            color: rawColor ?? chart.sequence[index % chart.sequence.length],
        };
    });

    return (
        <ResponsiveContainer width="100%" height={300}>
            <PieChart>
                <Pie
                    data={data}
                    dataKey="clicks"
                    nameKey="name"
                    cx="50%"
                    cy="44%"
                    outerRadius={84}
                    paddingAngle={1}
                    stroke="var(--mantine-color-body)"
                    strokeWidth={2}
                >
                    {data.map((entry) => (
                        <Cell key={entry.network} fill={entry.color} />
                    ))}
                </Pie>
                <Tooltip
                    contentStyle={TOOLTIP_STYLE}
                    itemStyle={{ color: 'var(--mantine-color-text)' }}
                    labelStyle={TOOLTIP_LABEL_STYLE}
                    formatter={(value: number, name: string, item) => [
                        `${value.toLocaleString('es-CL')} clics (${item?.payload?.percent ?? 0}%)`,
                        name,
                    ]}
                />
                <Legend
                    wrapperStyle={{ fontSize: 12 }}
                    formatter={(value: string, entry) => {
                        const payload = entry?.payload as { clicks?: number; percent?: number } | undefined;
                        return (
                            <span style={{ color: 'var(--mantine-color-text)' }}>
                                {value}
                                {payload?.clicks != null ? ` (${payload.clicks} · ${payload.percent}%)` : ''}
                            </span>
                        );
                    }}
                />
            </PieChart>
        </ResponsiveContainer>
    );
}

export function DevicesChart({ series }: { series: DailyTraffic[] }) {
    const axis = useAxisColor();
    return (
        <ResponsiveContainer width="100%" height={240}>
            <BarChart data={series} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={axis} opacity={0.15} />
                <XAxis dataKey="date" tickFormatter={shortDate} stroke={axis} fontSize={11} />
                <YAxis stroke={axis} fontSize={11} allowDecimals={false} />
                <Tooltip contentStyle={TOOLTIP_STYLE} labelStyle={TOOLTIP_LABEL_STYLE} labelFormatter={shortDate} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="desktop_visits" name="Escritorio" stackId="d" fill={COLORS.known} />
                <Bar dataKey="mobile_visits" name="Móvil" stackId="d" fill={COLORS.sessions} />
                <Bar dataKey="tablet_visits" name="Tablet" stackId="d" fill={COLORS.fresh} />
            </BarChart>
        </ResponsiveContainer>
    );
}

/* Un color por GRUPO de canales y no por canal: son dieciséis canales y ocho
   tonos distinguibles como mucho, y el color tiene que seguir al grupo aunque
   cambie el ranking del periodo. El detalle por canal está en la tabla de al
   lado. La paleta vive en `lib/colors.ts` (`chart.channels`). */
const GROUP_COLORS: Record<ChannelGroup, { light: string; dark: string }> = CHANNEL_GROUP_COLORS;

/** Sesiones por día, apiladas por grupo de canal. */
export function SourcesChart({ series }: { series: SourcesReport['series'] }) {
    const axis = useAxisColor();
    const scheme = useComputedColorScheme('light', { getInitialValueInEffect: true });
    const byDate = new Map<string, Record<string, number | string>>();
    for (const row of series) {
        const entry = byDate.get(row.date) ?? { date: row.date };
        const group = channelGroup(row.channel);
        entry[group] = ((entry[group] as number | undefined) ?? 0) + row.sessions;
        byDate.set(row.date, entry);
    }
    const data = [...byDate.values()];
    // Solo los grupos con datos: una leyenda con entradas a cero no dice nada.
    const present = CHANNEL_GROUPS.filter((group) => data.some((row) => row[group.key]));

    return (
        <ResponsiveContainer width="100%" height={260}>
            <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={axis} opacity={0.15} vertical={false} />
                <XAxis dataKey="date" tickFormatter={shortDate} stroke={axis} fontSize={11} />
                <YAxis stroke={axis} fontSize={11} allowDecimals={false} />
                <Tooltip contentStyle={TOOLTIP_STYLE} labelStyle={TOOLTIP_LABEL_STYLE} labelFormatter={shortDate} />
                {/* El texto de la leyenda va en tinta normal: el cuadrado de color
                    ya dice qué serie es, y el naranja o el amarillo sobre fondo
                    claro no llegan al contraste mínimo como texto. */}
                <Legend
                    wrapperStyle={{ fontSize: 12 }}
                    formatter={(value: string) => <span style={{ color: 'var(--mantine-color-text)' }}>{value}</span>}
                />
                {present.map((group) => (
                    <Bar
                        key={group.key}
                        dataKey={group.key}
                        name={group.label}
                        stackId="s"
                        fill={GROUP_COLORS[group.key][scheme === 'dark' ? 'dark' : 'light']}
                        stroke="var(--mantine-color-body)"
                        strokeWidth={1}
                    />
                ))}
            </BarChart>
        </ResponsiveContainer>
    );
}

/** Cómo evoluciona el p75 día a día: LCP, TTFB y tiempo de servidor.
 *
 *  Se dibuja el p75 y no la media porque la media de una página que va bien
 *  para casi todos y fatal para uno de cada veinte parece buena, y esos son
 *  justo los casos que hay que arreglar.
 *
 *  Los puntos vienen de la fila global de cada día (`page_path: ""`). No se
 *  puede componer a partir de las filas por ruta: un percentil no es promediable. */
export function PerfChart({ series }: { series: PagePerfRow[] }) {
    const axis = useAxisColor();
    return (
        <ResponsiveContainer width="100%" height={280}>
            <LineChart data={series} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={axis} opacity={0.15} />
                <XAxis dataKey="date" tickFormatter={shortDate} stroke={axis} fontSize={11} />
                <YAxis
                    stroke={axis} fontSize={11} allowDecimals={false}
                    tickFormatter={(v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)}s` : `${v}`)}
                />
                <Tooltip
                    contentStyle={TOOLTIP_STYLE}
                    labelStyle={TOOLTIP_LABEL_STYLE}
                    labelFormatter={shortDate}
                    formatter={(value: number) => `${Math.round(value)} ms`}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line type="monotone" dataKey="lcp_p75" name="LCP p75" stroke={COLORS.lcp} strokeWidth={2} dot={false} connectNulls />
                <Line type="monotone" dataKey="ttfb_p75" name="TTFB p75" stroke={COLORS.ttfb} strokeWidth={2} dot={false} connectNulls />
                <Line type="monotone" dataKey="server_p75" name="Servidor p75" stroke={COLORS.server} strokeWidth={2} dot={false} strokeDasharray="4 3" connectNulls />
            </LineChart>
        </ResponsiveContainer>
    );
}
