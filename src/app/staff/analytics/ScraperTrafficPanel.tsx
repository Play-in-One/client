'use client';

import { useEffect, useState } from 'react';
import { Alert, Card, Center, Loader, SimpleGrid, Stack, Text, Title } from '@mantine/core';
import { getAnalyticsAutomation } from '@/lib/api';
import type { AutomationReport } from '@/lib/types';

export function ScraperTrafficPanel({ days }: { days: number }) {
    const [result, setResult] = useState<{ days: number; report: AutomationReport } | null>(null);
    const [failedDays, setFailedDays] = useState<number | null>(null);

    useEffect(() => {
        const controller = new AbortController();
        setFailedDays(null);
        setResult(null);
        getAnalyticsAutomation(days, controller.signal).then((report) => {
            if (!controller.signal.aborted) setResult({ days, report });
        }).catch(() => {
            if (!controller.signal.aborted) setFailedDays(days);
        });
        return () => controller.abort();
    }, [days]);

    const report = result?.days === days ? result.report : null;

    return (
        <Card id="scraper-traffic-panel" component="section" aria-labelledby="scraper-traffic-heading" radius="md" p="lg" mb="lg">
            <Stack gap="md">
                <div>
                    <Title id="scraper-traffic-heading" order={2} fz="md" fw={700}>Tráfico de scrapers detectado</Title>
                    <Text fz="sm" c="dimmed" mt={4}>
                        Registro separado de la audiencia y las conversiones. No todo scraper puede identificarse; las salidas sin origen son posibles casos de automatización, no una confirmación.
                    </Text>
                </div>
                {failedDays === days ? (
                    <Alert color="danger">No se pudo consultar el tráfico automatizado. Las métricas de audiencia no se ven afectadas.</Alert>
                ) : !report ? (
                    <Center py="md"><Loader size="sm" aria-label="Cargando tráfico de scrapers" /></Center>
                ) : (
                    <>
                        <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="md">
                            <div>
                                <Text fz="xs" c="dimmed" fw={700}>Solicitudes detectadas</Text>
                                <Text fz="2xl" fw={700}>{report.detected_requests.toLocaleString('es-CL')}</Text>
                            </div>
                            <div>
                                <Text fz="xs" c="dimmed" fw={700}>Rastreos con actividad</Text>
                                <Text fz="2xl" fw={700}>{report.detected_incidents.toLocaleString('es-CL')}</Text>
                            </div>
                            <div>
                                <Text fz="xs" c="dimmed" fw={700}>Salidas a tiendas sin origen</Text>
                                <Text fz="2xl" fw={700}>{report.unattributed_exits.toLocaleString('es-CL')}</Text>
                            </div>
                        </SimpleGrid>
                        <Text fz="xs" c="dimmed">
                            Rastreos: {report.trace_start} → {report.end}. Salidas sin origen: {report.start} → {report.end}.
                            {' '}Estos contadores pueden solaparse y no deben sumarse.
                        </Text>
                        {report.trace_truncated && (
                            <Alert color="blue">
                                El registro de rastreos se conserva por {report.trace_window_days} días; su cobertura es parcial para el rango seleccionado.
                            </Alert>
                        )}
                    </>
                )}
            </Stack>
        </Card>
    );
}
