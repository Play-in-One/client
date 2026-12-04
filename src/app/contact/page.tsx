import type { Metadata } from 'next';
import { Badge, Box, Button, Container, Group, List, ListItem, SimpleGrid, Stack, Text, Title } from '@mantine/core';
import { IconArrowDown, IconCode } from '@tabler/icons-react';
import { JsonLd } from '@/components/JsonLd';
import { absoluteUrl, buildMetadata, siteConfig } from '@/lib/seo';
import ContactClient from './ContactClient';

const API_TITLE = 'API de precios de videojuegos en Chile';
const API_DESCRIPTION = 'Play in One ofrece acceso comercial a su API de videojuegos y precios para integrar en aplicaciones, plataformas y proyectos información recopilada de múltiples tiendas del mercado chileno.';
const CONTACT_DESCRIPTION = 'Solicita acceso comercial a la API de Play in One para integrar datos de videojuegos, tiendas, ofertas y precios en Chile, o envíanos tus dudas y sugerencias.';
const contactUrl = absoluteUrl('/contact');
const apiUrl = `${contactUrl}#api`;

export const metadata: Metadata = buildMetadata({
    title: `Contacto y ${API_TITLE}`,
    description: CONTACT_DESCRIPTION,
    path: '/contact',
});

export default function ContactPage() {
    return (
        <>
            <JsonLd data={[
                {
                    '@context': 'https://schema.org',
                    '@type': 'ContactPage',
                    name: `Contacto y ${API_TITLE}`,
                    description: CONTACT_DESCRIPTION,
                    url: contactUrl,
                    inLanguage: siteConfig.lang,
                    about: { '@id': apiUrl },
                },
                {
                    '@context': 'https://schema.org',
                    '@type': 'Service',
                    '@id': apiUrl,
                    name: API_TITLE,
                    description: API_DESCRIPTION,
                    serviceType: 'Acceso comercial a datos de videojuegos y precios',
                    url: apiUrl,
                    provider: { '@type': 'Organization', name: siteConfig.name, url: absoluteUrl('/') },
                },
            ]} />
            <Container size="md" py="section">
                <Title order={1} mb="xl" ta="center">Contacto</Title>

                <Box
                    component="section"
                    id="api"
                    aria-labelledby="api-title"
                    className="content-card"
                    p={{ base: 'md', sm: 'xl' }}
                    mb="xl"
                    style={{ scrollMarginTop: 'calc(var(--pio-navbar-h) + var(--mantine-spacing-md))' }}
                >
                    <Stack gap="lg">
                        <Box>
                            <Badge variant="light" color="primaryRed" size="lg" leftSection={<IconCode size={15} aria-hidden="true" />} mb="md">
                                Acceso comercial
                            </Badge>
                            <Title id="api-title" order={2} fz={{ base: 'xl', sm: '2xl' }} mb="sm">{API_TITLE}</Title>
                            <Text lh={1.6}>{API_DESCRIPTION}</Text>
                            <Text size="sm" c="dimmed" lh={1.6} mt="xs">
                                El catálogo de Play in One se revisa a diario y sus precios se expresan en pesos chilenos (CLP).
                            </Text>
                        </Box>

                        <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="lg">
                            <Box>
                                <Title order={3} fz="md" mb="xs">¿Qué datos puedes consultar?</Title>
                                <List size="sm" spacing="xs" c="dimmed">
                                    <ListItem>Catálogo de videojuegos y plataformas.</ListItem>
                                    <ListItem>Precios y ofertas por tienda.</ListItem>
                                    <ListItem>Juegos nuevos, usados y digitales.</ListItem>
                                    <ListItem>Historial de precios, según el alcance del acuerdo.</ListItem>
                                </List>
                            </Box>
                            <Box>
                                <Title order={3} fz="md" mb="xs">¿Para quién es la API?</Title>
                                <List size="sm" spacing="xs" c="dimmed">
                                    <ListItem>Aplicaciones y comparadores de precios.</ListItem>
                                    <ListItem>Análisis e inteligencia de mercado.</ListItem>
                                    <ListItem>Integraciones para tiendas y plataformas.</ListItem>
                                    <ListItem>Proyectos de investigación.</ListItem>
                                </List>
                            </Box>
                        </SimpleGrid>

                        <Box pt="md" style={{ borderTop: '1px solid var(--mantine-color-default-border)' }}>
                            <Title order={3} fz="md" mb="xs">¿Cómo solicitar acceso a la API de Play in One?</Title>
                            <Text size="sm" lh={1.6} mb="md">
                                El acceso comercial se ofrece mediante cotización personalizada, según los datos requeridos, el caso de uso y el volumen de consultas. Escríbenos para conversar sobre tu proyecto.
                            </Text>
                            <Group>
                                <Button component="a" href="#formulario-contacto" color="primaryRed" rightSection={<IconArrowDown size={18} aria-hidden="true" />}>
                                    Solicitar acceso a la API
                                </Button>
                            </Group>
                        </Box>
                    </Stack>
                </Box>

                <ContactClient />
            </Container>
        </>
    );
}
